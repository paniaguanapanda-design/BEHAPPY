"""Lista de espera: personas que buscan un especialista en su provincia y todavia no hay ninguno.
Solo se guarda la provincia y el oficio (opcional). Al publicar la lista se ve el numero por provincia, nunca los nombres."""
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .core import CATEGORIES, db, iso, logger, now
from .mail import send_email
from .security import current_user, rate_limit
from .specialists import membership_active


router = APIRouter(prefix="/api")


class WaitlistIn(BaseModel):
    category: Optional[str] = None  # oficio que busca (opcional)


async def _status(user: dict) -> dict:
    province = (user.get("zone") or {}).get("province") or None
    code = (province or {}).get("code")
    if not code:
        return {"province": None, "count": 0, "joined": False}
    joined = await db.waitlist.find_one({"user_id": user["user_id"], "province_code": code}, {"_id": 1}) is not None
    count = await db.waitlist.count_documents({"province_code": code})
    return {"province": {"code": code, "name": province.get("name")}, "count": count, "joined": joined}


@router.get("/waitlist")
async def get_waitlist(request: Request):
    user = await current_user(request)
    return await _status(user)


@router.post("/waitlist")
async def join_waitlist(body: WaitlistIn, request: Request):
    user = await current_user(request)
    rate_limit(f"waitlist:{user['user_id']}", 10, 60)
    if body.category and body.category not in CATEGORIES:
        raise HTTPException(400, "Oficio no válido")
    province = (user.get("zone") or {}).get("province") or {}
    code = province.get("code")
    if not code:
        raise HTTPException(400, "Primero elige tu provincia")
    await db.waitlist.update_one(
        {"user_id": user["user_id"], "province_code": code},
        {"$set": {"category": body.category, "province_name": province.get("name")},
         "$setOnInsert": {"created_at": iso(now())}},
        upsert=True,
    )
    return await _status(user)


MESSAGES = {
    "es": ("Ya hay un especialista en tu provincia",
           "Hola 👋 Ya hay un especialista en {p} en BE HAPPY. Entra a la app para pedir ayuda: https://app.be-happyapp.com/"),
    "it": ("C'è già uno specialista nella tua provincia",
           "Ciao 👋 Su BE HAPPY c'è già uno specialista in provincia di {p}. Entra nell'app per chiedere aiuto: https://app.be-happyapp.com/"),
}


async def notify_ready() -> int:
    """Avisa por correo a quien espera en una provincia que ya tiene un especialista con membresia activa.
    Una sola vez por persona y provincia. Lo llama el proceso de fondo cada hora."""
    sent = 0
    for code in await db.waitlist.distinct("province_code", {"notified_at": {"$exists": False}}):
        specs = await db.specialists.find({"zone.province.code": code},
                                          {"_id": 0, "membership_expires_at": 1}).to_list(1000)
        if not any(membership_active(s) for s in specs):
            continue
        name = None
        async for w in db.waitlist.find({"province_code": code, "notified_at": {"$exists": False}}):
            name = name or w.get("province_name") or code
            user = await db.users.find_one({"user_id": w["user_id"]}, {"_id": 0, "email": 1, "language": 1})
            if not user or not user.get("email"):
                continue
            lang = "it" if user.get("language") == "it" else "es"
            subject, text = MESSAGES[lang]
            text = text.replace("{p}", name)
            html = f"<div style='font-family:sans-serif;font-size:16px;line-height:1.5'><p>{text}</p></div>"
            if await send_email(user["email"], subject, text, html):
                await db.waitlist.update_one({"_id": w["_id"]}, {"$set": {"notified_at": iso(now())}})
                sent += 1
    if sent:
        logger.info("lista de espera: %s avisos enviados", sent)
    return sent
