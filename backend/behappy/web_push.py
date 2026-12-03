"""Notificaciones en el navegador (web push) para la app web. Funciona en Android (Chrome) y en iPhone
si la app esta agregada a la pantalla de inicio. Las claves las crea el propio servidor."""
import asyncio
import base64
import json
import os
from typing import Optional, Tuple

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from .core import db, logger
from .security import current_user

router = APIRouter(prefix="/api")

VAPID_SUBJECT = "https://be-happyapp.com"
_keys: Optional[Tuple[str, str]] = None  # (clave publica base64url, clave privada PEM)


def _new_keys() -> Tuple[str, str]:
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    from py_vapid import Vapid
    v = Vapid()
    v.generate_keys()
    pub = v.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(pub).decode().rstrip("="), v.private_pem().decode()


async def _get_keys() -> Tuple[str, str]:
    """La pareja de claves del servidor. Si no existe, el servidor la crea una vez y la guarda en la base de datos:
    nadie tiene que copiar ninguna clave secreta. VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY la reemplazan si estan las dos."""
    global _keys
    env_pub = os.environ.get("VAPID_PUBLIC_KEY", "").strip()
    env_priv = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if env_pub and env_priv:
        return env_pub, env_priv if env_priv.startswith("-----") else base64.b64decode(env_priv).decode()
    if _keys:
        return _keys
    doc = await db.app_config.find_one({"_id": "vapid"})
    if not doc:
        pub, priv = _new_keys()
        try:
            await db.app_config.insert_one({"_id": "vapid", "public": pub, "private": priv})
        except DuplicateKeyError:
            pass  # otro proceso la creo a la vez: se usa la suya
        doc = await db.app_config.find_one({"_id": "vapid"})
    _keys = (doc["public"], doc["private"])
    return _keys


# Los navegadores solo mandan los avisos por el servicio de su fabricante. El servidor hace una peticion a la direccion
# que guarda cada suscripcion, asi que solo se aceptan estos servicios (si no, cualquiera podria hacer que el servidor
# llame a la direccion https que quiera).
PUSH_HOSTS = ("fcm.googleapis.com",  # Chrome, Edge, Brave, Opera y Samsung en Android y escritorio
              "push.services.mozilla.com",  # Firefox
              "push.apple.com",  # Safari e iPhone (pantalla de inicio)
              "notify.windows.com")  # Edge antiguo / Windows


def allowed_endpoint(url: str) -> bool:
    from urllib.parse import urlsplit
    try:
        u = urlsplit(url)
        host = (u.hostname or "").lower()
        port = u.port
    except ValueError:
        return False
    if u.scheme != "https" or u.username or u.password or port not in (None, 443):
        return False
    return any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


class SubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=600)
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=4, max_length=100)


@router.get("/push/web/key")
async def web_key():
    pub, _ = await _get_keys()
    return {"key": pub, "enabled": True}


@router.post("/push/web")
async def save_web_subscription(body: SubIn, request: Request):
    """Guarda el navegador o celular de la persona. Un mismo navegador solo queda con una cuenta."""
    user = await current_user(request)
    if not allowed_endpoint(body.endpoint):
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
    u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "web_push_subs": 1})
    subs = (u or {}).get("web_push_subs") or []
    if not subs:
        return
    _, private = await _get_keys()
    payload = json.dumps({"title": title, "body": body, "data": data})
    for sub in subs:
        if not allowed_endpoint(sub.get("endpoint", "")):
            # Suscripcion guardada antes de este filtro: no se le envia nada y se borra.
            await db.users.update_one({"user_id": user_id}, {"$pull": {"web_push_subs": {"endpoint": sub.get("endpoint")}}})
            continue
        try:
            code = await asyncio.to_thread(_send_one, {"endpoint": sub["endpoint"], "keys": sub["keys"]}, payload, private)
        except Exception as e:
            logger.warning("web push a %s no enviado: %s", user_id, e)
            continue
        if code in (404, 410):  # el navegador ya no existe o quito el permiso
            await db.users.update_one({"user_id": user_id}, {"$pull": {"web_push_subs": {"endpoint": sub["endpoint"]}}})
