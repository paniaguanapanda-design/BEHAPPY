"""Gratis hasta el primer cliente: el periodo gratis acaba 30 dias despues del primer mensaje de un cliente."""
import asyncio
from datetime import timedelta

from test_preregistro import api, clean_db, days_left, make_profile, register, server  # noqa: F401
from behappy import core, membership, push  # noqa: E402

APP = {"X-BeHappy-Client": "app"}


async def new_specialist(api, email):
    h = {**await register(api, email), **APP}
    spec = await make_profile(api, h)
    await api.get("/api/auth/me", headers=h)
    return h, spec


async def write(api, client_h, spec, text="Hola, se me rompio el grifo"):
    conv = (await api.post("/api/conversations", headers=client_h, json={"specialist_id": spec["specialist_id"]})).json()
    r = await api.post(f"/api/conversations/{conv['conversation_id']}/messages", headers=client_h, json={"text": text})
    assert r.status_code == 200, r.text
    for _ in range(50):  # after_message corre en segundo plano
        await asyncio.sleep(0.02)
        if (await core.db.memberships.find_one({"user_id": spec["user_id"]}) or {}).get("promo_cliente_en"):
            break
    return conv


async def test_new_specialist_waits_for_first_client(api):
    h, spec = await new_specialist(api, "nuevo@example.com")
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["waiting_first_client"] is True
    assert 89.9 < days_left(m["expires_at"]) <= 90
    client = await register(api, "cliente@example.com")
    assert "Mario Rossi" in [s["name"] for s in (await api.get("/api/specialists", headers=client)).json()]


async def test_first_client_message_starts_30_days(api, monkeypatch):
    sent = []

    async def fake_push(uid, title, body, data):
        sent.append((uid, title["es"], data.get("type")))
    monkeypatch.setattr(push, "send_push", fake_push)
    h, spec = await new_specialist(api, "spec1@example.com")
    client = await register(api, "c1@example.com")
    conv = await write(api, client, spec)
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["waiting_first_client"] is False
    assert 29.9 < days_left(m["expires_at"]) <= 30
    assert (spec["user_id"], "¡Te llegó tu primer cliente! 🎉", "membership") in sent
    # puede responder durante esos 30 dias
    r = await api.post(f"/api/conversations/{conv['conversation_id']}/messages", headers=h, json={"text": "Voy mañana"})
    assert r.status_code == 200


async def test_only_first_client_counts(api):
    h, spec = await new_specialist(api, "spec2@example.com")
    await write(api, await register(api, "c2a@example.com"), spec)
    first = (await api.get("/api/membership/me", headers=h)).json()["expires_at"]
    await core.db.memberships.update_one({"user_id": spec["user_id"]}, {"$set": {
        "expires_at": core.iso(core.now() + timedelta(days=12))}})
    await write(api, await register(api, "c2b@example.com"), spec)  # segundo cliente: no cambia nada
    m = await core.db.memberships.find_one({"user_id": spec["user_id"]})
    assert 11.9 < days_left(m["expires_at"]) <= 12 and first


async def test_paid_membership_is_never_shortened(api):
    h, spec = await new_specialist(api, "pagado@example.com")
    await membership.activate_membership(spec["user_id"], "yearly", "revenuecat", core.now() + timedelta(days=300))
    await write(api, await register(api, "c3@example.com"), spec)
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert 299.9 < days_left(m["expires_at"]) <= 300 and m["waiting_first_client"] is False


async def test_promo_off_gives_old_free_month(api, monkeypatch):
    monkeypatch.setattr(membership, "PROMO_PRIMER_CLIENTE", False)
    h, spec = await new_specialist(api, "viejo@example.com")
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["waiting_first_client"] is False and 29.9 < days_left(m["expires_at"]) <= 30


async def test_admin_stats_count_first_clients(api):
    _, a = await new_specialist(api, "sa@example.com")
    await new_specialist(api, "sb@example.com")
    await write(api, await register(api, "c4@example.com"), a)
    from behappy import stats
    assert await stats._count("memberships", {"promo": "primer_cliente", "promo_cliente_en": {"$exists": True}}) == 1
    assert await stats._count("memberships", {"promo": "primer_cliente", "promo_cliente_en": {"$exists": False}}) == 1
