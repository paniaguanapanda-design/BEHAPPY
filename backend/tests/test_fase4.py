"""Cuarta ronda: limite de IA por IP, enlaces de moderacion que caducan, limpieza de arranque de una sola vez,
mensajes anteriores del chat, valoraciones por agregacion e informe de referidos en bloques."""
import asyncio
from datetime import timedelta

import pytest

from test_preregistro import TORINO_POINT, api, clean_db, make_profile, register, server  # noqa: F401
from behappy import admin, ai, core, diagnosis, migraciones, pro  # noqa: E402
from behappy.core import iso, now  # noqa: E402

ADMIN = {"x-admin-token": "test-admin-token"}
GOOD = {"is_home_problem": True, "is_appliance": False, "title_es": "Pintar", "title_it": "Pittura",
        "category": "masonry", "description": "Pintar.", "difficulty": "expert", "safety_warnings": [],
        "materials": [], "tools": [], "steps": []}


@pytest.fixture(autouse=True)
def admin_token(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")


async def active_specialist(api, email):
    h = await register(api, email)
    s = await make_profile(api, h)
    await core.db.specialists.update_one({"specialist_id": s["specialist_id"]},
                                         {"$set": {"membership_expires_at": iso(now() + timedelta(days=30))}})
    return h, s


# ---------- limite de diagnosticos por IP ----------
async def test_ai_diagnoses_are_limited_per_ip_across_accounts(api, monkeypatch):
    monkeypatch.setattr(diagnosis, "DIAG_IP_POR_HORA", 3)

    async def fake(prompt, image_b64=None):
        return GOOD
    monkeypatch.setattr(ai, "gemini_json", fake)
    a, b = await register(api, "ip-a@x.it"), await register(api, "ip-b@x.it")
    mia = {"cf-connecting-ip": "203.0.113.50"}
    body = {"note": "pintar", "language": "es"}
    codes = []
    for h in (a, b, a, b):  # dos cuentas distintas desde la misma IP
        codes.append((await api.post("/api/diagnose", headers={**h, **mia}, json=body)).status_code)
    assert codes == [200, 200, 200, 429]
    otra = {"cf-connecting-ip": "198.51.100.77"}  # otra IP no se ve afectada
    assert (await api.post("/api/diagnose", headers={**a, **otra}, json=body)).status_code == 200


# ---------- enlaces de decision ----------
def test_decision_tokens_expire_and_are_bound_to_what_they_approve(monkeypatch):
    t = admin.make_decision_token("spec", "spec_1", "show", "2026-12-03T10:00")
    assert admin.check_decision_token(t, "spec", "spec_1", "show", "2026-12-03T10:00")
    assert not admin.check_decision_token(t, "spec", "spec_1", "remove", "2026-12-03T10:00")  # otra decision
    assert not admin.check_decision_token(t, "spec", "spec_2", "show", "2026-12-03T10:00")  # otro perfil
    assert not admin.check_decision_token(t, "store", "spec_1", "show", "2026-12-03T10:00")  # otro tipo
    assert not admin.check_decision_token(t, "spec", "spec_1", "show", "2027-01-01T00:00")  # otro episodio
    assert not admin.check_decision_token("0" * 64, "spec", "spec_1", "show") and not admin.check_decision_token("", "spec", "x", "show")
    monkeypatch.setattr(admin, "DECISION_DIAS", -1)
    assert not admin.check_decision_token(admin.make_decision_token("spec", "spec_1", "show"), "spec", "spec_1", "show")


async def test_specialist_decision_link_only_works_for_the_current_hiding(api):
    _, s = await active_specialist(api, "oculto@x.it")
    sid = s["specialist_id"]
    first = iso(now())
    await core.db.specialists.update_one({"specialist_id": sid}, {"$set": {"hidden": True, "hidden_at": first}})
    url = f"/api/admin/specialists/{sid}/decide"
    tok = pro._spec_decision_token(sid, "show", first)
    assert (await api.get(url, params={"d": "show", "t": tok})).status_code == 200
    # se oculta otra vez mas tarde: el enlace del primer correo ya no sirve
    await core.db.specialists.update_one({"specialist_id": sid}, {"$set": {"hidden_at": iso(now() + timedelta(seconds=5))}})
    assert (await api.get(url, params={"d": "show", "t": tok})).status_code == 403
    assert (await api.post(url + "?d=show", data={"t": tok})).status_code == 403
    cur = (await core.db.specialists.find_one({"specialist_id": sid}))["hidden_at"]
    ok = await api.post(url + "?d=show", data={"t": pro._spec_decision_token(sid, "show", cur)})
    assert ok.status_code == 200
    assert (await core.db.specialists.find_one({"specialist_id": sid}))["hidden"] is False


# ---------- limpieza de arranque de una sola vez ----------
async def seed_legacy():
    await core.db.specialists.insert_many([
        {"specialist_id": "spec_a", "user_id": "u_a", "category": "plumbing", "city": "Torino", "document_number": "X1",
         "verification_status": "verified", "verified": True},  # verificado sin revisor: vuelve a revision
        {"specialist_id": "spec_b", "user_id": "u_b", "categories": ["appliances", "electrical"], "verification_status": "verified",
         "verified": True, "verified_by": "admin"},
        {"specialist_id": "spec_c", "user_id": "u_c", "category": "hvac_inexistente"}])


async def test_startup_cleanup_runs_once_and_does_what_the_old_startup_did(api):
    await seed_legacy()
    assert await migraciones.limpieza_arranque() is True
    a = await core.db.specialists.find_one({"specialist_id": "spec_a"})
    assert a["categories"] == ["plumbing"] and "category" not in a and "city" not in a and "document_number" not in a
    assert a["verification_status"] == "in_review" and a["verified"] is False
    b = await core.db.specialists.find_one({"specialist_id": "spec_b"})
    assert b["categories"] == ["electrical"] and b["verification_status"] == "verified"  # el revisado por admin se queda
    assert (await core.db.specialists.find_one({"specialist_id": "spec_c"}))["categories"] == []
    assert (await core.db.migraciones.find_one({"_id": migraciones.CLAVE_LIMPIEZA}))["estado"] == "aplicada"
    # segundo arranque: no toca nada (antes volvia a revisar a todos cada vez que despertaba el servidor)
    await core.db.specialists.update_one({"specialist_id": "spec_b"}, {"$unset": {"verified_by": ""}})
    assert await migraciones.limpieza_arranque() is False
    assert (await core.db.specialists.find_one({"specialist_id": "spec_b"}))["verification_status"] == "verified"


async def test_startup_cleanup_is_retried_if_it_fails_halfway(api, monkeypatch):
    await seed_legacy()
    original = core.db.specialists.update_many

    async def boom(*a, **k):
        raise RuntimeError("base caida")
    monkeypatch.setattr(type(core.db.specialists), "update_many", boom)
    with pytest.raises(RuntimeError):
        await migraciones.limpieza_arranque()
    monkeypatch.undo()
    assert await core.db.migraciones.find_one({"_id": migraciones.CLAVE_LIMPIEZA}) is None  # sin marca: se reintenta
    assert await migraciones.limpieza_arranque() is True


# ---------- chat: mensajes anteriores ----------
async def test_chat_messages_can_be_read_in_older_pages(api):
    h, s = await active_specialist(api, "chat-esp@x.it")
    c = await register(api, "chat-cli@x.it")
    conv = (await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})).json()
    cid = conv["conversation_id"]
    base = now() - timedelta(hours=1)
    await core.db.messages.insert_many([
        {"message_id": f"m{i}", "conversation_id": cid, "sender_id": conv["client_id"], "sender_name": "C", "text": f"t{i}",
         "kind": "text", "created_at": iso(base + timedelta(minutes=i))} for i in range(7)])
    await core.db.conversations.update_one({"conversation_id": cid}, {"$set": {f"unread.{conv['client_id']}": 5}})
    last = (await api.get(f"/api/conversations/{cid}/messages", headers=c, params={"limit": 3})).json()
    assert [m["text"] for m in last] == ["t4", "t5", "t6"]  # los 3 ultimos, de viejo a nuevo
    assert (await core.db.conversations.find_one({"conversation_id": cid}))["unread"][conv["client_id"]] == 0
    await core.db.conversations.update_one({"conversation_id": cid}, {"$set": {f"unread.{conv['client_id']}": 5}})
    older = (await api.get(f"/api/conversations/{cid}/messages", headers=c,
                           params={"limit": 3, "before": last[0]["created_at"]})).json()
    assert [m["text"] for m in older] == ["t1", "t2", "t3"]
    assert (await core.db.conversations.find_one({"conversation_id": cid}))["unread"][conv["client_id"]] == 5  # leer lo viejo no marca leido
    first = (await api.get(f"/api/conversations/{cid}/messages", headers=c,
                           params={"limit": 3, "before": older[0]["created_at"]})).json()
    assert [m["text"] for m in first] == ["t0"]
    assert (await api.get(f"/api/conversations/{cid}/messages", headers=c, params={"limit": 501})).status_code == 422
    assert len((await api.get(f"/api/conversations/{cid}/messages", headers=c)).json()) == 7  # sin parametros: igual que antes
    other = await register(api, "chat-ajeno@x.it")
    assert (await api.get(f"/api/conversations/{cid}/messages", headers=other, params={"before": iso(now())})).status_code == 404


