"""Lista de espera: personas que buscan un especialista en su provincia y todavia no hay ninguno.
Solo se guarda la provincia y el oficio (opcional). Al publicar la lista se ve el numero por provincia, nunca los nombres."""
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .core import CATEGORIES, db, iso, now
from .security import current_user, rate_limit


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
