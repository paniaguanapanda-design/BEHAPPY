"""Suscripcion en la web: codigo por correo, Stripe Checkout y webhook que activa la membresia."""
import hashlib
import hmac
import json
import re
import time

import pytest

from test_preregistro import api, clean_db, make_profile, register, server  # noqa: F401
from behappy import mail, web  # noqa: E402

SECRET = "whsec_test"


@pytest.fixture
def stripe(monkeypatch):
    state = {"mail": [], "calls": [], "subs": {}}

    async def fake_mail(to, subject, text, html):
        state["mail"].append({"to": to, "text": text})
        return True

    async def fake_stripe(method, path, data=None):
        state["calls"].append((method, path, data))
        if path == "prices" and method == "GET":
            return {"data": []}
        if path == "products":
            return {"id": "prod_1"}
        if path == "prices":
            return {"id": f"price_{data['recurring']['interval']}"}
        if path == "checkout/sessions":
            return {"url": "https://checkout.stripe.com/c/pay/cs_test"}
        if path == "billing_portal/configurations":  # cuenta sin portal activado: se crea uno
            return {"data": []} if method == "GET" else {"id": "bpc_1"}
        if path == "billing_portal/sessions":
            assert data["configuration"] == "bpc_1"
            return {"url": "https://billing.stripe.com/p/session"}
        if path.startswith("subscriptions/"):
            return state["subs"][path.split("/", 1)[1]]
        raise AssertionError(path)

    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", SECRET)
    monkeypatch.delenv("WEB_PROXY_KEY", raising=False)
    monkeypatch.setattr(mail, "send_email", fake_mail)
    monkeypatch.setattr(web, "stripe_api", fake_stripe)
    return state


