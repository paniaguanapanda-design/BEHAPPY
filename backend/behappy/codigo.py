"""Entrar con un codigo de 6 numeros por correo, sin contrasena. Si el correo no tiene cuenta, se crea al confirmar el
codigo (nunca al pedirlo). La respuesta al pedirlo es la misma exista o no la cuenta."""
import hashlib
import hmac
import re
import secrets
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from . import mail, membership
from .core import JWT_SECRET, db, iso, logger, new_id, normalize_lang, now
from .mail import _esc
from .security import client_ip, make_jwt, origin_fields, public_user, rate_limit, referral_fields

router = APIRouter(prefix="/api")

MINUTES = 15
ATTEMPTS = 5
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
EMAIL = {
    "it": ("{code} è il tuo codice BeHappy", "Il tuo codice per entrare in BeHappy:", "Scade tra {m} minuti. Se non l'hai chiesto tu, ignora questa email."),
    "es": ("{code} es tu código de BeHappy", "Tu código para entrar en BeHappy:", "Caduca en {m} minutos. Si no lo has pedido tú, ignora este correo."),
    "fr": ("{code} est votre code BeHappy", "Votre code pour entrer dans BeHappy :", "Il expire dans {m} minutes. Si ce n'était pas vous, ignorez cet e-mail."),
    "pt": ("{code} é o seu código BeHappy", "O seu código para entrar na BeHappy:", "Expira dentro de {m} minutos. Se não foi você que o pediu, ignore este email."),
    "en": ("{code} is your BeHappy code", "Your code to sign in to BeHappy:", "It expires in {m} minutes. If you didn't ask for it, ignore this email."),
}


class StartIn(BaseModel):
    email: str = Field(max_length=254)
    language: str = Field(default="it", max_length=5)


class ConfirmIn(BaseModel):
    email: str = Field(max_length=254)
    code: str = Field(max_length=12)
    ref: Optional[str] = Field(None, max_length=60)
    origen: Optional[dict] = None


def _hash(email: str, code: str) -> str:
    return hmac.new(JWT_SECRET.encode(), f"app-login:{email}:{code}".encode(), hashlib.sha256).hexdigest()


def _name(email: str) -> str:
    """Nombre provisional: «ana.perez83@…» -> «Ana». La persona no lo ha escrito, asi que se queda corto a proposito."""
    word = re.split(r"[^a-zA-ZÀ-ÿ]", email.split("@")[0])[0]
    return word.capitalize() or email.split("@")[0]


@router.post("/auth/code/start")
async def code_start(body: StartIn, request: Request):
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(400, "invalid_email")
    # Por red es amplio: con datos moviles mucha gente comparte la misma IP. Por correo es corto: no se puede llenar un buzon ajeno.
    rate_limit(f"code-ip:{client_ip(request)}", 60, 3600)
    rate_limit(f"code-mail:{email}", 5, 3600)
    code = f"{secrets.randbelow(10 ** 6):06d}"
    await db.app_login_codes.update_one({"email": email}, {"$set": {
        "email": email, "hash": _hash(email, code), "attempts": 0, "expires_at": now() + timedelta(minutes=MINUTES)}}, upsert=True)
    subject, intro, foot = (s.format(code=code, m=MINUTES) for s in EMAIL[normalize_lang(body.language)])
    html = (f"<div style=\"font-family:Arial,sans-serif;max-width:480px;color:#0E2A27\"><p style=\"font-size:16px\">{_esc(intro)}</p>"
            f"<p style=\"font-size:34px;font-weight:bold;letter-spacing:6px;margin:20px 0\">{code}</p>"
            f"<p style=\"color:#5b6b69;font-size:14px\">{_esc(foot)}</p></div>")
    if not await mail.send_email(email, subject, f"{intro} {code}\n\n{foot}", html):
        raise HTTPException(503, "email_not_sent")
    return {"ok": True}


@router.post("/auth/code/confirm")
async def code_confirm(body: ConfirmIn, request: Request):
    rate_limit(f"code-try:{client_ip(request)}", 60, 600)
    email = body.email.strip().lower()
    code = re.sub(r"\D", "", body.code)
    # El intento se cuenta antes de mirar el codigo y de una vez: muchas peticiones juntas no dan mas de ATTEMPTS intentos.
    rec = await db.app_login_codes.find_one_and_update(
        {"email": email, "expires_at": {"$gt": now()}, "attempts": {"$lt": ATTEMPTS}}, {"$inc": {"attempts": 1}})
    if not rec:
        raise HTTPException(400, "code_expired")
    if not hmac.compare_digest(rec["hash"], _hash(email, code)):
        raise HTTPException(400, "code_wrong")
    if (await db.app_login_codes.delete_one({"email": email, "hash": rec["hash"]})).deleted_count == 0:
        raise HTTPException(400, "code_expired")  # el mismo codigo no vale dos veces
    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user:
        user = {"user_id": new_id("user"), "email": email, "name": _name(email), "picture": None, "role": "client",
                "specialist_id": None, "email_verified": True, "created_at": iso(now()),
                **referral_fields(body.ref), **origin_fields(body.origen)}
        try:
            await db.users.insert_one(user)
            user.pop("_id", None)
        except DuplicateKeyError:
            user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user.get("email_verified"):
        await _owner_arrived(user)
    try:
        if not user.get("specialist_id"):
            await membership.create_profile_from_prereg(user)  # el codigo demuestra que el correo es suyo
    except Exception as e:
        logger.warning("perfil desde pre-registro no creado para %s: %s", user["user_id"], e)
    await membership.apply_prereg(user)
    await membership.start_web_promo(user, request)
    return {"session_token": await make_jwt(user["user_id"]), "user": public_user(user)}


async def _owner_arrived(user: dict) -> None:
    """Primera vez que alguien demuestra que el correo es suyo. Antes se podia abrir una cuenta con contrasena usando el
    correo de otro: si la habia, esa contrasena y las sesiones abiertas dejan de valer. La cuenta y sus datos siguen."""
    if user.get("password_hash"):
        await db.auth_sessions.delete_many({"user_id": user["user_id"]})
        await db.user_sessions.delete_many({"user_id": user["user_id"]})
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"email_verified": True}, "$unset": {"password_hash": ""}})
    user.pop("password_hash", None)
