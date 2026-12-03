"""Migracion al arrancar: «gratis hasta el primer trabajo o 3 clientes» para los especialistas ya registrados."""
from test_preregistro import api, clean_db, days_left, make_profile, register, server  # noqa: F401
from behappy import core, membership, migraciones  # noqa: E402
from behappy.core import iso, now  # noqa: E402
from datetime import timedelta  # noqa: E402

APP = {"X-BeHappy-Client": "app"}


async def old_specialist(api, email, source="bienvenida", days=10, clients=0):
    h = {**await register(api, email), **APP}
    spec = await make_profile(api, h)
    await membership.activate_membership(spec["user_id"], "monthly", source, now() + timedelta(days=days))
    for i in range(clients):
        await core.db.conversations.insert_one({"conversation_id": f"c_{email}_{i}", "client_id": f"cli_{email}_{i}",
                                                "specialist_id": spec["specialist_id"], "last_message": "hola"})
    return h, spec


async def test_listar_does_not_change_anything(api, monkeypatch):
    h, spec = await old_specialist(api, "viejo@example.com")
    before = await core.db.memberships.find_one({"user_id": spec["user_id"]}, {"_id": 0})
    monkeypatch.setenv("MIGRACION_PRIMER_TRABAJO", "listar")
    assert await migraciones.migrar_primer_trabajo() == 0
    assert await core.db.memberships.find_one({"user_id": spec["user_id"]}, {"_id": 0}) == before
    assert not await core.db.migraciones.find_one({"_id": migraciones.CLAVE_PRIMER_TRABAJO})


async def test_aplicar_runs_once_and_keeps_existing_clients(api, monkeypatch):
    h1, sin = await old_specialist(api, "sin@example.com")
    h2, dos = await old_specialist(api, "dos@example.com", clients=2)
    h3, tres = await old_specialist(api, "tres@example.com", clients=3)
    h4, paga = await old_specialist(api, "paga@example.com", source="stripe", days=20)
    monkeypatch.setenv("MIGRACION_PRIMER_TRABAJO", "aplicar")
    assert await migraciones.migrar_primer_trabajo() == 2
    m = (await api.get("/api/membership/me", headers=h1)).json()
    assert m["waiting_first_client"] is True and days_left(m["expires_at"]) > 364
    m = (await api.get("/api/membership/me", headers=h2)).json()
    assert m["waiting_first_client"] is True and m["clientes_chat"] == 2
    m = (await api.get("/api/membership/me", headers=h3)).json()
    assert m["waiting_first_client"] is False  # ya tenia 3 clientes: no entra
    m = (await api.get("/api/membership/me", headers=h4)).json()
    assert m["source"] == "stripe" and m["waiting_first_client"] is False  # quien paga no se toca
    assert await migraciones.migrar_primer_trabajo() == 0  # no se repite


async def test_without_variable_does_nothing(api, monkeypatch):
    monkeypatch.delenv("MIGRACION_PRIMER_TRABAJO", raising=False)
    await old_specialist(api, "nada@example.com")
    assert await migraciones.migrar_primer_trabajo() == 0
