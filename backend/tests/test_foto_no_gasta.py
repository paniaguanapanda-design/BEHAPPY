"""Una foto que no se entiende, o que no es de casa, coche o jardin, no gasta escaneo (con tope al mes)."""
import uuid

import pytest
from test_preregistro import api, clean_db, register, server  # noqa: F401
from test_cuota_diagnosticos import GOOD, wait_done  # noqa: E402
from behappy import ai, diagnosis  # noqa: E402

UNCLEAR = {**GOOD, "kind": "fault", "photo_unclear": True, "object": "", "steps": [], "materials": [], "tools": [], "possible_causes": []}
OFF_TOPIC = {**GOOD, "kind": "off_topic", "photo_unclear": False}


def answers(monkeypatch, what):
    async def fake(prompt, image_b64=None):
        return dict(what)
    monkeypatch.setattr(ai, "gemini_json", fake)


async def scan(api, h):
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    return r, (await wait_done(api, h, r.json()["diagnosis_id"]) if r.status_code == 200 else None)


async def quota(api, h):
    return (await api.get("/api/diagnoses/quota", headers=h)).json()


@pytest.mark.parametrize("what", [UNCLEAR, OFF_TOPIC])
async def test_no_gasta_el_unico_escaneo_sin_cuenta(api, monkeypatch, what):
    answers(monkeypatch, what)
    h = {"X-BeHappy-Device": uuid.uuid4().hex}
    _, d = await scan(api, h)
    assert d["status"] == "ready" and d["refunded"] is True
    assert (await quota(api, h))["remaining"] == 1
    answers(monkeypatch, GOOD)  # la segunda foto se entiende: esa si cuenta
    _, d = await scan(api, h)
    assert not d.get("refunded") and (await quota(api, h))["remaining"] == 0


async def test_tope_de_devoluciones(api, monkeypatch):
    answers(monkeypatch, UNCLEAR)
    h = {"X-BeHappy-Device": uuid.uuid4().hex}
    got = [(await scan(api, h))[1]["refunded"] for _ in range(diagnosis.REFUNDS_ANON + 1)]
    assert got == [True] * diagnosis.REFUNDS_ANON + [False]  # la app no dice «no ha gastado» si no es verdad
    r, _ = await scan(api, h)
    assert r.status_code == 429


async def test_con_cuenta_tiene_su_tope(api, monkeypatch):
    answers(monkeypatch, UNCLEAR)
    monkeypatch.setattr(diagnosis, "REFUNDS_ACCOUNT", 1)
    h = await register(api, "borrosa@example.com")
    assert (await scan(api, h))[1]["refunded"] is True
    assert (await quota(api, h))["used"] == 0
    assert (await scan(api, h))[1]["refunded"] is False
    assert (await quota(api, h))["used"] == 1


async def test_una_ia_que_escribe_refunded_no_regala_nada(api, monkeypatch):
    answers(monkeypatch, {**GOOD, "refunded": True})
    h = {"X-BeHappy-Device": uuid.uuid4().hex}
    _, d = await scan(api, h)
    assert not d.get("refunded") and (await quota(api, h))["remaining"] == 0


async def test_un_analisis_que_ya_no_lo_lleva_no_devuelve(api, monkeypatch):
    """Si otro servidor retomo el escaneo, este no toca la cuota: solo devuelve quien lo termina."""
    answers(monkeypatch, UNCLEAR)
    h = {"X-BeHappy-Device": uuid.uuid4().hex}
    _, d = await scan(api, h)
    from behappy.core import db
    key = f"anon-{h['X-BeHappy-Device']}:{d['created_at'][:7]}"
    await db.quota_diag.update_one({"_id": key}, {"$set": {"used": 1}})
    await diagnosis._run_diagnosis(d["diagnosis_id"], "x", None, {"user_id": d["user_id"], "anon": True}, None, None, key, run="otro")
    assert (await db.quota_diag.find_one({"_id": key}))["used"] == 1