# ---------- valoraciones por agregacion ----------
async def test_rating_average_is_computed_by_the_database_and_recalculated_on_delete(api):
    h, s = await active_specialist(api, "valorado@x.it")
    sid = s["specialist_id"]
    clientes = []
    for i, nota in enumerate((5, 4, 3)):
        c = await register(api, f"val{i}@x.it")
        conv = (await api.post("/api/conversations", headers=c, json={"specialist_id": sid})).json()
        await core.db.conversations.update_one({"conversation_id": conv["conversation_id"]}, {"$set": {"first_reply_at": iso(now())}})
        await api.post(f"/api/conversations/{conv['conversation_id']}/messages", headers=c, json={"text": "hola"})
        assert (await api.post(f"/api/specialists/{sid}/reviews", headers=c, json={"rating": nota})).status_code == 200
        clientes.append(c)
    spec = await core.db.specialists.find_one({"specialist_id": sid})
    assert spec["rating_avg"] == 4.0 and spec["reviews_count"] == 3
    assert (await api.post("/api/auth/delete-account", headers=clientes[0], json={"password": "secret123"})).status_code == 200
    spec = await core.db.specialists.find_one({"specialist_id": sid})
    assert spec["rating_avg"] == 3.5 and spec["reviews_count"] == 2  # sin la de 5
    for c in clientes[1:]:
        await api.post("/api/auth/delete-account", headers=c, json={"password": "secret123"})
    spec = await core.db.specialists.find_one({"specialist_id": sid})
    assert spec["rating_avg"] is None and spec["reviews_count"] == 0


