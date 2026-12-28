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
    assert set(out) == {"seguimiento", "lista_espera", "confirmaciones", "diagnosticos_atascados", "documentos_identidad", "paginas_de_redes",
                        "pedidos_en_redes"}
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
        conv = (await api.post("/api/conversations", headers=c, json={"specialist_id": sid})).json()
        await core.db.conversations.update_one({"conversation_id": conv["conversation_id"]},
                                               {"$set": {"first_reply_at": iso(now())}})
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


# ================= Fase 3: abuso sin verificacion de correo, login, documentos =================
from test_primer_cliente import answer, new_specialist, write  # noqa: E402


async def test_clients_who_get_no_reply_do_not_end_the_free_period(api):
    h, spec = await new_specialist(api, "ignorado@x.it")
    for i in range(5):  # 5 cuentas escriben y el especialista no responde a ninguna
        await write(api, await register(api, f"fantasma{i}@x.it"), spec)
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["waiting_first_client"] is True and m["clientes_chat"] == 0


async def test_reviews_need_the_specialist_to_have_replied(api):
    h, spec = await new_specialist(api, "resena@x.it")
    c = await register(api, "resenador@x.it")
    conv = await write(api, c, spec)
    url = f"/api/specialists/{spec['specialist_id']}/reviews"
    assert (await api.post(url, headers=c, json={"rating": 1})).status_code == 403  # sin respuesta: no hubo trato
    await answer(api, h, conv)
    assert (await api.post(url, headers=c, json={"rating": 5})).status_code == 200


async def test_reports_without_a_reply_do_not_hide_the_profile(api):
    _, s = await active_specialist(api, "calumniado@x.it")
    for i in range(4):
        c = await register(api, f"calumnia{i}@x.it")
        await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})
        await api.post("/api/reports", headers=c, json={"target_type": "specialist", "target_id": s["specialist_id"],
                                                        "reason": "fraud"})
    assert not (await core.db.specialists.find_one({"specialist_id": s["specialist_id"]})).get("hidden")


async def test_confirmed_jobs_bonus_has_a_monthly_cap(api, monkeypatch):
    monkeypatch.setattr(diagnosis, "BONO_CONFIRMACION_DIAG", 2)
    monkeypatch.setattr(diagnosis, "BONO_CONFIRMACION_MAX", 5)
    h = await register(api, "bonos@x.it")
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    for i in range(4):
        await core.db.service_requests.insert_one({"request_id": f"req_b{i}", "client_id": uid})
    got = [await diagnosis.bono_confirmacion(uid, f"req_b{i}") for i in range(4)]
    assert got == [True, True, True, False]  # 2 + 2 + 1 (recortado al tope) y el cuarto ya no suma
    user = await core.db.users.find_one({"user_id": uid})
    assert diagnosis.bono_confirmacion_mes(user) == 5
    q = (await api.get("/api/diagnoses/quota", headers=h)).json()
    assert q["limit"] >= 5


async def test_failing_a_login_from_one_ip_does_not_lock_the_owner_out(api):
    await register(api, "dueno@x.it")
    attacker = {"cf-connecting-ip": "203.0.113.7"}
    for _ in range(8):
        assert (await api.post("/api/auth/login", headers=attacker, json={"email": "dueno@x.it", "password": "mala"})).status_code == 401
    assert (await api.post("/api/auth/login", headers=attacker, json={"email": "dueno@x.it", "password": "mala"})).status_code == 429
    owner = {"cf-connecting-ip": "198.51.100.9"}
    ok = await api.post("/api/auth/login", headers=owner, json={"email": "dueno@x.it", "password": "secret123"})
    assert ok.status_code == 200  # antes: bloqueado por los intentos del otro


