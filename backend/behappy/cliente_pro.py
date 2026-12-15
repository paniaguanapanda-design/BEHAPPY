"""BeHappy Pro para clientes: 5,99 EUR al mes (solo mensual), 20 escaneos al mes, informe PDF y coste estimado por material.

El cobro va por Stripe Checkout, igual que la membresia de los especialistas (web.py), con el mismo webhook. La suscripcion
lleva metadata kind=client_pro para distinguirla. En el usuario se guarda:
  plan: "pro" | "free", pro_until (fin del periodo pagado + 1 dia de margen), pro_status, pro_subscription_id,
  pro_cancel_at_end (True si la cancelo y sigue hasta pro_until).
Solo se cobra desde la web (app.be-happyapp.com): en la app nativa la pantalla manda a la web.
"""
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .core import db, iso, logger, now
from .security import current_user, rate_limit

router = APIRouter(prefix="/api")

PRO_PRICE_EUR = float(os.environ.get("PRO_CLIENTE_PRECIO", "5.99"))
PRO_LOOKUP = "behappy_client_pro_monthly"
APP_URL = os.environ.get("APP_URL", "https://app.be-happyapp.com").rstrip("/")
KIND = "client_pro"
ACTIVE = ("active", "trialing", "past_due")


def is_pro(user: Optional[dict]) -> bool:
    """Pro activo: hay un periodo pagado que aun no ha terminado. Los especialistas no tienen Pro de cliente."""
    if not user or user.get("anon") or user.get("role") == "specialist":
        return False
    return bool(user.get("pro_until") and user["pro_until"] > iso(now()))


def pro_fields(user: dict) -> dict:
    """Lo que la app necesita saber del plan (va en /auth/me)."""
    pro = is_pro(user)
    return {"plan": "pro" if pro else "free",
            "pro_renews_at": user.get("pro_until") if pro and not user.get("pro_cancel_at_end") else None,
            "pro_ends_at": user.get("pro_until") if pro and user.get("pro_cancel_at_end") else None}


async def pro_price() -> str:
    """Id del precio de Stripe de Pro; si no existe se crea (producto 'BeHappy Pro' + 5,99 EUR al mes)."""
    from . import web
    cached = await db.meta.find_one({"_id": "stripe_price_client_pro"}) or {}
    if cached.get("key") == web.stripe_key_id() and cached.get("price"):
        return cached["price"]
    found = (await web.stripe_api("GET", "prices", {"lookup_keys": [PRO_LOOKUP], "active": True})).get("data") or []
    if found:
        pid = found[0]["id"]
    else:
        product = (await web.stripe_api("POST", "products", {"name": "BeHappy Pro"}))["id"]
        pid = (await web.stripe_api("POST", "prices", {
            "product": product, "currency": "eur", "unit_amount": int(round(PRO_PRICE_EUR * 100)),
            "recurring": {"interval": "month"}, "lookup_key": PRO_LOOKUP, "nickname": "Pro mensile"}))["id"]
    await db.meta.replace_one({"_id": "stripe_price_client_pro"},
                              {"_id": "stripe_price_client_pro", "key": web.stripe_key_id(), "price": pid}, upsert=True)
    return pid


def is_client_pro_sub(sub: dict) -> bool:
    if (sub.get("metadata") or {}).get("kind") == KIND:
        return True
    items = (sub.get("items") or {}).get("data") or []
    return any(((it.get("price") or {}).get("lookup_key") == PRO_LOOKUP) for it in items)


async def sync_client_pro(sub: dict, user_id: Optional[str] = None) -> None:
    """Refleja en el usuario el estado de su suscripcion Pro de Stripe."""
    from . import web
    uid = user_id or (sub.get("metadata") or {}).get("user_id")
    if not uid and sub.get("customer"):
        u = await db.users.find_one({"stripe_customer_id": sub["customer"]}, {"_id": 0, "user_id": 1})
        uid = (u or {}).get("user_id")
    if not uid:
        logger.warning("suscripcion Pro %s sin usuario", sub.get("id"))
        return
    status = sub.get("status")
    end = web._period_end(sub)
    upd = {"pro_status": status, "pro_subscription_id": sub.get("id"),
           "pro_cancel_at_end": bool(sub.get("cancel_at_period_end") or sub.get("cancel_at")), "pro_updated_at": iso(now())}
    if sub.get("customer"):
        upd["stripe_customer_id"] = sub["customer"]
    if status in ACTIVE and end:
        # 1 dia de margen: el cobro de la renovacion puede tardar unas horas
        upd["pro_until"] = iso(datetime.fromtimestamp(end, timezone.utc) + timedelta(days=1))
        upd["plan"] = "pro"
        if not (await db.users.find_one({"user_id": uid}, {"_id": 0, "pro_since": 1}) or {}).get("pro_since"):
            upd["pro_since"] = iso(now())
    elif status in ("canceled", "unpaid", "incomplete_expired"):
        upd["pro_until"] = iso(now())
        upd["plan"] = "free"
    await db.users.update_one({"user_id": uid}, {"$set": upd})


