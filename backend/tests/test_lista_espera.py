"""Lista de espera por provincia: cuenta cuantas personas buscan tecnico en cada provincia, sin mostrar nombres."""
from test_preregistro import api, clean_db, server, register, PROVINCES  # noqa: F401
from behappy import core  # noqa: E402

MILANO_POINT = (45.4642, 9.1900)
ROMA_POINT = (41.9028, 12.4964)


async def test_join_requires_province(api):
    h = await register(api, "sinzona@test.com", at=None)
    r = await api.post("/api/waitlist", headers=h, json={})
    assert r.status_code == 400, r.text


async def test_join_counts_by_province_without_names(api):
    h1 = await register(api, "uno@test.com")
    h2 = await register(api, "dos@test.com")
    h3 = await register(api, "tres@test.com", at=ROMA_POINT)
    r = await api.post("/api/waitlist", headers=h1, json={"category": "plumbing"})
    assert r.status_code == 200, r.text
    assert r.json()["joined"] is True and r.json()["count"] == 1
    r = await api.post("/api/waitlist", headers=h2, json={})
    assert r.json()["count"] == 2
    r = await api.get("/api/waitlist", headers=h3)
    assert r.json()["count"] == 0 and r.json()["joined"] is False  # Roma no cuenta a Torino
    body = r.text
    assert "uno@test.com" not in body and "dos@test.com" not in body


async def test_join_is_idempotent(api):
    h = await register(api, "repite@test.com")
    await api.post("/api/waitlist", headers=h, json={"category": "plumbing"})
    r = await api.post("/api/waitlist", headers=h, json={"category": "electrical"})
    assert r.status_code == 200 and r.json()["count"] == 1
    assert await core.db.waitlist.count_documents({}) == 1


async def test_invalid_category_is_rejected(api):
    h = await register(api, "oficio@test.com")
    r = await api.post("/api/waitlist", headers=h, json={"category": "astronauta"})
    assert r.status_code == 400


async def test_waitlist_requires_login(api):
    r = await api.get("/api/waitlist")
    assert r.status_code in (401, 403)


async def test_waitlist_gets_one_email_when_a_specialist_is_active(api, monkeypatch):
    from datetime import timedelta
    from behappy import waitlist
    from behappy.core import iso, now
    sent = []

    async def fake(to, subject, text, html):
        sent.append(to)
        return True
    monkeypatch.setattr(waitlist, "send_email", fake)
    h = await register(api, "espera@test.com")
    await api.post("/api/waitlist", headers=h, json={})
    # sin especialistas: no se avisa
    assert await waitlist.notify_ready() == 0
    # especialista con membresia vencida: no cuenta
    await core.db.specialists.insert_one({"specialist_id": "vencido", "zone": {"province": {"code": "TO", "name": "Torino"}},
                                          "membership_expires_at": iso(now() - timedelta(days=1))})
    assert await waitlist.notify_ready() == 0
    # especialista activo en Torino: se avisa una sola vez
    await core.db.specialists.insert_one({"specialist_id": "activo", "zone": {"province": {"code": "TO", "name": "Torino"}},
                                          "membership_expires_at": iso(now() + timedelta(days=30))})
    assert await waitlist.notify_ready() == 1
    assert sent == ["espera@test.com"]
    assert await waitlist.notify_ready() == 0


async def test_waits_for_the_trade_they_asked_for(api, monkeypatch):
    from datetime import timedelta
    from behappy import waitlist
    from behappy.core import iso, now
    sent = []

    async def fake(to, subject, text, html):
        sent.append(subject)
        return True
    monkeypatch.setattr(waitlist, "send_email", fake)
    h = await register(api, "electricista@test.com")
    await core.db.users.update_one({"email": "electricista@test.com"}, {"$set": {"lang": "fr"}})
    await api.post("/api/waitlist", headers=h, json={"category": "electrical"})
    spec = {"zone": {"province": {"code": "TO", "name": "Torino"}}, "membership_expires_at": iso(now() + timedelta(days=30))}
    await core.db.specialists.insert_one({"specialist_id": "fontanero", "categories": ["plumbing"], **spec})
    assert await waitlist.notify_ready() == 0
    await core.db.specialists.insert_one({"specialist_id": "luz", "categories": ["electrical"], **spec})
    assert await waitlist.notify_ready() == 1 and sent == [waitlist.MESSAGES["fr"][0]]