async def web_login(api, stripe, email):
    assert (await api.post("/api/web/login/start", json={"email": email, "lang": "it"})).status_code == 200
    code = re.search(r"\b(\d{6})\b", stripe["mail"][-1]["text"]).group(1)
    r = await api.post("/api/web/login/confirm", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def signed(event: dict) -> tuple:
    body = json.dumps(event).encode()
    ts = int(time.time())
    sig = hmac.new(SECRET.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return body, {"stripe-signature": f"t={ts},v1={sig}", "content-type": "application/json"}


def subscription(uid, status="active", interval="month", days=30):
    return {"id": "sub_1", "customer": "cus_1", "status": status, "metadata": {"user_id": uid},
            "items": {"data": [{"current_period_end": int(time.time()) + days * 86400,
                                "price": {"recurring": {"interval": interval}}}]}}


async def test_unknown_email_gets_same_answer_and_no_mail(api, stripe):
    r = await api.post("/api/web/login/start", json={"email": "nessuno@x.it"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert stripe["mail"] == []


async def test_wrong_code_then_limit(api, stripe):
    await register(api, "m@x.it")
    await api.post("/api/web/login/start", json={"email": "m@x.it"})
    for _ in range(5):
        r = await api.post("/api/web/login/confirm", json={"email": "m@x.it", "code": "000000"})
    r = await api.post("/api/web/login/confirm", json={"email": "m@x.it", "code": "000000"})
    assert r.status_code == 400 and r.json()["detail"] == "code_expired"


async def test_app_token_is_not_a_web_session(api, stripe):
    h = await register(api, "m@x.it")
    assert (await api.get("/api/web/membership", headers=h)).status_code == 401


async def test_full_flow_checkout_webhook_activates_and_cancel_ends(api, stripe):
    h = await register(api, "marco@x.it")
    await make_profile(api, h)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    w = await web_login(api, stripe, "Marco@x.it")
    st = (await api.get("/api/web/membership", headers=w)).json()
    assert st["is_specialist"] and st["membership"]["active"] is False

    r = await api.post("/api/web/checkout", headers=w, json={"plan": "monthly"})
    assert r.json()["url"].startswith("https://checkout.stripe.com/")
    method, path, data = stripe["calls"][-1]
    assert data["client_reference_id"] == uid and data["line_items"][0]["price"] == "price_month"

    stripe["subs"]["sub_1"] = subscription(uid)
    body, headers = signed({"id": "evt_1", "type": "checkout.session.completed",
                            "data": {"object": {"mode": "subscription", "subscription": "sub_1", "customer": "cus_1",
                                                "client_reference_id": uid}}})
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    m = (await api.get("/api/membership/me", headers=h)).json()
    assert m["active"] and m["source"] == "stripe" and m["plan"] == "monthly"
    # el especialista ya sale en el muro
    c = await register(api, "cliente@x.it")
    assert len((await api.get("/api/specialists", headers=c)).json()) == 1
    # ya suscrito: no puede pagar otra vez, pero si gestionar
    assert (await api.post("/api/web/checkout", headers=w, json={"plan": "yearly"})).status_code == 400
    assert (await api.post("/api/web/portal", headers=w)).json()["url"].startswith("https://billing.stripe.com/")

    # el mismo aviso dos veces no hace nada raro; la baja al final del periodo apaga el perfil
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    body, headers = signed({"id": "evt_2", "type": "customer.subscription.deleted",
                            "data": {"object": subscription(uid, status="canceled")}})
    await api.post("/api/stripe/webhook", content=body, headers=headers)
    assert (await api.get("/api/membership/me", headers=h)).json()["active"] is False


async def test_webhook_rejects_bad_signature(api, stripe):
    body = json.dumps({"id": "evt_x", "type": "invoice.paid", "data": {"object": {}}}).encode()
    r = await api.post("/api/stripe/webhook", content=body, headers={"stripe-signature": f"t={int(time.time())},v1=bad"})
    assert r.status_code == 400


async def test_client_without_profile_cannot_pay(api, stripe):
    await register(api, "cliente@x.it")
    w = await web_login(api, stripe, "cliente@x.it")
    r = await api.post("/api/web/checkout", headers=w, json={"plan": "monthly"})
    assert r.status_code == 400 and r.json()["detail"] == "not_specialist"


async def activate(api, stripe, email="paga@x.it"):
    """Especialista con la suscripcion de Stripe activa (usuario, token de la app)."""
    h = await register(api, email)
    await make_profile(api, h)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    stripe["subs"]["sub_1"] = subscription(uid)
    body, headers = signed({"id": "evt_act", "type": "checkout.session.completed",
                            "data": {"object": {"mode": "subscription", "subscription": "sub_1", "customer": "cus_1",
                                                "client_reference_id": uid}}})
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    return h, uid


async def test_webhook_that_fails_halfway_is_processed_on_stripe_retry(api, stripe, monkeypatch):
    """Si Stripe no responde al consultar la suscripcion, el aviso no queda como hecho: el reintento activa el pago."""
    h = await register(api, "reintento@x.it")
    await make_profile(api, h)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    stripe["subs"]["sub_1"] = subscription(uid)
    working = web.stripe_api

    async def down(method, path, data=None):
        raise web.HTTPException(502, "payments_error")
    monkeypatch.setattr(web, "stripe_api", down)
    body, headers = signed({"id": "evt_retry", "type": "checkout.session.completed",
                            "data": {"object": {"mode": "subscription", "subscription": "sub_1", "customer": "cus_1",
                                                "client_reference_id": uid}}})
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 502
    assert (await api.get("/api/membership/me", headers=h)).json()["active"] is False
    monkeypatch.setattr(web, "stripe_api", working)
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    assert (await api.get("/api/membership/me", headers=h)).json()["active"] is True
    # ya hecho: un tercer envio no vuelve a procesarse
    n = len(stripe["calls"])
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    assert len(stripe["calls"]) == n


async def test_webhook_being_processed_asks_stripe_to_retry(api, stripe):
    body, headers = signed({"id": "evt_busy", "type": "invoice.paid", "data": {"object": {}}})
    await web.db.stripe_events.insert_one({"id": "evt_busy", "type": "invoice.paid", "state": "processing",
                                           "at": web.iso(web.now())})
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 503


async def test_deleting_the_account_cancels_the_stripe_subscription(api, stripe):
    h, uid = await activate(api, stripe)
    r = await api.post("/api/auth/delete-account", headers=h, json={"password": "secret123"})
    assert r.status_code == 200, r.text
    assert ("DELETE", "subscriptions/sub_1", None) in stripe["calls"]
    assert await web.db.users.find_one({"user_id": uid}) is None


async def test_account_is_kept_when_the_subscription_cannot_be_cancelled(api, stripe, monkeypatch):
    h, uid = await activate(api, stripe, "sigue@x.it")

    async def down(method, path, data=None):
        raise web.HTTPException(502, "payments_error")
    monkeypatch.setattr(web, "stripe_api", down)
    r = await api.post("/api/auth/delete-account", headers=h, json={"password": "secret123"})
    assert r.status_code == 502 and r.json()["detail"] == "subscription_cancel_failed"
    assert await web.db.users.find_one({"user_id": uid}) is not None  # sigue existiendo: el cobro se puede gestionar


async def test_account_without_subscription_deletes_without_calling_stripe(api, stripe):
    h = await register(api, "libre@x.it")
    r = await api.post("/api/auth/delete-account", headers=h, json={"password": "secret123"})
    assert r.status_code == 200
    assert not [c for c in stripe["calls"] if c[0] == "DELETE"]


async def test_web_endpoints_are_closed_on_render_without_the_proxy_key(api, stripe, monkeypatch):
    monkeypatch.setenv("RENDER", "1")
    monkeypatch.delenv("WEB_PROXY_KEY", raising=False)
    r = await api.post("/api/web/login/start", json={"email": "a@x.it", "lang": "it"})
    assert r.status_code == 503 and stripe["mail"] == []
    monkeypatch.setenv("WEB_PROXY_KEY", "k" * 32)
    assert (await api.post("/api/web/login/start", json={"email": "a@x.it", "lang": "it"})).status_code == 403
    ok = await api.post("/api/web/login/start", json={"email": "a@x.it", "lang": "it"},
                        headers={"x-behappy-proxy-key": "k" * 32})
    assert ok.status_code == 200
