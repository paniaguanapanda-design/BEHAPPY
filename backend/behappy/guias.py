"""Guias paso a paso con fotos (BeHappy Pro, fase 2): banco de fotos realistas que crece solo.

Decidido por Daniel (15/12/2026): nada de dibujos. Hay un banco de fotos genericas y realistas (manos haciendo la tarea,
sin caras ni texto, el estilo de sus fotos de Google Flow) que sirve para todos:
  1. Al abrir la guia, la IA (texto, barato) elige para cada paso la foto del banco que mejor lo muestra.
  2. Si ninguna foto del banco encaja, la IA genera UNA foto nueva (xAI grok-imagine-image, ~0,02 $) y la guarda en el
     banco: la siguiente persona con ese paso ya la tiene gratis. Tope de seguridad: FOTOS_NUEVAS_MES por persona y mes.
  3. La guia queda guardada; abrirla otra vez no cuesta nada. Las guias no tienen tope.

Colecciones:
  img_bank: {img_id, description (ingles), category, image_path, source: seed|ai, created_at}
  guides:   {diagnosis_id, user_id, status: processing|done|failed, steps: [{img_id|None}], created_at, started_at}
Las fotos del banco no son de nadie: se sirven sin sesion en /api/bank/{img_id} (cache publica).
El banco inicial se carga con POST /api/admin/bank (ver backend/cargar_banco.py).
"""
import asyncio
import base64
import json
import os
from datetime import timedelta
from pathlib import Path
from typing import Optional

import httpx
from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import ai, storage
from .admin import require_admin
from .cliente_pro import is_pro
from .core import APP_NAME, CATEGORIES, db, iso, logger, new_id, now, spawn
from .security import current_user, rate_limit

router = APIRouter(prefix="/api")

FOTOS_NUEVAS_MES = int(os.environ.get("GUIA_FOTOS_NUEVAS_MES", "10"))
IMG_MODEL = os.environ.get("XAI_IMAGE_MODEL", "grok-imagine-image")
IMG_TIMEOUT = float(os.environ.get("XAI_IMAGE_TIMEOUT", "60"))
STALE_MIN = 10  # una guia «preparandose» mas vieja que esto se dio por perdida (p. ej. reinicio del servidor)
PARALLEL = 3
MAX_STEPS = 8
CATALOG_MAX = 250  # fotos del banco que se le enseñan a la IA para elegir

STYLE = ("Realistic photograph, close-up of an adult's hands doing this home repair task: {what}. Bright natural "
         "daylight, clean modern European home, sharp focus on the hands and the part, shallow depth of field, "
         "landscape 4:3. No faces, no text, no letters, no logos, no watermarks.")


# ---------------- Fotos ----------------
async def generate_image(prompt: str) -> bytes:
    """Una foto con xAI. Lanza excepcion si no hay clave, se llega al tope del dia o la respuesta no sirve."""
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


async def add_to_bank(data: bytes, description: str, category: str, source: str, seed_file: str = "") -> str:
    ct, ext = _ctype(data)
    img_id = new_id("img")
    path = f"{APP_NAME}/bank/{img_id}.{ext}"
    await run_in_threadpool(storage.put_object, path, data, ct)
    rec = {"img_id": img_id, "description": description[:300], "category": category,
           "image_path": path, "content_type": ct, "source": source, "created_at": iso(now())}
    if seed_file:
        rec["seed_file"] = seed_file
    await db.img_bank.insert_one(rec)
    return img_id


# ---------------- Banco inicial ----------------
# Las fotos de backend/banco_inicial (con banco.json: file, category, description) entran solas en el banco al
# arrancar el servidor. Cada una se mete una sola vez (seed_file es unico), asi que reiniciar no duplica nada y
# para añadir mas basta con dejar fotos nuevas en la carpeta y apuntarlas en banco.json.
SEED_DIR = Path(__file__).resolve().parent.parent / "banco_inicial"


async def seed_bank(folder: Optional[Path] = None) -> int:
    folder = folder or SEED_DIR
    manifest = folder / "banco.json"
    if not manifest.exists():
        return 0
    items = json.loads(manifest.read_text(encoding="utf-8"))
    have = {r["seed_file"] async for r in db.img_bank.find({"seed_file": {"$exists": True}}, {"seed_file": 1})}
    added = 0
    for it in items:
        name = str(it.get("file") or "")
        f = folder / name
        if not name or name in have or not f.is_file():
            continue
        cat = it.get("category") if it.get("category") in CATEGORIES else "general"
        try:
            data = await run_in_threadpool(f.read_bytes)
            await add_to_bank(data, str(it.get("description") or ""), cat, "seed", seed_file=name)
            added += 1
        except Exception as e:  # p. ej. otro proceso la metio a la vez (indice unico): se sigue con las demas
            logger.warning(f"banco inicial {name}: {e}")
    if added:
        logger.info(f"banco inicial: {added} fotos nuevas en el banco")
    return added


