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
