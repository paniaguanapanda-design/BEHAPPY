"""Valoracion de la app desde la propia app: estrellas, para que la usa la persona y si le ha ayudado."""
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .core import db, iso, new_id, now
from .security import current_user, rate_limit

router = APIRouter(prefix="/api")

USES = ("diagnosis", "find_specialist", "request", "chat", "store")


class AppFeedbackIn(BaseModel):
    stars: int = Field(ge=1, le=5)
    uses: List[str] = Field(default_factory=list, max_length=5)
    helped: Optional[str] = Field(default=None, pattern="^(yes|partly|no)$")
    comment: str = Field(default="", max_length=600)


def _public(d: dict) -> dict:
    return {k: d.get(k) for k in ("stars", "uses", "helped", "comment", "created_at", "updated_at")}


@router.get("/app-feedback/mine")
async def my_app_feedback(request: Request):
    user = await current_user(request)
    d = await db.app_feedback.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return {"feedback": _public(d) if d else None}


@router.post("/app-feedback")
async def save_app_feedback(body: AppFeedbackIn, request: Request):
    """Una valoracion por cuenta: se puede cambiar. Solo guarda lo que la persona ha elegido."""
    user = await current_user(request)
    rate_limit(f"appfeedback:{user['user_id']}", 10, 3600)
    uses = sorted(set(body.uses))
    if any(u not in USES for u in uses):
        raise HTTPException(422, "Uso no valido")
    data = {"stars": body.stars, "uses": uses, "helped": body.helped,
            "comment": " ".join(body.comment.split())[:600],
            "role": "specialist" if user.get("specialist_id") else "client", "updated_at": iso(now())}
    await db.app_feedback.update_one(
        {"user_id": user["user_id"]},
        {"$set": data, "$setOnInsert": {"feedback_id": new_id("afb"), "user_id": user["user_id"], "created_at": iso(now())}},
        upsert=True)
    return _public(await db.app_feedback.find_one({"user_id": user["user_id"]}, {"_id": 0}))
