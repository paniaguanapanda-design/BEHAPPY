"""Moderacion manual del administrador (verificaciones, reportes, referidos)."""
import os
import base64
from fastapi import HTTPException, Header, APIRouter
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool
from typing import Optional
from datetime import datetime, timezone, timedelta
from . import storage
from .core import JWT_SECRET, db, iso, logger, now


router = APIRouter(prefix="/api")


# ---------------- Admin (moderacion manual) ----------------
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")
# El documento de identidad solo hace falta para revisar. Pasados estos dias desde la decision (aprobar o rechazar)
# se borra la foto y queda solo el resultado: es un dato de identidad y no debe guardarse mas de lo necesario.
DOC_RETENCION_DIAS = int(os.environ.get("DOC_RETENCION_DIAS", "30"))


# Enlaces de decision que llegan por correo (aprobar una ferreteria, dar de baja un perfil): antes valian para siempre y
# se podian repetir. Ahora caducan y, si el caso se abre otra vez, los antiguos dejan de servir (`bind`).
DECISION_DIAS = 14
REFERIDOS_BLOQUE = 1000  # usuarios por consulta al contar referidos activos


def _decision_sig(kind: str, ident: str, decision: str, bind: str, exp: int) -> str:
    import hashlib
    import hmac
    return hmac.new(JWT_SECRET.encode(), f"{kind}-decision:{ident}:{decision}:{bind}:{exp}".encode(),
                    hashlib.sha256).hexdigest()


def make_decision_token(kind: str, ident: str, decision: str, bind: str = "") -> str:
    exp = int((now() + timedelta(days=DECISION_DIAS)).timestamp())
    return f"{exp}.{_decision_sig(kind, ident, decision, bind, exp)}"


def check_decision_token(token: str, kind: str, ident: str, decision: str, bind: str = "") -> bool:
    import hmac
    try:
        exp_s, sig = (token or "").split(".", 1)
        exp = int(exp_s)
    except ValueError:
        return False
    return exp >= now().timestamp() and hmac.compare_digest(sig, _decision_sig(kind, ident, decision, bind, exp))


def require_admin(token: Optional[str]):
    import hmac
    if not ADMIN_TOKEN or not token or not hmac.compare_digest(token, ADMIN_TOKEN):
        raise HTTPException(403, "Forbidden")