async def test_identity_documents_are_deleted_after_the_review_period(api, monkeypatch):
    borrados = []
    monkeypatch.setattr(storage, "delete_object", lambda path: borrados.append(path))
    h, s = await active_specialist(api, "documento@x.it")
    sid = s["specialist_id"]
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    path = f"behappy/uploads/{uid}/dni.jpg"
    await core.db.files.insert_one({"storage_path": path, "owner_id": uid, "is_deleted": False})
    assert (await api.post("/api/specialists/me/verify", headers=h, json={"document_image": path})).status_code == 200
    assert await admin.purge_verification_documents() == 0  # en revision: se conserva
    assert (await api.post(f"/api/admin/verifications/{sid}/approve", headers=ADMIN)).status_code == 200
    doc = await core.db.specialists.find_one({"specialist_id": sid})
    assert doc["verification_document"] == path and doc["verification_document_delete_after"] > iso(now() + timedelta(days=29))
    assert await admin.purge_verification_documents() == 0 and borrados == []  # aun dentro del plazo
    await core.db.specialists.update_one({"specialist_id": sid}, {"$set": {"verification_document_delete_after": iso(now() - timedelta(minutes=1))}})
    assert await admin.purge_verification_documents() == 1
    assert borrados == [path]
    doc = await core.db.specialists.find_one({"specialist_id": sid})
    assert "verification_document" not in doc and doc["verification_status"] == "verified" and doc["verification_document_deleted_at"]
    assert (await core.db.files.find_one({"storage_path": path}))["is_deleted"] is True


async def test_old_reviewed_documents_get_a_deadline_and_a_failed_delete_is_retried(api, monkeypatch):
    h, s = await active_specialist(api, "antiguo@x.it")
    sid = s["specialist_id"]
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    path = f"behappy/uploads/{uid}/viejo.jpg"
    await core.db.specialists.update_one({"specialist_id": sid}, {"$set": {"verification_status": "verified", "verification_document": path}})
    assert await admin.purge_verification_documents() == 0  # no se borra de golpe: se le da un plazo desde hoy
    doc = await core.db.specialists.find_one({"specialist_id": sid})
    assert doc["verification_document"] == path and doc["verification_document_delete_after"] > iso(now() + timedelta(days=29))
    await core.db.specialists.update_one({"specialist_id": sid}, {"$set": {"verification_document_delete_after": iso(now() - timedelta(minutes=1))}})

    def boom(p):
        raise RuntimeError("almacenamiento caido")
    monkeypatch.setattr(storage, "delete_object", boom)
    assert await admin.purge_verification_documents() == 0
    assert (await core.db.specialists.find_one({"specialist_id": sid}))["verification_document"] == path  # se reintenta luego
    monkeypatch.setattr(storage, "delete_object", lambda p: None)
    assert await admin.purge_verification_documents() == 1


async def test_sending_a_new_document_cancels_the_deletion_deadline(api):
    h, s = await active_specialist(api, "reenvio@x.it")
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    await core.db.specialists.update_one({"specialist_id": s["specialist_id"]},
                                         {"$set": {"verification_document_delete_after": iso(now() + timedelta(days=3))}})
    assert (await api.post("/api/specialists/me/verify", headers=h, json={"document_image": f"behappy/uploads/{uid}/nuevo.jpg"})).status_code == 200
    assert "verification_document_delete_after" not in await core.db.specialists.find_one({"specialist_id": s["specialist_id"]})


# ================= Fase 5: codigo muerto fuera =================
async def test_dead_native_and_revenuecat_endpoints_are_gone(api):
    h = await register(api, "muerto@x.it")
    for method, url in (("post", "/api/membership/revenuecat-sync"), ("post", "/api/featured/sync"),
                        ("get", "/api/featured/status"), ("post", "/api/push/token")):
        r = await getattr(api, method)(url, headers=h)
        assert r.status_code in (404, 405), (url, r.status_code)


async def test_settings_report_whether_this_browser_can_get_alerts(api):
    h, s = await active_specialist(api, "avisos-web@x.it")
    assert (await api.get("/api/specialists/me/settings", headers=h)).json()["has_push"] is False
    await api.post("/api/push/web", headers=h, json={"endpoint": "https://fcm.googleapis.com/fcm/send/abc123456789",
                                                     "p256dh": "BPtestkeyaaaaaaaaaa", "auth": "authkey1"})
    assert (await api.get("/api/specialists/me/settings", headers=h)).json()["has_push"] is True
