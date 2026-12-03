"""Seguimiento a los 3 y 7 dias de un diagnostico, solo a quien dio permiso (PUT /api/me/seguimiento).
Va por correo (Resend). WhatsApp no se puede automatizar sin la API oficial de WhatsApp Business.
Apagado salvo que la variable SEGUIMIENTO_ACTIVO sea 1."""
import asyncio
import html as html_lib
import os
import re
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .admin import require_admin
from .core import db, iso, logger, new_id, now
from .mail import send_email
from .security import current_user
from . import push, waitlist


router = APIRouter(prefix="/api")

STAGES = [(3, "d3"), (7, "d7")]  # (dias despues del diagnostico, nombre de la etapa)
MESSAGES = {
    "es": {
        "d3": ("¿Ya lo resolviste?",
               "Hola 👋 Hace 3 días hiciste un diagnóstico en BE HAPPY. ¿Ya lo resolviste?\n\n"
               "Si todavía necesitas ayuda, respóndenos a este correo y te decimos qué sigue."),
        "d7": ("¿Cómo quedó tu casa?",
               "Hola, ¿cómo quedó el problema de tu casa?\n\n"
               "Si cambió, puedes hacer una nueva foto en BE HAPPY en un minuto.\n\n"
               "Si un especialista de BE HAPPY te ayudó, confírmalo en el chat de la app: así sabemos qué técnicos "
               "resuelven de verdad."),
    },
    "it": {
        "d3": ("Hai già risolto?",
               "Ciao 👋 Tre giorni fa hai fatto una diagnosi su BE HAPPY. Hai già risolto?\n\n"
               "Se hai ancora bisogno di aiuto, rispondi a questa email e ti diciamo i prossimi passi."),
        "d7": ("Come è andata a casa?",
               "Ciao, come si è risolto il problema in casa?\n\n"
               "Se è cambiato, puoi fare una nuova foto su BE HAPPY in un minuto.\n\n"
               "Se uno specialista di BE HAPPY ti ha aiutato, confermalo nella chat dell'app: così sappiamo quali "
               "tecnici risolvono davvero."),
    },
}


def enabled() -> bool:
    return os.environ.get("SEGUIMIENTO_ACTIVO") == "1"


class ConsentIn(BaseModel):
    ok: bool


class WhatsappIn(BaseModel):
    phone: Optional[str] = Field(default=None, max_length=30)
    ok: bool


def normalize_phone(raw: Optional[str]) -> Optional[str]:
    """Numero internacional: +39 347 000 1753 -> +393470001753. Hace falta el prefijo de pais."""
    if not raw:
        return None
    p = re.sub(r"[\s\-\.\(\)]", "", raw)
    if p.startswith("00"):
        p = "+" + p[2:]
    return p if re.fullmatch(r"\+\d{8,15}", p) else None


@router.get("/me/whatsapp")
async def get_whatsapp(request: Request):
    user = await current_user(request)
    return {"phone": user.get("whatsapp_phone"), "ok": bool(user.get("whatsapp_ok"))}


@router.put("/me/whatsapp")
async def set_whatsapp(body: WhatsappIn, request: Request):
    """Permiso aparte para WhatsApp. Sin permiso se borra el numero guardado."""
    user = await current_user(request)
    phone = None
    if body.ok:
        phone = normalize_phone(body.phone)
        if not phone:
            raise HTTPException(400, "Escribe el número con el prefijo de tu país, por ejemplo +39 347 000 1753")
    await db.users.update_one({"user_id": user["user_id"]},
                              {"$set": {"whatsapp_phone": phone, "whatsapp_ok": body.ok}})
    return {"phone": phone, "ok": body.ok}


@router.get("/me/seguimiento")
async def get_consent(request: Request):
    user = await current_user(request)
    return {"ok": bool(user.get("seguimiento_ok"))}


@router.put("/me/seguimiento")
async def set_consent(body: ConsentIn, request: Request):
    """La persona decide si quiere recibir el seguimiento por correo. Se puede cambiar cuando quiera."""
    user = await current_user(request)
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"seguimiento_ok": body.ok}})
    return {"ok": body.ok}


def _public_notice(doc: dict) -> dict:
    return {"notice_id": doc["notice_id"], "subject": doc["subject"], "text": doc["text"],
            "created_at": doc["created_at"], "read": bool(doc.get("read_at")), "stage": doc.get("stage")}