@router.get("/admin/verifications")
async def admin_verifications(x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    items = await db.specialists.find({"verification_status": "in_review"},
                                      {"_id": 0, "specialist_id": 1, "name": 1, "user_id": 1,
                                       "verification_document": 1, "submitted_at": 1}).to_list(100)
    for it in items:
        doc = it.get("verification_document") or ""
        it["verification_document"] = (doc[:80] + "...") if len(doc) > 80 else doc
    return items


@router.get("/admin/verifications/{sid}/document")
async def admin_verification_document(sid: str, x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    s = await db.specialists.find_one({"specialist_id": sid}, {"_id": 0, "verification_document": 1})
    if not s or not s.get("verification_document"):
        raise HTTPException(404, "No document")
    doc = s["verification_document"]
    if doc.startswith("data:"):
        head, _, b64 = doc.partition(",")
        ct = head[5:].split(";")[0] or "image/jpeg"
        return Response(content=base64.b64decode(b64), media_type=ct)
    data, ct = await run_in_threadpool(storage.get_object, doc)
    return Response(content=data, media_type=ct)


@router.post("/admin/verifications/{sid}/{decision}")
async def admin_decide_verification(sid: str, decision: str, x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    if decision not in ("approve", "reject"):
        raise HTTPException(400, "decision must be approve or reject")
    borrar = iso(now() + timedelta(days=DOC_RETENCION_DIAS))
    if decision == "approve":
        upd = {"verified": True, "verification_status": "verified", "verified_by": "admin", "verified_at": iso(now()),
               "verification_document_delete_after": borrar}
    else:
        upd = {"verified": False, "verification_status": "rejected", "verification_document_delete_after": borrar}
    r = await db.specialists.update_one({"specialist_id": sid}, {"$set": upd})
    if not r.matched_count:
        raise HTTPException(404, "Specialist not found")
    return {"ok": True, "status": upd["verification_status"]}


async def purge_verification_documents() -> int:
    """Tarea periodica: borra las fotos de documentos cuyo plazo ya paso. Devuelve cuantas se borraron."""
    # Los revisados antes de existir este plazo tambien lo tienen, contado desde ahora.
    await db.specialists.update_many(
        {"verification_status": {"$in": ["verified", "rejected"]}, "verification_document": {"$exists": True, "$ne": None},
         "verification_document_delete_after": {"$exists": False}},
        {"$set": {"verification_document_delete_after": iso(now() + timedelta(days=DOC_RETENCION_DIAS))}})
    n = 0
    async for s in db.specialists.find({"verification_document": {"$exists": True, "$ne": None},
                                        "verification_document_delete_after": {"$lte": iso(now())}},
                                       {"_id": 0, "specialist_id": 1, "verification_document": 1}):
        doc = s["verification_document"]
        if doc and not doc.startswith("data:"):
            try:
                await run_in_threadpool(storage.delete_object, doc)
            except Exception as e:
                logger.warning("documento de %s no borrado (se reintenta): %s", s["specialist_id"], e)
                continue
            await db.files.update_many({"storage_path": doc}, {"$set": {"is_deleted": True}})
        await db.specialists.update_one({"specialist_id": s["specialist_id"]}, {
            "$unset": {"verification_document": "", "verification_document_delete_after": ""},
            "$set": {"verification_document_deleted_at": iso(now())}})
        n += 1
    return n


@router.get("/admin/reports")
async def admin_reports(x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    return await db.reports.find({"status": "open"}, {"_id": 0}).sort("created_at", -1).to_list(200)


@router.get("/admin/referidos")
async def admin_referidos(desde: Optional[str] = None, hasta: Optional[str] = None,
                          x_admin_token: Optional[str] = Header(None)):
    """Por cada codigo: cuantas cuentas nuevas trajo y cuantas estan activas (al menos 1 diagnostico).
    desde/hasta (AAAA-MM-DD, opcionales) filtran por la fecha de registro."""
    require_admin(x_admin_token)
    q: dict = {"referido_por": {"$type": "string"}}
    rango = {}
    for key, val, op in (("desde", desde, "$gte"), ("hasta", hasta, "$lt")):
        if val:
            try:
                d = datetime.strptime(val, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            except ValueError:
                raise HTTPException(400, f"{key} debe ser AAAA-MM-DD")
            rango[op] = iso(d + timedelta(days=1) if key == "hasta" else d)
    if rango:
        q["referido_en"] = rango
    por_codigo: dict = {}
    total = total_activos = 0

    async def cerrar_bloque(bloque: list) -> int:
        # Solo cuentan diagnosticos terminados (no los que siguen "processing" ni los "failed")
        activos = set(await db.diagnoses.distinct(
            "user_id", {"user_id": {"$in": [u["user_id"] for u in bloque]}, "status": {"$nin": ["processing", "failed"]}}))
        for u in bloque:
            por_codigo[u["referido_por"]]["activos"] += u["user_id"] in activos
        return len(activos)

    bloque: list = []
    # En bloques (REFERIDOS_BLOQUE): no hay tope de usuarios ni se carga todo en memoria a la vez.
    async for u in db.users.find(q, {"_id": 0, "user_id": 1, "referido_por": 1}):
        r = por_codigo.setdefault(u["referido_por"], {"codigo": u["referido_por"], "registrados": 0, "activos": 0})
        r["registrados"] += 1
        total += 1
        bloque.append(u)
        if len(bloque) >= REFERIDOS_BLOQUE:
            total_activos += await cerrar_bloque(bloque)
            bloque = []
    if bloque:
        total_activos += await cerrar_bloque(bloque)
    filas = sorted(por_codigo.values(), key=lambda r: (-r["activos"], -r["registrados"], r["codigo"]))
    return {"desde": desde, "hasta": hasta, "codigos": filas, "total_registrados": total, "total_activos": total_activos}


@router.post("/admin/reports/{rid}/resolve")
async def admin_resolve_report(rid: str, x_admin_token: Optional[str] = Header(None)):
    require_admin(x_admin_token)
    r = await db.reports.update_one({"report_id": rid}, {"$set": {"status": "resolved", "resolved_at": iso(now())}})
    if not r.matched_count:
        raise HTTPException(404, "Report not found")
    return {"ok": True}
