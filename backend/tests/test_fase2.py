"""Segunda ronda de correcciones: diagnosticos atascados, filtro por zona en la base, /requests con zona, tareas
periodicas, motivos de reporte, /health/ai con token, fotos sin EXIF y registro duplicado."""
import asyncio
import time
from datetime import timedelta
from io import BytesIO

import pytest
from PIL import Image

from test_preregistro import PROVINCES, TORINO_POINT, api, clean_db, make_profile, register, server  # noqa: F401
from behappy import admin, ai, core, diagnosis, geo, pro, seguimiento, storage  # noqa: E402
from behappy.core import iso, now  # noqa: E402

ADMIN = {"x-admin-token": "test-admin-token"}


@pytest.fixture(autouse=True)
def admin_token(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")


async def active_specialist(api, email, zone="TO", **extra):
    h = await register(api, email)
    s = await make_profile(api, h, zone=zone, **extra)
    await core.db.specialists.update_one({"specialist_id": s["specialist_id"]},
                                         {"$set": {"membership_expires_at": iso(now() + timedelta(days=30))}})
    return h, s


# ---------- 1. diagnosticos atascados ----------
async def stuck_diagnosis(api, email, minutes_old, with_key=True):
    h = await register(api, email)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    created = now() - timedelta(minutes=minutes_old)
    key = f"{uid}:{created.strftime('%Y-%m')}"
    await core.db.quota_diag.update_one({"_id": key}, {"$set": {"used": 1}}, upsert=True)
    doc = {"diagnosis_id": f"diag_{email[:4]}{minutes_old}", "user_id": uid, "status": "processing",
           "language": "es", "created_at": iso(created)}
    if with_key:
        doc["quota_key"] = key
    await core.db.diagnoses.insert_one(doc)
    return h, uid, doc["diagnosis_id"], key


async def test_stuck_diagnosis_is_failed_and_the_quota_comes_back(api):
    h, uid, did, key = await stuck_diagnosis(api, "atascado@x.it", 10)
    d = (await api.get(f"/api/diagnoses/{did}", headers=h)).json()
    assert d["status"] == "failed" and "no se ha gastado" in d["error"]
    assert (await core.db.quota_diag.find_one({"_id": key}))["used"] == 0
    # consultarlo otra vez no devuelve la cuota dos veces
    await api.get(f"/api/diagnoses/{did}", headers=h)
    assert (await core.db.quota_diag.find_one({"_id": key}))["used"] == 0


async def test_old_diagnosis_without_saved_key_also_gets_its_quota_back(api):
    h, uid, did, key = await stuck_diagnosis(api, "viejo@x.it", 30, with_key=False)
    assert (await api.get(f"/api/diagnoses/{did}", headers=h)).json()["status"] == "failed"
    assert (await core.db.quota_diag.find_one({"_id": key}))["used"] == 0


async def test_recent_diagnosis_keeps_processing(api):
    h, uid, did, key = await stuck_diagnosis(api, "reciente@x.it", 1)
    assert (await api.get(f"/api/diagnoses/{did}", headers=h)).json()["status"] == "processing"
    assert await diagnosis.fail_stuck() == 0
    assert (await core.db.quota_diag.find_one({"_id": key}))["used"] == 1


async def test_late_ai_answer_does_not_overwrite_a_rescued_diagnosis(api, monkeypatch):
    h, uid, did, key = await stuck_diagnosis(api, "tarde@x.it", 10)
    assert await diagnosis.fail_stuck() == 1

    async def late(prompt, image_b64=None):
        return {"is_home_problem": True, "title_es": "Tarde", "title_it": "Tardi", "category": "plumbing",
                "difficulty": "expert"}
    monkeypatch.setattr(ai, "ai_json", late)
    user = await core.db.users.find_one({"user_id": uid})
    await diagnosis._run_diagnosis(did, "p", None, user, None, None, key)
    d = await core.db.diagnoses.find_one({"diagnosis_id": did})
    assert d["status"] == "failed" and d.get("title_es") is None
    assert (await core.db.quota_diag.find_one({"_id": key}))["used"] == 0  # y no se devuelve dos veces


# ---------- 2. filtro por zona en la base ----------
async def test_local_specialist_still_shows_when_there_are_more_than_1000_elsewhere(api):
    client = await register(api, "cliente-zona@x.it")
    _, local = await active_specialist(api, "local@x.it")
    name, lat, lng = PROVINCES["RM"]
    far = [{"specialist_id": f"spec_far{i}", "user_id": f"user_far{i}", "name": f"Lejos {i}", "avatar": "x.jpg",
            "categories": ["plumbing"], "verified": True, "created_at": "2020-01-01T00:00:00+00:00",
            "membership_expires_at": iso(now() + timedelta(days=30)),
            "zone": {"lat": lat, "lng": lng, "radius_km": 15, "province": {"code": "RM", "name": name}}}
           for i in range(1100)]  # verificados y mas antiguos: antes llenaban el corte de 500 y echaban al local
    await core.db.specialists.insert_many(far)
    out = (await api.get("/api/specialists", headers=client)).json()
    assert [s["specialist_id"] for s in out] == [local["specialist_id"]]


async def test_board_shows_local_requests_even_with_many_newer_ones_elsewhere(api, monkeypatch):
    async def place(*_):
        return "Torino"
    monkeypatch.setattr(geo, "reverse_place", place)
    spec_h, _ = await active_specialist(api, "tablon-spec@x.it")
    client = await register(api, "tablon-cliente@x.it")
    mine = await api.post("/api/requests/board", headers=client, json={
        "title": "Grifo", "description": "Gotea el grifo de la cocina.", "category": "plumbing", "photos": []})
    assert mine.status_code == 200, mine.text
    name, lat, lng = PROVINCES["RM"]
    await core.db.service_requests.insert_many([
        {"request_id": f"req_far{i}", "broadcast": True, "client_id": f"user_far{i}", "title": "Lejos",
         "description": "x", "category": "plumbing", "photos": [], "status": "open",
         "created_at": iso(now() + timedelta(minutes=5 + i)),
         "zone": {"province": {"code": "RM"}, "point": {"type": "Point", "coordinates": [lng, lat]}}}
        for i in range(300)])  # mas nuevas y mas de 200: antes dejaban fuera la de Torino
    out = (await api.get("/api/requests/board", headers=spec_h)).json()
    assert [r["title"] for r in out] == ["Grifo"]


# ---------- 3. /requests respeta la zona ----------
async def test_service_request_follows_the_same_zone_rule_as_chat(api):
    _, roma = await active_specialist(api, "roma@x.it", zone="RM")
    body = {"specialist_id": roma["specialist_id"], "description": "Se rompio la tuberia del bano."}
    torino = await register(api, "desde-torino@x.it")
    assert (await api.post("/api/conversations", headers=torino, json={"specialist_id": roma["specialist_id"]})).status_code == 403
    assert (await api.post("/api/requests", headers=torino, json=body)).status_code == 403  # antes se saltaba la regla
    sin_zona = await register(api, "sin-zona@x.it", at=None)
    assert (await api.post("/api/requests", headers=sin_zona, json=body)).status_code == 409
    en_roma = await register(api, "en-roma@x.it", at=PROVINCES["RM"][1:])
    assert (await api.post("/api/requests", headers=en_roma, json=body)).status_code == 200


# ---------- 4. tareas periodicas ----------
async def test_admin_run_does_all_the_periodic_jobs(api):
    h, uid, did, key = await stuck_diagnosis(api, "barrido@x.it", 20)
    assert (await api.post("/api/admin/seguimiento/run")).status_code == 403
    r = await api.post("/api/admin/seguimiento/run", headers=ADMIN)
    assert r.status_code == 200, r.text
    out = r.json()
    assert set(out) == {"seguimiento", "lista_espera", "confirmaciones", "diagnosticos_atascados"}
    assert out["diagnosticos_atascados"] == 1
    assert (await core.db.diagnoses.find_one({"diagnosis_id": did}))["status"] == "failed"


async def test_one_failing_job_does_not_stop_the_others(api, monkeypatch):
    async def broken():
        raise RuntimeError("boom")
    monkeypatch.setattr(seguimiento.waitlist, "notify_ready", broken)
    out = await seguimiento.run_background_jobs()
    assert "error" in out["lista_espera"] and out["confirmaciones"] == 0


# ---------- 5. motivos de reporte ----------
async def test_spam_reports_do_not_hide_a_specialist_but_real_reasons_do(api):
    _, s = await active_specialist(api, "reportado@x.it")
    sid = s["specialist_id"]
    for i in range(3):
        c = await register(api, f"spam{i}@x.it")
        await api.post("/api/conversations", headers=c, json={"specialist_id": sid})
        assert (await api.post("/api/reports", headers=c, json={"target_type": "specialist", "target_id": sid,
                                                                "reason": "spam"})).status_code == 200
    assert not (await core.db.specialists.find_one({"specialist_id": sid})).get("hidden")
    assert await core.db.reports.count_documents({"target_id": sid}) == 3  # los reportes quedan para el panel
    for i in range(3):
        c = await register(api, f"fraude{i}@x.it")
        await api.post("/api/conversations", headers=c, json={"specialist_id": sid})
        await api.post("/api/reports", headers=c, json={"target_type": "specialist", "target_id": sid, "reason": "fraud"})
    assert (await core.db.specialists.find_one({"specialist_id": sid}))["hidden"] is True


# ---------- 6. /health/ai ----------
async def test_ai_health_needs_the_admin_token(api, monkeypatch):
    monkeypatch.setattr(ai, "_ai_check_cache", {"at": time.monotonic(), "out": {"primary": "xai"}})
    assert (await api.get("/api/health/ai")).status_code == 403
    assert (await api.get("/api/health/ai", headers={"x-admin-token": "mal"})).status_code == 403
    r = await api.get("/api/health/ai", headers=ADMIN)
    assert r.status_code == 200 and r.json() == {"primary": "xai"}


# ---------- 7. fotos sin EXIF ----------
async def test_upload_removes_gps_and_camera_data_and_straightens_the_photo(api, monkeypatch):
    saved = {}
    monkeypatch.setattr(storage, "put_object", lambda path, data, ct: saved.update({path: data}) or {"path": path})
    h = await register(api, "exif@x.it")
    exif = Image.Exif()
    exif[0x010F] = "CamaraSecreta"  # fabricante
    exif[0x0112] = 6  # girada 90 grados
    exif[0x8825] = {1: "N", 2: (45.0, 4.0, 12.0), 3: "E", 4: (7.0, 41.0, 7.0)}  # GPS
    img = BytesIO()
    Image.new("RGB", (40, 20), "blue").save(img, format="JPEG", exif=exif)
    assert "CamaraSecreta" in img.getvalue().decode("latin-1")  # la foto de partida si trae los datos
    r = await api.post("/api/upload", headers=h, files={"file": ("foto.jpg", img.getvalue(), "image/jpeg")})
    assert r.status_code == 200, r.text
    stored = Image.open(BytesIO(saved[r.json()["path"]]))
    assert stored.format == "JPEG" and stored.size == (20, 40)  # enderezada
    assert not stored.getexif() and "CamaraSecreta" not in saved[r.json()["path"]].decode("latin-1")


async def test_upload_still_rejects_non_images(api):
    h = await register(api, "no-imagen@x.it")
    r = await api.post("/api/upload", headers=h, files={"file": ("a.jpg", b"no soy una imagen", "image/jpeg")})
    assert r.status_code == 400


def test_diagnosis_shrink_drops_exif_from_small_jpegs():
    exif = Image.Exif()
    exif[0x010F] = "CamaraSecreta"
    img = BytesIO()
    Image.new("RGB", (30, 30), "red").save(img, format="JPEG", exif=exif)
    assert b"CamaraSecreta" not in diagnosis.shrink_image(img.getvalue())


# ---------- 8. registro duplicado ----------
async def test_two_simultaneous_signups_with_the_same_email_give_one_account_and_no_500(api):
    body = {"email": "doble@x.it", "password": "secret123", "name": "Doble"}
    a, b = await asyncio.gather(api.post("/api/auth/register", json=body), api.post("/api/auth/register", json=body))
    assert sorted([a.status_code, b.status_code]) == [200, 400]
    assert await core.db.users.count_documents({"email": "doble@x.it"}) == 1