# ---------- informe de referidos en bloques ----------
async def test_referral_report_counts_across_blocks(api, monkeypatch):
    monkeypatch.setattr(admin, "REFERIDOS_BLOQUE", 7)
    users = [{"user_id": f"u{i}", "email": f"u{i}@x.it", "referido_por": "ana" if i % 3 else "luis", "referido_en": iso(now())}
             for i in range(25)]
    await core.db.users.insert_many(users)
    activos = [f"u{i}" for i in (1, 2, 8, 9, 15, 24, 0)]  # repartidos en varios bloques
    await core.db.diagnoses.insert_many([{"diagnosis_id": f"d{u}", "user_id": u, "status": "ready"} for u in activos]
                                        + [{"diagnosis_id": "dfail", "user_id": "u3", "status": "failed"}])
    r = await api.get("/api/admin/referidos", headers=ADMIN)
    assert r.status_code == 200, r.text
    out = r.json()
    por = {c["codigo"]: c for c in out["codigos"]}
    assert out["total_registrados"] == 25 and out["total_activos"] == 7
    assert por["luis"]["registrados"] == 9 and por["luis"]["activos"] == 4  # u0, u9, u15, u24 (multiplos de 3)
    assert por["ana"]["registrados"] == 16 and por["ana"]["activos"] == 3  # u1, u2, u8; el diagnostico fallido de u3 no cuenta


# ---------- chat: borrar para ambos ----------
async def test_only_the_sender_can_delete_a_message_for_both_and_preview_follows(api):
    h, s = await active_specialist(api, "borrar-esp@x.it")
    c = await register(api, "borrar-cli@x.it")
    cid = (await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})).json()["conversation_id"]
    m1 = (await api.post(f"/api/conversations/{cid}/messages", headers=c, json={"text": "primero"})).json()
    m2 = (await api.post(f"/api/conversations/{cid}/messages", headers=c, json={"text": "segundo"})).json()
    assert (await api.delete(f"/api/conversations/{cid}/messages/{m2['message_id']}", headers=h)).status_code == 403
    assert (await api.delete(f"/api/conversations/{cid}/messages/{m2['message_id']}", headers=c)).status_code == 200
    texts = [m["text"] for m in (await api.get(f"/api/conversations/{cid}/messages", headers=h)).json()]
    assert texts == ["primero"]  # desaparece para la otra parte tambien
    conv = (await api.get(f"/api/conversations/{cid}", headers=h)).json()
    assert conv["last_message"] == "primero"
    assert (await api.delete(f"/api/conversations/{cid}/messages/{m1['message_id']}", headers=c)).status_code == 200
    assert (await api.get(f"/api/conversations/{cid}", headers=h)).json()["last_message"] == ""
    assert (await api.delete(f"/api/conversations/{cid}/messages/{m1['message_id']}", headers=c)).status_code == 404


async def test_delete_conversation_for_both_unless_it_is_tied_to_a_job(api):
    h, s = await active_specialist(api, "borrarc-esp@x.it")
    c = await register(api, "borrarc-cli@x.it")
    cid = (await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})).json()["conversation_id"]
    await api.post(f"/api/conversations/{cid}/messages", headers=c, json={"text": "hola"})
    other = await register(api, "borrarc-ajeno@x.it")
    assert (await api.delete(f"/api/conversations/{cid}", headers=other)).status_code == 404
    assert (await api.delete(f"/api/conversations/{cid}", headers=h)).status_code == 200
    assert (await api.get(f"/api/conversations/{cid}", headers=c)).status_code == 404
    assert await core.db.messages.count_documents({"conversation_id": cid}) == 0
    cid2 = (await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})).json()["conversation_id"]
    await core.db.service_requests.insert_one({"request_id": "req_x", "conversation_id": cid2, "status": "completed"})
    assert (await api.delete(f"/api/conversations/{cid2}", headers=c)).status_code == 409
    assert (await api.get(f"/api/conversations/{cid2}", headers=c)).status_code == 200