@router.get("/me/avisos")
async def my_avisos(request: Request):
    """Bandeja de la persona: los seguimientos que llegaron a la app. Se ven aunque no tenga push."""
    user = await current_user(request)
    items = await db.user_notices.find({"user_id": user["user_id"]}, {"_id": 0}) \
        .sort("created_at", -1).to_list(50)
    unread = sum(1 for it in items if not it.get("read_at"))
    return {"unread": unread, "items": [_public_notice(it) for it in items]}


@router.post("/me/avisos/read")
async def read_avisos(request: Request):
    user = await current_user(request)
    await db.user_notices.update_many({"user_id": user["user_id"], "read_at": None},
                                      {"$set": {"read_at": iso(now())}})
    return {"ok": True}


async def _avisar(user_id: str, diagnosis_id: str, stage: str, subject: str, text: str) -> None:
    """Guarda el aviso en la bandeja y, si tiene la app con notificaciones, lo manda al celular."""
    nid = new_id("notice")
    await db.user_notices.insert_one({"notice_id": nid, "user_id": user_id, "diagnosis_id": diagnosis_id,
                                      "stage": stage, "subject": subject, "text": text,
                                      "created_at": iso(now()), "read_at": None})
    snippet = text.split("\n")[0]
    # Mismo texto en los tres idiomas: el aviso llega igual aunque el idioma del usuario no coincida.
    await push.send_push(user_id, {"es": subject, "it": subject, "en": subject},
                         {"es": snippet, "it": snippet, "en": snippet}, {"type": "notice", "notice_id": nid})


async def run_followups() -> dict:
    """Envia los seguimientos que toquen ahora. Cada diagnostico recibe cada etapa una sola vez."""
    sent = {"d3": 0, "d7": 0}
    if not enabled():
        return {"enabled": False, **sent}
    current = now()
    for days, stage in STAGES:
        newest = iso(current - timedelta(days=days))
        oldest = iso(current - timedelta(days=days + 1))
        cursor = db.diagnoses.find(
            {"status": "ready", "is_deleted": {"$ne": True}, "created_at": {"$gte": oldest, "$lt": newest}},
            {"_id": 0, "diagnosis_id": 1, "user_id": 1, "language": 1})
        async for d in cursor:
            if await db.followups.find_one({"diagnosis_id": d["diagnosis_id"], "stage": stage}, {"_id": 1}):
                continue
            user = await db.users.find_one({"user_id": d["user_id"]}, {"_id": 0, "email": 1, "seguimiento_ok": 1})
            if not user or not user.get("seguimiento_ok") or not user.get("email"):
                continue
            lang = "it" if d.get("language") == "it" else "es"
            subject, text = MESSAGES[lang][stage]
            body = "".join(f"<p>{html_lib.escape(p)}</p>" for p in text.split("\n\n"))
            html = f"<div style='font-family:sans-serif;font-size:16px;line-height:1.5'>{body}</div>"
            if await send_email(user["email"], subject, text, html):
                await db.followups.insert_one({"diagnosis_id": d["diagnosis_id"], "user_id": d["user_id"],
                                               "stage": stage, "at": iso(current)})
                await _avisar(d["user_id"], d["diagnosis_id"], stage, subject, text)
                sent[stage] += 1
    return {"enabled": True, **sent}


async def run_background_jobs() -> dict:
    """Todas las tareas periodicas: seguimientos, lista de espera, confirmaciones de trabajo a las 48 h, rescate de
    diagnosticos atascados y borrado de documentos de identidad ya revisados. Cada una falla por separado sin parar las demas. Es seguro repetirlas."""
    from . import admin, diagnosis, marketplace  # import tardio: evita ciclos
    out: dict = {}
    for name, job in (("seguimiento", run_followups), ("lista_espera", waitlist.notify_ready),
                      ("confirmaciones", marketplace.finalize_confirmations),
                      ("diagnosticos_atascados", diagnosis.fail_stuck),
                      ("documentos_identidad", admin.purge_verification_documents)):
        try:
            out[name] = await job()
        except Exception as e:
            logger.warning("tarea periodica %s: %s", name, e)
            out[name] = {"error": str(e)[:120]}
    return out


@router.post("/admin/seguimiento/run")
async def run_followups_now(x_admin_token: Optional[str] = Header(default=None)):
    """Ejecuta ahora todas las tareas periodicas. Sirve para un programador externo (cada hora), porque el servidor
    puede dormirse y el bucle interno no correria. Es seguro repetirlo: cada etapa se envia una sola vez."""
    require_admin(x_admin_token)
    return await run_background_jobs()


async def loop() -> None:
    """Revisa cada hora. Se lanza al arrancar el servidor."""
    while True:
        await run_background_jobs()
        await asyncio.sleep(3600)
