"""Contador anonimo del camino sin cuenta: portada, camara, foto enviada, respuesta, pasos, entrar y cuenta creada.
Solo se guarda cuantas veces pasa cada cosa cada dia. Ni quien, ni su dispositivo, ni su IP, ni lo que escribe: por eso
no depende del aviso de cookies y cuenta a todas las visitas. La app avisa una vez por apertura (ver src/camino.ts)."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from .core import db, now
from .security import client_ip, rate_limit

router = APIRouter(prefix="/api")

STEPS = ("front", "ask", "sent", "answer", "steps", "login", "code", "account", "week_open", "week_answer")
WINDOW = 7


class StepIn(BaseModel):
    step: Literal["front", "ask", "sent", "answer", "steps", "login", "code", "account", "week_open", "week_answer"]


@router.post("/camino")
async def count_step(body: StepIn, request: Request):
    # Amplio: con datos moviles mucha gente sale por la misma IP. Solo frena a quien quiera inflar los numeros.
    rate_limit(f"camino:{client_ip(request)}", 600, 600)
    day = now().strftime("%Y-%m-%d")
    await db.path_days.update_one({"_id": f"{day}:{body.step}"}, {"$inc": {"n": 1}, "$setOnInsert": {"day": day, "step": body.step}},
                                  upsert=True)
    return {"ok": True}


async def summary(t) -> dict:
    """Ultimos 7 dias (con hoy) y los 7 anteriores. `since`: primer dia con datos, para no comparar con semanas a medias."""
    def day(back: int) -> str:
        return (t - timedelta(days=back)).strftime("%Y-%m-%d")
    start, before = day(WINDOW - 1), day(2 * WINDOW - 1)
    out = {"now": dict.fromkeys(STEPS, 0), "prev": dict.fromkeys(STEPS, 0)}
    async for r in db.path_days.find({"day": {"$gte": before}}, {"_id": 0}):
        if r["step"] in STEPS:
            out["now" if r["day"] >= start else "prev"][r["step"]] += r["n"]
    first = await db.path_days.find_one({}, {"_id": 0, "day": 1}, sort=[("day", 1)])
    since = first["day"] if first else None
    return {**out, "since": since, "comparable": bool(since and since <= before)}
