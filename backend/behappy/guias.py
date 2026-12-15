"""Guias paso a paso con imagenes (BeHappy Pro, fase 2).

Decidido por Daniel (15/12/2026): la IA dibuja cada paso SOLO cuando la persona Pro abre la guia, las imagenes se guardan
y no se vuelven a pagar, y hay un tope de GUIA_TOPE_MES guias al mes por persona. Una imagen cuesta unos 0,02 $
(grok-imagine-image de xAI), asi que una guia de 4-8 pasos sale por 0,08-0,16 $ y el tope deja el coste muy por debajo
de lo que paga la suscripcion.

Coleccion guides: {diagnosis_id, user_id, status: processing|done|failed, steps: [{image_path|None, failed}], month,
created_at}. Si algun paso falla, volver a pedir la guia reintenta solo esos pasos y no gasta otra guia del mes.
"""
import asyncio
import base64
import os
from datetime import timedelta
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request

from . import ai, storage
from .cliente_pro import is_pro
from .core import db, iso, logger, now, spawn
from .security import current_user, rate_limit

router = APIRouter(prefix="/api")

GUIA_TOPE_MES = int(os.environ.get("GUIA_TOPE_MES", "5"))
IMG_MODEL = os.environ.get("XAI_IMAGE_MODEL", "grok-imagine-image")
IMG_TIMEOUT = float(os.environ.get("XAI_IMAGE_TIMEOUT", "60"))
STALE_MIN = 10  # una guia «preparandose» mas vieja que esto se dio por perdida (p. ej. reinicio del servidor)
PARALLEL = 3  # pasos que se dibujan a la vez
MAX_STEPS = 8

STYLE = ("Clean, friendly flat vector illustration for a home-repair app, like an instruction manual. Soft pastel "
         "background, simple shapes, clear focus on the hands and the part being worked on, realistic proportions. "
         "Absolutely no text, letters, numbers, labels or logos in the image. No people's faces.")


def _month() -> str:
    return now().strftime("%Y-%m")


def step_prompt(d: dict, i: int) -> str:
    steps = d.get("steps") or []
    s = steps[i] if i < len(steps) else {}
    return (f"{STYLE}\nRepair: {d.get('object') or d.get('title') or ''} - {d.get('title') or ''}.\n"
            f"Step {i + 1} of {len(steps)}: {s.get('title') or ''}. {s.get('detail') or ''}\n"
            "Show exactly this action at the moment it is being done.")


async def generate_image(prompt: str) -> bytes:
    """Una imagen con xAI. Lanza excepcion si no hay clave, se llega al tope del dia o la respuesta no sirve."""
    key = os.environ.get("XAI_API_KEY")
    if not key:
        raise RuntimeError("Falta XAI_API_KEY")
    await ai.spend_daily("xai_img")
    async with httpx.AsyncClient(base_url=ai.XAI_BASE_URL, timeout=IMG_TIMEOUT) as hc:
        r = await hc.post("/images/generations", headers={"Authorization": f"Bearer {key}"},
                          json={"model": IMG_MODEL, "prompt": prompt, "n": 1, "response_format": "b64_json"})
        if r.status_code >= 300:
            raise RuntimeError(f"xAI images {r.status_code}: {r.text[:200]}")
        item = (r.json().get("data") or [{}])[0]
        if item.get("b64_json"):
            return base64.b64decode(item["b64_json"])
        if item.get("url"):
            img = await hc.get(item["url"])
            img.raise_for_status()
            return img.content
    raise RuntimeError("xAI images: respuesta sin imagen")


def _ctype(data: bytes) -> tuple:
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png", "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    return "image/jpeg", "jpg"


async def _draw_step(d: dict, user_id: str, i: int, sem: asyncio.Semaphore) -> None:
    async with sem:
        try:
            data = await generate_image(step_prompt(d, i))
            ct, ext = _ctype(data)
            path = await storage.store_bytes(user_id, data, ct, ext)
            await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]},
                                       {"$set": {f"steps.{i}": {"image_path": path, "failed": False}}})
        except Exception as e:
            logger.warning("imagen del paso %s de %s no generada: %s", i + 1, d["diagnosis_id"], e)
            await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]},
                                       {"$set": {f"steps.{i}": {"image_path": None, "failed": True}}})


async def run_guide(d: dict, user_id: str, todo: list, quota_key: Optional[str]) -> None:
    sem = asyncio.Semaphore(PARALLEL)
    await asyncio.gather(*[_draw_step(d, user_id, i, sem) for i in todo])
    g = await db.guides.find_one({"diagnosis_id": d["diagnosis_id"]}, {"_id": 0}) or {}
    ok = sum(1 for s in g.get("steps") or [] if s.get("image_path"))
    await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]},
                               {"$set": {"status": "done" if ok else "failed", "finished_at": iso(now()),
                                         "counted": bool(ok) or (quota_key is None and bool(g.get("counted")))}})
    if not ok and quota_key:  # ninguna imagen: no cuenta como guia del mes
        await db.quota_guias.update_one({"_id": quota_key, "used": {"$gt": 0}}, {"$inc": {"used": -1}})