class CheckoutIn(BaseModel):
    lang: str = Field(default="it", max_length=5)


def _client_only(user: dict) -> None:
    if user.get("role") == "specialist":
        raise HTTPException(400, "not_client")


@router.post("/pro/checkout")
async def pro_checkout(body: CheckoutIn, request: Request):
    """Abre el pago de Stripe para hacerse Pro. Devuelve la url de Stripe Checkout."""
    from . import web
    user = await current_user(request)
    _client_only(user)
    rate_limit(f"pro-checkout:{user['user_id']}", 10, 3600)
    if is_pro(user) and user.get("pro_status") in ACTIVE:
        raise HTTPException(400, "already_pro")
    await web.ensure_stripe_webhook()
    lang = body.lang if body.lang in ("it", "es", "en", "fr", "pt") else "it"
    data = {"mode": "subscription", "line_items": [{"price": await pro_price(), "quantity": 1}],
            "client_reference_id": user["user_id"],
            "subscription_data": {"metadata": {"user_id": user["user_id"], "kind": KIND}},
            "metadata": {"kind": KIND},
            "success_url": f"{APP_URL}/profile?pro=ok&session_id={{CHECKOUT_SESSION_ID}}",
            "cancel_url": f"{APP_URL}/piano-pro", "locale": lang, "allow_promotion_codes": True}
    if user.get("stripe_customer_id"):
        data["customer"] = user["stripe_customer_id"]
    else:
        data["customer_email"] = user["email"]
    session = await web.stripe_api("POST", "checkout/sessions", data)
    return {"url": session["url"]}


class ConfirmIn(BaseModel):
    session_id: str = Field(max_length=200)


@router.post("/pro/confirm")
async def pro_confirm(body: ConfirmIn, request: Request):
    """Al volver de Stripe la app llama aqui: activa Pro sin esperar al webhook (que puede tardar unos segundos)."""
    from . import web
    user = await current_user(request)
    rate_limit(f"pro-confirm:{user['user_id']}", 20, 3600)
    if not body.session_id.startswith("cs_"):
        raise HTTPException(400, "bad_session")
    s = await web.stripe_api("GET", f"checkout/sessions/{body.session_id}")
    if s.get("client_reference_id") != user["user_id"]:
        raise HTTPException(403, "Forbidden")
    if s.get("subscription"):
        sub = await web.stripe_api("GET", f"subscriptions/{s['subscription']}")
        if is_client_pro_sub(sub):
            await sync_client_pro(sub, user["user_id"])
    fresh = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    return pro_fields(fresh)


@router.post("/pro/portal")
async def pro_portal(request: Request):
    """Gestionar o cancelar la suscripcion (portal de Stripe)."""
    from . import web
    user = await current_user(request)
    if not user.get("stripe_customer_id") or not user.get("pro_subscription_id"):
        raise HTTPException(400, "no_customer")
    s = await web.stripe_api("POST", "billing_portal/sessions", {"customer": user["stripe_customer_id"],
                                                                 "configuration": await web.portal_config(),
                                                                 "return_url": f"{APP_URL}/profile"})
    return {"url": s["url"]}


async def cancel_client_pro(user: dict) -> bool:
    """Al borrar la cuenta: cancela ya el Pro para no seguir cobrando. 502 si Stripe no responde."""
    from . import web
    sub_id = user.get("pro_subscription_id")
    if not sub_id or user.get("pro_status") not in ACTIVE:
        return False
    try:
        await web.stripe_api("DELETE", f"subscriptions/{sub_id}")
    except HTTPException:
        try:
            if (await web.stripe_api("GET", f"subscriptions/{sub_id}")).get("status") == "canceled":
                return False
        except HTTPException:
            pass
        raise HTTPException(502, "subscription_cancel_failed")
    return True
