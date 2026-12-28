"""Un solo aviso, a los 7 dias, para saber si la reparacion salio bien. Solo a quien dio permiso: para una reparacion
(POST /api/diagnoses/{id}/followup) o para todas (PUT /api/me/seguimiento). Se responde desde el correo, sin entrar.
Va por correo (Resend). WhatsApp no se puede automatizar sin la API oficial de WhatsApp Business.
Apagado salvo que la variable SEGUIMIENTO_ACTIVO sea 1."""
import asyncio
import hashlib
import hmac
import html as html_lib
import os
import re
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .admin import require_admin
from .core import JWT_SECRET, db, iso, logger, new_id, normalize_lang, now
from .mail import send_email
from .security import client_ip, current_user, rate_limit
from . import push, waitlist


router = APIRouter(prefix="/api")

DAYS = 7
MAX_LATE = 3  # si el servidor estuvo parado, se envia con hasta 3 dias de retraso; despues ya no tiene sentido
APP_URL = os.environ.get("APP_URL", "https://app.be-happyapp.com").rstrip("/")
# asunto, frase, «arreglado», «sigue igual», nota, «no quiero mas avisos»
MESSAGES = {
    "it": ("È risolto? {t}", "Una settimana fa hai guardato questo problema con BeHappy.", "Sì, risolto", "È ancora così",
           "Se è ancora così, ti do un'altra soluzione senza usare scansioni.", "Non voglio altri avvisi"),
    "es": ("¿Ya está arreglado? {t}", "Hace una semana miraste este problema con BeHappy.", "Sí, arreglado", "Sigue igual",
           "Si sigue igual, te doy otra solución sin gastar escaneo.", "No quiero más avisos"),
    "fr": ("C'est réparé ? {t}", "Il y a une semaine, vous avez regardé ce problème avec BeHappy.", "Oui, c'est réparé", "Toujours pareil",
           "Si c'est toujours pareil, je vous donne une autre solution sans utiliser de scan.", "Je ne veux plus d'avis"),
    "pt": ("Já está resolvido? {t}", "Há uma semana viu este problema com a BeHappy.", "Sim, resolvido", "Continua igual",
           "Se continua igual, dou-lhe outra solução sem gastar análises.", "Não quero mais avisos"),
    "en": ("Is it fixed? {t}", "A week ago you looked at this problem with BeHappy.", "Yes, fixed", "Still the same",
           "If it's still the same, I'll give you another solution without using a scan.", "I don't want more notices"),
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
    await _set_consent(user["user_id"], body.ok)
    return {"ok": body.ok}


async def _set_consent(user_id: str, ok: bool) -> None:
    await db.users.update_one({"user_id": user_id}, {"$set": {"seguimiento_ok": ok}})
    if not ok:  # «no quiero mas avisos» tambien quita los que pidio para una reparacion concreta
        await db.diagnoses.update_many({"user_id": user_id, "followup_due": {"$exists": True}}, {"$unset": {"followup_due": ""}})


# ---------- responder desde el correo, sin entrar ----------
def token_for(diagnosis_id: str) -> str:
    return hmac.new(JWT_SECRET.encode(), f"followup:{diagnosis_id}".encode(), hashlib.sha256).hexdigest()[:40]


class AnswerIn(BaseModel):
    t: str = Field(max_length=64)
    answer: str = Field(pattern="^(fixed|same|stop)$")


async def _from_link(diagnosis_id: str, t: str, request: Request) -> dict:
    rate_limit(f"followup:{client_ip(request)}", 60, 600)
    if not hmac.compare_digest(t.encode(), token_for(diagnosis_id).encode()):
        raise HTTPException(404, "Not found")
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Not found")
    return d


def _title(d: dict, lang: str) -> str:
    return d.get("short_title") or d.get(f"title_{lang}") or d.get("object") or ""


@router.get("/followup/{diagnosis_id}")
async def followup_info(diagnosis_id: str, t: str, request: Request):
    """Solo el titulo: con el enlace no se ve ni la foto ni el resto del diagnostico."""
    d = await _from_link(diagnosis_id, t, request)
    return {"title": _title(d, normalize_lang(d.get("language"))), "helped": (d.get("feedback") or {}).get("helped")}


@router.post("/followup/{diagnosis_id}")
async def followup_answer(diagnosis_id: str, body: AnswerIn, request: Request):
    """Se responde con un toque en la pagina, no al abrir el enlace: algunos correos abren los enlaces solos."""
    d = await _from_link(diagnosis_id, body.t, request)
    if body.answer == "stop":
        await _set_consent(d["user_id"], False)
    else:
        await db.diagnoses.update_one({"diagnosis_id": diagnosis_id}, {"$set": {"feedback": {
            "helped": "yes" if body.answer == "fixed" else "no", "at": iso(now()), "from": "d7"}}})
    return {"ok": True}


def _public_notice(doc: dict) -> dict:
    return {"notice_id": doc["notice_id"], "subject": doc["subject"], "text": doc["text"],
            "created_at": doc["created_at"], "read": bool(doc.get("read_at")), "stage": doc.get("stage"),
            "diagnosis_id": doc.get("diagnosis_id")}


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
    langs = tuple(MESSAGES)
    await push.send_push(user_id, {k: subject for k in langs}, {k: text for k in langs}, {"type": "notice", "notice_id": nid})


def build_email(d: dict) -> tuple:
    lang = normalize_lang(d.get("language"))
    subject, intro, fixed, same, note, stop = MESSAGES[lang]
    subject = " ".join(subject.format(t=_title(d, lang)).split())
    link = f"{APP_URL}/seguimiento?d={d['diagnosis_id']}&t={token_for(d['diagnosis_id'])}&l={lang}&r="
    button = "display:inline-block;padding:14px 22px;border-radius:28px;font-weight:bold;text-decoration:none;margin:0 8px 10px 0;"
    e = html_lib.escape
    html = (f"<div style='font-family:Arial,sans-serif;max-width:480px;font-size:16px;line-height:1.5;color:#0E2A27'><h2>{e(subject)}</h2>"
            f"<p>{e(intro)}</p><p><a href='{e(link)}fixed' style='{button}background:#FFD23F;color:#0E2A27'>{e(fixed)}</a>"
            f"<a href='{e(link)}same' style='{button}background:#0B5C55;color:#ffffff'>{e(same)}</a></p><p>{e(note)}</p>"
            f"<p style='font-size:14px'><a href='{e(link)}stop' style='color:#5b6b69'>{e(stop)}</a></p></div>")
    text = f"{intro}\n\n{fixed}: {link}fixed\n{same}: {link}same\n\n{note}\n\n{stop}: {link}stop"
    return subject, intro, text, html


async def run_followups() -> dict:
    """Envia los avisos que toquen ahora. Uno por reparacion y, a quien los pidio para todas, como mucho uno por semana."""
    if not enabled():
        return {"enabled": False, "d7": 0}
    sent, current = 0, now()
    due = {"$lte": iso(current), "$gte": iso(current - timedelta(days=MAX_LATE))}
    old = {"$lt": iso(current - timedelta(days=DAYS)), "$gte": iso(current - timedelta(days=DAYS + 1))}
    cursor = db.diagnoses.find(
        {"status": "ready", "is_deleted": {"$ne": True}, "followup_sent": {"$exists": False}, "photo_unclear": {"$ne": True},
         "kind": {"$nin": ["advice", "off_topic"]}, "user_id": {"$not": {"$regex": "^anon-"}},
         "$or": [{"followup_due": due}, {"followup_due": {"$exists": False}, "created_at": old}]}, {"_id": 0})
    async for d in cursor:
        did, uid = d["diagnosis_id"], d["user_id"]
        if await db.followups.find_one({"diagnosis_id": did, "stage": "d7"}, {"_id": 1}):
            continue
        user = await db.users.find_one({"user_id": uid}, {"_id": 0, "email": 1, "seguimiento_ok": 1})
        if not user or not user.get("email"):
            continue
        if not d.get("followup_due"):  # permiso general: no si ya respondio, ni dos en la misma semana
            recent = {"user_id": uid, "at": {"$gt": iso(current - timedelta(days=DAYS))}}
            if not user.get("seguimiento_ok") or d.get("feedback") or await db.followups.find_one(recent, {"_id": 1}):
                continue
        # Se marca antes de enviar: con dos servidores a la vez, solo uno lo manda.
        mark = await db.diagnoses.update_one({"diagnosis_id": did, "followup_sent": {"$exists": False}}, {"$set": {"followup_sent": iso(current)}})
        if mark.modified_count == 0:
            continue
        subject, intro, text, html = build_email(d)
        if not await send_email(user["email"], subject, text, html):
            await db.diagnoses.update_one({"diagnosis_id": did}, {"$unset": {"followup_sent": ""}})
            continue
        await db.followups.insert_one({"diagnosis_id": did, "user_id": uid, "stage": "d7", "at": iso(current)})
        await _avisar(uid, did, "d7", subject, intro)
        sent += 1
    return {"enabled": True, "d7": sent}


async def run_background_jobs() -> dict:
    """Todas las tareas periodicas: seguimientos, lista de espera, confirmaciones de trabajo a las 48 h, rescate de
    diagnosticos atascados, borrado de documentos de identidad ya revisados, busqueda diaria de pedidos de ayuda y
    respuestas en las paginas de BE HAPPY. Cada una falla por separado sin parar las demas. Es seguro repetirlas."""
    from . import admin, diagnosis, marketplace, paginas, pedidos  # import tardio: evita ciclos
    out: dict = {}
    for name, job in (("seguimiento", run_followups), ("lista_espera", waitlist.notify_ready),
                      ("confirmaciones", marketplace.finalize_confirmations),
                      ("diagnosticos_atascados", diagnosis.fail_stuck),
                      ("documentos_identidad", admin.purge_verification_documents),
                      ("pedidos_en_redes", pedidos.busqueda_diaria), ("paginas_de_redes", paginas.revision_horaria)):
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
