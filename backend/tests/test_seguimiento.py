"""Seguimiento a los 3 y 7 dias: solo a quien dio permiso, una sola vez por etapa, y apagado por defecto."""
from datetime import timedelta

from test_preregistro import api, clean_db, server, register  # noqa: F401
from behappy import core, seguimiento  # noqa: E402
from behappy.core import iso, now  # noqa: E402


async def _diagnosis(user_id, days_ago, lang="es", did=None):
    did = did or f"d-{user_id}-{days_ago}"
    await core.db.diagnoses.insert_one({"diagnosis_id": did, "user_id": user_id, "status": "ready",
                                        "language": lang, "is_deleted": False,
                                        "created_at": iso(now() - timedelta(days=days_ago, hours=6))})
    return did


async def test_off_by_default_sends_nothing(api, monkeypatch):
    monkeypatch.delenv("SEGUIMIENTO_ACTIVO", raising=False)
    sent = []

    async def fake(to, subject, text, html):
        sent.append(to)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "apagado@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "apagado@test.com"}))["user_id"]
    await _diagnosis(uid, 3)
    assert await seguimiento.run_followups() == {"enabled": False, "d3": 0, "d7": 0}
    assert sent == []


async def test_sends_only_with_consent_and_once(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append((to, subject))
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)

    h_si = await register(api, "si@test.com")
    await api.put("/api/me/seguimiento", headers=h_si, json={"ok": True})
    h_no = await register(api, "no@test.com")  # no dio permiso
    uid_si = (await core.db.users.find_one({"email": "si@test.com"}))["user_id"]
    uid_no = (await core.db.users.find_one({"email": "no@test.com"}))["user_id"]
    await _diagnosis(uid_si, 3)
    await _diagnosis(uid_no, 3)

    first = await seguimiento.run_followups()
    assert first["d3"] == 1
    assert sent == [("si@test.com", "¿Ya lo resolviste?")]
    assert await seguimiento.run_followups() == {"enabled": True, "d3": 0, "d7": 0}  # no se repite
    assert [to for to, _ in sent] == ["si@test.com"]


async def test_day_seven_and_italian_copy(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append(subject)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "it@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "it@test.com"}))["user_id"]
    await _diagnosis(uid, 7, lang="it")
    result = await seguimiento.run_followups()
    assert result["d7"] == 1
    assert sent == ["Come è andata a casa?"]


async def test_too_recent_is_not_sent(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append(to)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "reciente@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "reciente@test.com"}))["user_id"]
    await _diagnosis(uid, 1)
    assert (await seguimiento.run_followups())["d3"] == 0
    assert sent == []


async def test_consent_can_be_withdrawn(api):
    h = await register(api, "retira@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    r = await api.put("/api/me/seguimiento", headers=h, json={"ok": False})
    assert r.status_code == 200 and r.json() == {"ok": False}
    doc = await core.db.users.find_one({"email": "retira@test.com"})
    assert doc["seguimiento_ok"] is False


async def test_whatsapp_number_needs_country_prefix_and_consent(api):
    h = await register(api, "wa@test.com")
    bad = await api.put("/api/me/whatsapp", headers=h, json={"phone": "347 000 1753", "ok": True})
    assert bad.status_code == 400
    r = await api.put("/api/me/whatsapp", headers=h, json={"phone": "+39 347 000 1753", "ok": True})
    assert r.status_code == 200 and r.json() == {"phone": "+393470001753", "ok": True}
    assert (await api.get("/api/me/whatsapp", headers=h)).json() == {"phone": "+393470001753", "ok": True}
    await api.put("/api/me/whatsapp", headers=h, json={"phone": "+39 347 000 1753", "ok": False})
    doc = await core.db.users.find_one({"email": "wa@test.com"})
    assert doc["whatsapp_ok"] is False and doc["whatsapp_phone"] is None  # retirar el permiso borra el numero


async def test_consent_can_be_read(api):
    h = await register(api, "lee@test.com")
    assert (await api.get("/api/me/seguimiento", headers=h)).json() == {"ok": False}
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    assert (await api.get("/api/me/seguimiento", headers=h)).json() == {"ok": True}


async def test_followup_lands_in_inbox_and_sends_push(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    pushes = []

    async def fake_email(to, subject, text, html):
        return True

    async def fake_push(user_id, title, body, data):
        pushes.append((user_id, data))
    monkeypatch.setattr(seguimiento, "send_email", fake_email)
    monkeypatch.setattr(seguimiento.push, "send_push", fake_push)
    h = await register(api, "bandeja@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "bandeja@test.com"}))["user_id"]
    await _diagnosis(uid, 3)
    assert (await seguimiento.run_followups())["d3"] == 1
    avisos = (await api.get("/api/me/avisos", headers=h)).json()
    assert avisos["unread"] == 1 and avisos["items"][0]["subject"] == "¿Ya lo resolviste?"
    assert avisos["items"][0]["stage"] == "d3"
    assert pushes and pushes[0][0] == uid and pushes[0][1]["type"] == "notice"
    assert (await api.post("/api/me/avisos/read", headers=h)).status_code == 200
    assert (await api.get("/api/me/avisos", headers=h)).json()["unread"] == 0


async def test_inbox_is_private_and_requires_login(api):
    assert (await api.get("/api/me/avisos")).status_code in (401, 403)
    h = await register(api, "solo@test.com")
    assert (await api.get("/api/me/avisos", headers=h)).json() == {"unread": 0, "items": []}
