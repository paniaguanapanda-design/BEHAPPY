"""Notificaciones en el navegador (web push) para la app web. Funciona en Android (Chrome) y en iPhone
si la app esta agregada a la pantalla de inicio. Sin VAPID_PRIVATE_KEY en el servidor no envia nada."""
import asyncio
import base64
import json
import os
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .core import db, logger
from .security import current_user

router = APIRouter(prefix="/api")

# Clave publica: no es secreta, la app la necesita para suscribirse. Debe ser la pareja de VAPID_PRIVATE_KEY.
VAPID_PUBLIC_KEY = os.environ.get("VAPID_PUBLIC_KEY", "BK3BpMLV-uCSQiMkcfbDopBFpV07FaRgEW4YT23knH-tkG1aGBZGsjRK0HLxLJBK5-EP1OX4BaLEQyat8qS3Tpw")
VAPID_SUBJECT = "https://be-happyapp.com"


def _private_key() -> Optional[str]:
    """Clave privada en PEM. En Render se guarda en base64 para que quepa en una sola linea."""
    raw = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if not raw:
        return None
    if raw.startswith("-----"):
        return raw
    try:
        return base64.b64decode(raw).decode()
    except Exception:
        logger.warning("VAPID_PRIVATE_KEY no es valida")
        return None


class SubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=600)
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=4, max_length=100)


@router.get("/push/web/key")
async def web_key():
    return {"key": VAPID_PUBLIC_KEY, "enabled": _private_key() is not None}


@router.post("/push/web")
async def save_web_subscription(body: SubIn, request: Request):
    """Guarda el navegador o celular de la persona. Un mismo navegador solo queda con una cuenta."""
    user = await current_user(request)
    if not body.endpoint.startswith("https://"):
        raise HTTPException(400, "Suscripcion no valida")
    sub = {"endpoint": body.endpoint, "keys": {"p256dh": body.p256dh, "auth": body.auth}}
    await db.users.update_many({"web_push_subs.endpoint": body.endpoint},
                               {"$pull": {"web_push_subs": {"endpoint": body.endpoint}}})
    await db.users.update_one({"user_id": user["user_id"]}, {"$push": {"web_push_subs": sub}})
    return {"ok": True}


def _send_one(sub: dict, payload: str, private_pem: str) -> Optional[int]:
    """Envia una notificacion. Devuelve el codigo de error si el servicio la rechaza."""
    from pywebpush import WebPushException, webpush
    try:
        webpush(subscription_info=sub, data=payload, vapid_private_key=private_pem,
                vapid_claims={"sub": VAPID_SUBJECT}, ttl=86400)
        return None
    except WebPushException as e:
        return getattr(getattr(e, "response", None), "status_code", None) or 500


async def send_web(user_id: str, title: str, body: str, data: dict) -> None:
    private = _private_key()
    if not private:
        return
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "web_push_subs": 1})
    subs = (u or {}).get("web_push_subs") or []
    if not subs:
        return
    payload = json.dumps({"title": title, "body": body, "data": data})
    for sub in subs:
        try:
            code = await asyncio.to_thread(_send_one, {"endpoint": sub["endpoint"], "keys": sub["keys"]}, payload, private)
        except Exception as e:
            logger.warning("web push a %s no enviado: %s", user_id, e)
            continue
        if code in (404, 410):  # el navegador ya no existe o quito el permiso
            await db.users.update_one({"user_id": user_id}, {"$pull": {"web_push_subs": {"endpoint": sub["endpoint"]}}})
