"""Gratis hasta el primer trabajo o 3 clientes en el chat (Daniel, 3/12/2026)."""
import asyncio
from datetime import timedelta

from test_preregistro import api, clean_db, days_left, make_profile, register, server  # noqa: F401
from behappy import core, membership, diagnosis, marketplace  # noqa: E402
from behappy.core import iso, now  # noqa: E402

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
    await asyncio.sleep(0.2)  # after_message corre en segundo plano
    return conv


async def test_new_specialist_waits_for_trigger(api):
    h, spec = await new_specialist(api, "nuevo@example.com")
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["waiting_first_client"] is True
    assert m["clientes_chat"] == 0 and m["clientes_para_cobrar"] == membership.CLIENTES_PARA_COBRAR


async def test_one_or_two_clients_do_not_trigger(api):
    h, spec = await new_specialist(api, "dos@example.com")
    for i in range(2):
        c = await register(api, f"cli{i}@example.com")
        await write(api, c, spec)
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["waiting_first_client"] is True and m["clientes_chat"] == 2
    assert days_left(m["expires_at"]) > 300  # sigue con el tope, no con los 7 dias


async def test_three_distinct_clients_start_7_day_notice(api):
    h, spec = await new_specialist(api, "tres@example.com")
    for i in range(3):
        c = await register(api, f"cliente{i}@example.com")
        await write(api, c, spec)
        await write(api, c, spec, "otro mensaje del mismo cliente")  # repetido no cuenta
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["waiting_first_client"] is False and m["clientes_chat"] == 3
    assert 6.9 < days_left(m["expires_at"]) <= 7


async def test_paid_membership_is_never_shortened(api):
    h, spec = await new_specialist(api, "pagado@example.com")
    await membership.activate_membership(spec["user_id"], "monthly", "stripe")
    before = (await core.db.memberships.find_one({"user_id": spec["user_id"]}))["expires_at"]
    for i in range(3):
        c = await register(api, f"pc{i}@example.com")
        await write(api, c, spec)
    after = (await core.db.memberships.find_one({"user_id": spec["user_id"]}))["expires_at"]
    assert after == before


async def test_confirmed_job_waits_48h_then_counts(api):
    h, spec = await new_specialist(api, "trabajo@example.com")
    req = {"request_id": "req_test_1", "client_id": "cli_obra",
           "specialist_id": spec["specialist_id"], "specialist_user_id": spec["user_id"],
           "status": "completed", "created_at": iso(now()),
           "confirmacion": {"estado": "pendiente", "hasta": iso(now() - timedelta(minutes=1))}}
    await core.db.service_requests.insert_one(dict(req))
    assert await marketplace.finalize_confirmations() == 1
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["waiting_first_client"] is False and 6.9 < days_left(m["expires_at"]) <= 7
    assert await marketplace.finalize_confirmations() == 0  # no se cuenta dos veces


async def test_bonus_adds_two_diagnoses_once(api):
    client_user = {"user_id": "cli_bono", "role": "client"}
    await core.db.users.insert_one({"user_id": "cli_bono", "role": "client"})
    await core.db.service_requests.insert_one({"request_id": "req_bono", "client_id": "cli_bono", "status": "completed"})
    assert await diagnosis.bono_confirmacion("cli_bono", "req_bono") is True
    assert await diagnosis.bono_confirmacion("cli_bono", "req_bono") is False  # un bono por trabajo
    u = await core.db.users.find_one({"user_id": "cli_bono"})
    assert diagnosis.bono_confirmacion_mes(u) == diagnosis.BONO_CONFIRMACION_DIAG
    assert diagnosis.bono_confirmacion_mes(client_user) == 0


async def test_client_confirms_job_from_chat_and_specialist_can_object(api):
    h, spec = await new_specialist(api, "chatobra@example.com")
    c = await register(api, "clientechat@example.com")
    conv = await write(api, c, spec)
    # antes de que el especialista responda no se puede confirmar
    r = await api.post(f"/api/conversations/{conv['conversation_id']}/confirmar", headers=c)
    assert r.status_code == 409
    r = await api.post(f"/api/conversations/{conv['conversation_id']}/messages", headers=h, json={"text": "Voy mañana"})
    assert r.status_code == 200, r.text
    await asyncio.sleep(0.2)
    r = await api.post(f"/api/conversations/{conv['conversation_id']}/confirmar", headers=c)
    assert r.status_code == 200, r.text
    rid = r.json()["request_id"]
    again = await api.post(f"/api/conversations/{conv['conversation_id']}/confirmar", headers=c)
    assert again.status_code == 409  # un solo trabajo por chat
    got = (await api.get(f"/api/conversations/{conv['conversation_id']}", headers=h)).json()
    assert got["trabajo"]["estado"] == "pendiente" and got["trabajo"]["request_id"] == rid
    r = await api.post(f"/api/requests/{rid}/objetar", headers=h)
    assert r.status_code == 200, r.text
    # objetado: no se cuenta como trabajo
    assert await marketplace.finalize_confirmations() == 0


def test_aviso_migracion_dice_gratis_hasta_primer_cliente_sin_precio():
    """Aviso a los inscritos antes del cambio: sin precios y sin «primer mes gratis» (regla de especialistas)."""
    from migrar_primer_cliente import aviso_textos
    (title, body), subject, text, html = aviso_textos("Mario", "it")
    assert "primo cliente" in title and "primo cliente" in body and "Ciao Mario" in text
    assert "mese" not in (title + body + subject + text).lower()
    (title, body), subject, text, html = aviso_textos("Ana", "es")
    assert "primer cliente" in body and "Hola Ana" in text and "7 días" in text
    assert not any(x in text + html + body for x in ("19,99", "199,99", "€"))


def test_cobro_email_links_to_existing_billing_page():
    """El correo de «tu periodo gratis termina» enlaza a /abbonamento (la ruta /specialisti/abbonamento no existe)."""
    s, text, html = membership.cobro_email("Mario", "10/12/2026", None)
    assert s == "BE HAPPY: il tuo periodo gratuito termina il 10/12/2026"
    assert "Ciao Mario" in text and "be-happyapp.com/abbonamento." in text
    assert 'href="https://be-happyapp.com/abbonamento"' in html and "<b>10/12/2026</b>" in html
    assert "specialisti/abbonamento" not in text + html
    s, text, html = membership.cobro_email("Ana", "10/12/2026", "es")
    assert s.startswith("BE HAPPY: tu periodo gratis termina") and "Hola Ana" in text
    assert 'href="https://be-happyapp.com/es/abbonamento"' in html
    _, _, html = membership.cobro_email("<b>x</b>", "10/12/2026", "it")
    assert "<b>x</b>" not in html  # el nombre se escapa