@router.get("/bank/{img_id}")
async def bank_image(img_id: str):
    rec = await db.img_bank.find_one({"img_id": img_id}, {"_id": 0})
    if not rec:
        raise HTTPException(404, "Not found")
    data, _ = await run_in_threadpool(storage.get_object, rec["image_path"])
    return Response(content=data, media_type=rec.get("content_type", "image/jpeg"),
                    headers={"Cache-Control": "public, max-age=2592000, immutable"})


# ---------------- Elegir la foto de cada paso ----------------
async def _catalog(category: str) -> list:
    q = {"category": {"$in": [category, "general"]}} if category in CATEGORIES else {}
    items = await db.img_bank.find(q, {"_id": 0, "img_id": 1, "description": 1}).sort("created_at", -1).to_list(CATALOG_MAX)
    if len(items) < 20:  # banco aun pequeño: se enseña todo
        items = await db.img_bank.find({}, {"_id": 0, "img_id": 1, "description": 1}).sort("created_at", -1).to_list(CATALOG_MAX)
    return items


def match_prompt(d: dict, steps: list, catalog: list) -> str:
    cat = "\n".join(f"{c['img_id']}: {c['description']}" for c in catalog) or "(empty)"
    st = "\n".join(f"{i + 1}. {s.get('title') or ''} - {s.get('detail') or ''}" for i, s in enumerate(steps))
    return ("You pick photos for a step-by-step home repair guide.\n"
            f"Repair: {d.get('object') or ''} - {d.get('title_es') or d.get('title') or ''}\nSteps:\n{st}\n\n"
            f"Photo bank (id: what the photo shows):\n{cat}\n\n"
            "For EACH step return the id of the photo that clearly shows that same action on that same kind of object. "
            "Only pick a photo if it really matches (a radiator valve photo is not right for a tap). If none matches, "
            "use null and write new_photo: a short generic English description of the photo to take for that step "
            "(hands + action + object, nothing specific to this house, no brand names). Return JSON only:\n"
            '{"steps": [{"img_id": "img_..." or null, "new_photo": "..." or null}]}')


async def pick_photos(d: dict, steps: list) -> list:
    """[(img_id|None, new_photo|None)] por paso. Si la IA falla, ninguna foto (la guia sigue con el texto)."""
    catalog = await _catalog(d.get("category") or "")
    valid = {c["img_id"] for c in catalog}
    try:
        r = await ai.ai_json(match_prompt(d, steps, catalog))
        picks = r.get("steps") if isinstance(r.get("steps"), list) else []
    except Exception as e:
        logger.warning("eleccion de fotos fallida para %s: %s", d.get("diagnosis_id"), e)
        return [(None, None) for _ in steps]
    out = []
    for i in range(len(steps)):
        p = picks[i] if i < len(picks) and isinstance(picks[i], dict) else {}
        img = p.get("img_id") if p.get("img_id") in valid else None
        new = str(p.get("new_photo") or "").strip()[:300] or None
        if not img and not new:
            new = f"{steps[i].get('title') or ''} ({d.get('object') or ''})"
        out.append((img, None if img else new))
    return out


def _month() -> str:
    return now().strftime("%Y-%m")


async def _take_new_photo(user_id: str) -> bool:
    """Reserva una foto nueva del mes para esta persona (tope de seguridad del gasto)."""
    from pymongo.errors import DuplicateKeyError
    key = f"{user_id}:{_month()}"
    take = {"_id": key, "used": {"$lt": FOTOS_NUEVAS_MES}}
    if (await db.quota_fotos.update_one(take, {"$inc": {"used": 1}})).modified_count == 1:
        return True
    if FOTOS_NUEVAS_MES <= 0:
        return False
    try:
        await db.quota_fotos.insert_one({"_id": key, "used": 1})
        return True
    except DuplicateKeyError:
        return (await db.quota_fotos.update_one(take, {"$inc": {"used": 1}})).modified_count == 1


async def _give_back_photo(user_id: str) -> None:
    await db.quota_fotos.update_one({"_id": f"{user_id}:{_month()}", "used": {"$gt": 0}}, {"$inc": {"used": -1}})


async def _new_step_photo(d: dict, user_id: str, i: int, what: str, sem: asyncio.Semaphore) -> None:
    if not await _take_new_photo(user_id):
        return  # tope de seguridad: ese paso queda solo con texto
    async with sem:
        try:
            data = await generate_image(STYLE.format(what=what))
            cat = d.get("category") if d.get("category") in CATEGORIES else "general"
            img_id = await add_to_bank(data, what, cat, "ai")
            await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]}, {"$set": {f"steps.{i}.img_id": img_id}})
        except Exception as e:
            await _give_back_photo(user_id)
            logger.warning("foto nueva del paso %s de %s no generada: %s", i + 1, d["diagnosis_id"], e)