def _key(user_id: str) -> str:
    return f"{user_id}:{_month()}"


async def used_this_month(user_id: str) -> int:
    doc = await db.quota_guias.find_one({"_id": _key(user_id)}, {"_id": 0, "used": 1}) or {}
    return max(0, int(doc.get("used") or 0))


async def reserve_guide(user_id: str) -> str:
    """Reserva una guia del mes de forma atomica (dos peticiones a la vez no pasan el tope). 429 si no quedan."""
    from pymongo.errors import DuplicateKeyError
    key = _key(user_id)
    take = {"_id": key, "used": {"$lt": GUIA_TOPE_MES}}
    if (await db.quota_guias.update_one(take, {"$inc": {"used": 1}})).modified_count == 1:
        return key
    try:
        if GUIA_TOPE_MES > 0:
            await db.quota_guias.insert_one({"_id": key, "used": 1})
            return key
    except DuplicateKeyError:
        if (await db.quota_guias.update_one(take, {"$inc": {"used": 1}})).modified_count == 1:
            return key
    raise HTTPException(429, "guide_limit")


def _public(g: Optional[dict], used: int) -> dict:
    out = {"used": used, "limit": GUIA_TOPE_MES, "remaining": max(0, GUIA_TOPE_MES - used)}
    if g:
        out["guide"] = {"status": g.get("status"), "steps": [{"image_path": s.get("image_path"), "failed": bool(s.get("failed"))}
                                                             for s in g.get("steps") or []]}
    else:
        out["guide"] = None
    return out


async def _own_diagnosis(diagnosis_id: str, user: dict) -> dict:
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Not found")
    if d["user_id"] != user["user_id"]:
        raise HTTPException(403, "Forbidden")
    return d


@router.get("/diagnoses/{diagnosis_id}/guide")
async def get_guide(diagnosis_id: str, request: Request):
    user = await current_user(request)
    await _own_diagnosis(diagnosis_id, user)
    g = await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if g and g.get("status") == "processing" and (g.get("started_at") or "") < iso(now() - timedelta(minutes=STALE_MIN)):
        g["status"] = "failed"  # se perdio a medias: la app ofrece reintentar
    return _public(g, await used_this_month(user["user_id"]))


@router.post("/diagnoses/{diagnosis_id}/guide")
async def start_guide(diagnosis_id: str, request: Request):
    """Prepara la guia con imagenes. Si ya existe la devuelve (y reintenta los pasos que fallaron) sin gastar otra."""
    user = await current_user(request)
    rate_limit(f"guide:{user['user_id']}", 20, 3600)
    if not is_pro(user):
        raise HTTPException(403, "pro_required")
    d = await _own_diagnosis(diagnosis_id, user)
    steps = (d.get("steps") or [])[:MAX_STEPS]
    if d.get("status") in ("processing", "failed") or d.get("difficulty") == "expert" or not steps:
        raise HTTPException(400, "no_steps")
    d["steps"] = steps
    g = await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    stale = iso(now() - timedelta(minutes=STALE_MIN))
    if g and g.get("status") == "processing" and (g.get("started_at") or "") > stale:
        return _public(g, await used_this_month(user["user_id"]))
    todo = [i for i, s in enumerate(g.get("steps") or []) if not s.get("image_path")] if g else list(range(len(steps)))
    if g and not todo:
        return _public(g, await used_this_month(user["user_id"]))
    # Guia nueva, o una cuya vez anterior no saco ninguna imagen (se devolvio el cupo): gasta una del mes.
    # Si solo fallaron algunos pasos, reintentarlos es gratis.
    quota_key = await reserve_guide(user["user_id"]) if not (g and g.get("counted")) else None
    if g:
        claimed = await db.guides.find_one_and_update(
            {"diagnosis_id": diagnosis_id, "$or": [{"status": {"$ne": "processing"}}, {"started_at": {"$lt": stale}}]},
            {"$set": {"status": "processing", "counted": True, "started_at": iso(now())}})
    else:
        from pymongo.errors import DuplicateKeyError
        try:
            await db.guides.insert_one({"diagnosis_id": diagnosis_id, "user_id": user["user_id"], "status": "processing",
                                        "steps": [{"image_path": None, "failed": False} for _ in steps],
                                        "counted": True, "created_at": iso(now()), "started_at": iso(now())})
            claimed = True
        except DuplicateKeyError:  # otra peticion la acaba de crear
            claimed = False
    if claimed:
        spawn(run_guide(d, user["user_id"], todo, quota_key))
    elif quota_key:
        await db.quota_guias.update_one({"_id": quota_key, "used": {"$gt": 0}}, {"$inc": {"used": -1}})
    g = await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    return _public(g, await used_this_month(user["user_id"]))
