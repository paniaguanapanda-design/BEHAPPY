"""Un escaneo cortado por un reinicio se repite solo, sin gastar otro escaneo ni pisarse con el original."""
import asyncio
from datetime import timedelta

import pytest

from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import ai, core, diagnosis, storage  # noqa: E402
from behappy.core import iso, now  # noqa: E402

ANSWER = {"kind": "fault", "is_home_problem": True, "object": "rubinetto", "title_es": "Grifo que gotea", "title_it": "Rubinetto che perde",
          "category": "plumbing", "difficulty": "easy", "recommended_action": "repair",
          "steps": [{"title": "Cierra el agua", "detail": "Gira la llave de paso."}]}


@pytest.fixture
def asked(monkeypatch):
    calls = []

    async def fake(prompt, image_b64=None):
        calls.append((prompt, image_b64))
        return dict(ANSWER)
    monkeypatch.setattr(ai, "ai_json", fake)
    diagnosis._running.clear()
    return calls


async def cut(api, email="corte@x.it", silent=60, age=1, **extra):
    """Un escaneo cuyo servidor dejo de dar señales hace `silent` segundos."""
    h = await register(api, email)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    created = now() - timedelta(minutes=age)
    key = f"{uid}:{created.strftime('%Y-%m')}"
    await core.db.quota_diag.update_one({"_id": key}, {"$set": {"used": 1}}, upsert=True)
    await core.db.diagnoses.insert_one({"diagnosis_id": "d1", "user_id": uid, "status": "processing", "language": "es", "created_at": iso(created),
                                        "quota_key": key, "run": "viejo", "alive_at": iso(now() - timedelta(seconds=silent)),
                                        "user_note": "gotea el grifo", **extra})
    return h, key


async def finish():
    await asyncio.gather(*(t for t, _ in list(diagnosis._running.values())))


async def doc():
    return await core.db.diagnoses.find_one({"diagnosis_id": "d1"})


async def used(key):
    return (await core.db.quota_diag.find_one({"_id": key}))["used"]


async def test_the_app_asking_brings_a_cut_scan_back(api, asked):
    h, key = await cut(api)
    # la app pregunta dos veces a la vez: solo se repite una
    a, b = await asyncio.gather(*(api.get("/api/diagnoses/d1", headers=h) for _ in range(2)))
    assert {a.status_code, b.status_code} == {200} and "failed" not in (a.json()["status"], b.json()["status"])
    await finish()
    d = (await api.get("/api/diagnoses/d1", headers=h)).json()
    assert d["status"] == "ready" and len(asked) == 1 and "gotea el grifo" in asked[0][0]
    assert await used(key) == 1  # ni se devuelve ni se cobra otra vez
    assert not {"run", "alive_at", "pending_loc"} & set(await doc())


async def test_a_scan_still_running_is_left_alone(api, asked):
    h, _ = await cut(api, silent=5)
    assert (await api.get("/api/diagnoses/d1", headers=h)).json()["status"] == "processing"
    assert await diagnosis.resume_cut_scans() == 0 and not asked


async def test_the_photo_is_used_again(api, asked, monkeypatch):
    monkeypatch.setattr(storage, "get_object", lambda p: (b"foto", "image/jpeg"))
    await cut(api, image_path="x/p.jpg")
    assert await diagnosis.resume_cut_scans() == 1
    await finish()
    assert asked[0][1] == "Zm90bw==" and (await doc())["status"] == "ready"


async def test_without_the_photo_the_scan_is_given_back(api, asked, monkeypatch):
    def gone(p):
        raise RuntimeError("no esta")
    monkeypatch.setattr(storage, "get_object", gone)
    h, key = await cut(api, image_path="x/p.jpg")
    assert (await api.get("/api/diagnoses/d1", headers=h)).json()["status"] == "failed"
    assert await used(key) == 0 and not asked


@pytest.mark.parametrize("extra", [{"resumes": diagnosis.MAX_RESUMES}, {"age": 60 * 3}])
async def test_it_gives_up_and_gives_the_scan_back(api, asked, extra):
    h, key = await cut(api, **extra)
    assert (await api.get("/api/diagnoses/d1", headers=h)).json()["status"] == "failed"
    assert await used(key) == 0 and not asked


async def test_the_old_answer_does_not_overwrite_the_new_run(api, asked):
    await cut(api)
    await core.db.diagnoses.update_one({"diagnosis_id": "d1"}, {"$set": {"run": "nuevo"}})
    await diagnosis._run_diagnosis("d1", "p", None, {"user_id": "u"}, None, None, run="viejo")
    assert (await doc())["status"] == "processing"
    assert not await diagnosis._fail("d1", "x", run="viejo")


async def test_shutdown_lets_scans_finish_and_releases_the_slow_ones(api, monkeypatch, asked):
    h = await register(api, "apagado@x.it")
    monkeypatch.setattr(diagnosis, "SHUTDOWN_WAIT", 0.3)
    r = await api.post("/api/diagnose", headers=h, json={"note": "gotea el grifo", "language": "es"})
    await diagnosis.hand_over()
    assert (await api.get(f"/api/diagnoses/{r.json()['diagnosis_id']}", headers=h)).json()["status"] == "ready"

    fast = ai.ai_json

    async def slow(prompt, image_b64=None):
        await asyncio.sleep(30)
    monkeypatch.setattr(ai, "ai_json", slow)
    did = (await api.post("/api/diagnose", headers=h, json={"note": "gotea otro grifo", "language": "es"})).json()["diagnosis_id"]
    await diagnosis.hand_over()
    d = await core.db.diagnoses.find_one({"diagnosis_id": did})
    assert d["status"] == "processing" and d["alive_at"] == "" and not diagnosis._running

    monkeypatch.setattr(ai, "ai_json", fast)  # el servidor nuevo, cuando la app pregunta
    await api.get(f"/api/diagnoses/{did}", headers=h)
    await finish()
    assert (await api.get(f"/api/diagnoses/{did}", headers=h)).json()["status"] == "ready"


async def test_a_running_scan_keeps_its_signal(api, monkeypatch, asked):
    monkeypatch.setattr(diagnosis, "BEAT_SECONDS", 0.05)

    async def slow(prompt, image_b64=None):
        await asyncio.sleep(0.4)
        return dict(ANSWER)
    monkeypatch.setattr(ai, "ai_json", slow)
    await cut(api, silent=60)
    diagnosis._start_scan("d1", "viejo", "p", None, {"user_id": "u"}, None, None, None, None, None)
    await asyncio.sleep(0.2)
    assert not diagnosis._is_cut(await doc())
    await finish()
    assert (await doc())["status"] == "ready"