async def run_guide(d: dict, user_id: str) -> None:
    try:
        picks = await pick_photos(d, d["steps"])
        await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]},
                                   {"$set": {"steps": [{"img_id": img} for img, _ in picks]}})
        sem = asyncio.Semaphore(PARALLEL)
        await asyncio.gather(*[_new_step_photo(d, user_id, i, new, sem) for i, (img, new) in enumerate(picks) if new])
        status = "done"
    except Exception as e:
        logger.warning("guia de %s fallida: %s", d.get("diagnosis_id"), e)
        status = "failed"
    await db.guides.update_one({"diagnosis_id": d["diagnosis_id"]}, {"$set": {"status": status, "finished_at": iso(now())}})


# ---------------- Rutas ----------------
def _public(g: Optional[dict]) -> dict:
    if not g:
        return {"guide": None}
    return {"guide": {"status": g.get("status"), "steps": [{"img_id": s.get("img_id")} for s in g.get("steps") or []]}}


async def _own_diagnosis(diagnosis_id: str, user: dict) -> dict:
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Not found")
    if d["user_id"] != user["user_id"]:
        raise HTTPException(403, "Forbidden")
    return d


def _stale() -> str:
    return iso(now() - timedelta(minutes=STALE_MIN))


@router.get("/diagnoses/{diagnosis_id}/guide")
async def get_guide(diagnosis_id: str, request: Request):
    user = await current_user(request)
    await _own_diagnosis(diagnosis_id, user)
    g = await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if g and g.get("status") == "processing" and (g.get("started_at") or "") < _stale():
        g["status"] = "failed"  # se perdio a medias: la app ofrece reintentar
    return _public(g)


@router.post("/diagnoses/{diagnosis_id}/guide")
async def start_guide(diagnosis_id: str, request: Request):
    """Prepara la guia con fotos. Si ya esta hecha la devuelve; si fallo, la vuelve a preparar."""
    user = await current_user(request)
    rate_limit(f"guide:{user['user_id']}", 30, 3600)
    if not is_pro(user):
        raise HTTPException(403, "pro_required")
    d = await _own_diagnosis(diagnosis_id, user)
    steps = (d.get("steps") or [])[:MAX_STEPS]
    if d.get("status") in ("processing", "failed") or d.get("difficulty") == "expert" or not steps:
        raise HTTPException(400, "no_steps")
    d["steps"] = steps
    g = await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if g and (g.get("status") == "done" or (g.get("status") == "processing" and (g.get("started_at") or "") > _stale())):
        return _public(g)
    fresh = {"status": "processing", "started_at": iso(now()), "steps": [{"img_id": None} for _ in steps]}
    if g:
        claimed = await db.guides.find_one_and_update(
            {"diagnosis_id": diagnosis_id, "$or": [{"status": "failed"}, {"started_at": {"$lt": _stale()}}]},
            {"$set": fresh})
    else:
        from pymongo.errors import DuplicateKeyError
        try:
            await db.guides.insert_one({"diagnosis_id": diagnosis_id, "user_id": user["user_id"],
                                        "created_at": iso(now()), **fresh})
            claimed = True
        except DuplicateKeyError:  # otra peticion la acaba de crear
            claimed = False
    if claimed:
        spawn(run_guide(d, user["user_id"]))
    return _public(await db.guides.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0}))


# ---------------- Banco: carga y consulta (script cargar_banco.py / panel admin) ----------------
class BankIn(BaseModel):
    image_base64: str = Field(max_length=14_000_000)
    description: Optional[str] = Field(default=None, max_length=300)
    category: Optional[str] = Field(default=None, max_length=30)


DESCRIBE = ("This photo will be used in a home repair guide. Describe in one short English sentence what the hands are "
            "doing and on which object (e.g. 'hands bleeding a white panel radiator with a radiator key, catching water "
            "in a glass'). Also give the trade category, one of {cats} or general. JSON only: "
            '{{"description": "...", "category": "..."}}')


@router.post("/admin/bank")
async def admin_add_bank(body: BankIn, x_admin_token: Optional[str] = Header(None)):
    """Añade una foto al banco. Sin descripcion, la IA mira la foto y la escribe."""
    require_admin(x_admin_token)
    raw = body.image_base64.split(",", 1)[-1]
    try:
        data = base64.b64decode(raw, validate=True)
    except Exception:
        raise HTTPException(400, "bad_image")
    desc, cat = (body.description or "").strip(), (body.category or "").strip()
    if not desc or not cat:
        r = await ai.ai_json(DESCRIBE.format(cats=", ".join(CATEGORIES)), raw)
        desc = desc or str(r.get("description") or "").strip()
        cat = cat or str(r.get("category") or "general")
    if not desc:
        raise HTTPException(400, "no_description")
    cat = cat if cat in CATEGORIES else "general"
    img_id = await add_to_bank(data, desc, cat, "seed")
    return {"img_id": img_id, "description": desc, "category": cat}


@router.get("/admin/bank")
async def admin_list_bank(x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    items = await db.img_bank.find({}, {"_id": 0, "image_path": 0}).sort("created_at", -1).to_list(2000)
    return {"count": len(items), "items": items}
