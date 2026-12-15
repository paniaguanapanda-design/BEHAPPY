"""Conversaciones y mensajes entre cliente y especialista."""
import asyncio
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from typing import Optional
from . import geo, moderation, pro, push, specialists
from .core import CATEGORIES, db, iso, new_id, now, spawn
from .security import current_user, rate_limit


router = APIRouter(prefix="/api")


# ---------------- Chat ----------------
class MessageIn(BaseModel):
    text: str = Field(max_length=2000)


class ConversationIn(BaseModel):
    specialist_id: str
    diagnosis_id: Optional[str] = Field(default=None, max_length=60)


async def get_or_create_conversation(client_user: dict, spec: dict) -> dict:
    from pymongo.errors import DuplicateKeyError
    if client_user["user_id"] == spec["user_id"]:
        raise HTTPException(400, "Cannot chat with yourself")
    key = {"client_id": client_user["user_id"], "specialist_id": spec["specialist_id"]}
    conv = await db.conversations.find_one(key, {"_id": 0})
    if conv:
        return conv
    conv = {"conversation_id": new_id("conv"), "client_id": client_user["user_id"], "client_name": client_user["name"],
            "client_picture": client_user.get("picture"), "specialist_id": spec["specialist_id"],
            "specialist_user_id": spec["user_id"], "specialist_name": spec["name"], "specialist_avatar": spec.get("avatar"),
            "participants": [client_user["user_id"], spec["user_id"]], "last_message": "", "updated_at": iso(now()),
            "unread": {client_user["user_id"]: 0, spec["user_id"]: 0}}
    try:
        await db.conversations.insert_one(conv)
    except DuplicateKeyError:
        return await db.conversations.find_one(key, {"_id": 0})
    conv.pop("_id", None)
    return conv


async def push_message(conv: dict, sender: dict, text: str, kind: str = "text", quote_id: Optional[str] = None) -> dict:
    msg = {"message_id": new_id("msg"), "conversation_id": conv["conversation_id"], "sender_id": sender["user_id"],
           "sender_name": sender["name"], "text": text, "kind": kind, "quote_id": quote_id, "created_at": iso(now())}
    await db.messages.insert_one(msg)
    msg.pop("_id", None)
    other = [p for p in conv["participants"] if p != sender["user_id"]][0]
    await db.conversations.update_one({"conversation_id": conv["conversation_id"]},
                                      {"$set": {"last_message": text[:120], "updated_at": msg["created_at"]},
                                       "$inc": {f"unread.{other}": 1}})
    spawn(pro.after_message(conv, sender, msg))
    return msg


async def require_reach(user: dict, spec: dict) -> None:
    """Cualquier cliente cuya zona cae en el radio de trabajo del especialista puede escribirle; el especialista necesita
    membresia para responder. Las conversaciones que ya existen se respetan."""
    exists = await db.conversations.find_one({"client_id": user["user_id"], "specialist_id": spec["specialist_id"]}, {"_id": 1})
    if exists or user["user_id"] == spec["user_id"]:
        return
    here = geo.zone_point(user.get("zone"))
    if not here:
        raise HTTPException(409, "Elige primero tu zona")
    if not geo.in_reach(here, spec):
        raise HTTPException(403, "Este especialista no trabaja en tu zona")


@router.post("/conversations")
async def start_conversation(body: ConversationIn, request: Request):
    user = await current_user(request)
    spec = await db.specialists.find_one({"specialist_id": body.specialist_id}, {"_id": 0})
    if not spec:
        raise HTTPException(404, "Specialist not found")
    if await moderation.blocked_between(user["user_id"], spec["user_id"]):
        raise HTTPException(403, "No puedes contactar a este usuario")
    await require_reach(user, spec)
    conv = await get_or_create_conversation(user, spec)
    if body.diagnosis_id:
        d = await db.diagnoses.find_one({"diagnosis_id": body.diagnosis_id, "user_id": user["user_id"]}, {"_id": 0})
        if d:
            conv["diagnosis"] = pro.diagnosis_summary(d)
            await db.conversations.update_one({"conversation_id": conv["conversation_id"]}, {"$set": {"diagnosis": conv["diagnosis"]}})
    return conv


@router.get("/conversations")
async def list_conversations(request: Request):
    user = await current_user(request)
    hidden = await moderation.hidden_user_ids(user["user_id"])
    convs = await db.conversations.find({"participants": user["user_id"]}, {"_id": 0}).sort("updated_at", -1).to_list(100)
    return [c for c in convs if not any(p in hidden for p in c["participants"] if p != user["user_id"])]


async def get_conv_for(cid: str, user: dict) -> dict:
    conv = await db.conversations.find_one({"conversation_id": cid}, {"_id": 0})
    if not conv or user["user_id"] not in conv["participants"]:
        raise HTTPException(404, "Conversation not found")
    return conv


@router.post("/conversations/{cid}/confirmar")
async def confirm_job_from_chat(cid: str, request: Request):
    """El cliente confirma que el especialista de este chat le resolvió el problema. Empieza el plazo de 48 h para que
    el especialista objete; si no objeta, cuenta como trabajo (ver marketplace.finalize_confirmations)."""
    from datetime import timedelta
    from .marketplace import CONFIRMACION_HORAS
    user = await current_user(request)
    conv = await get_conv_for(cid, user)
    if user["user_id"] != conv["client_id"]:
        raise HTTPException(403, "Solo el cliente puede confirmar el trabajo")
    if not conv.get("first_reply_at"):
        raise HTTPException(409, "El especialista todavía no te ha respondido")
    if await db.service_requests.find_one({"conversation_id": cid, "origen": "chat"}, {"_id": 1}):
        raise HTTPException(409, "Este trabajo ya está confirmado")
    req = {"request_id": new_id("req"), "origen": "chat", "conversation_id": cid, "broadcast": False,
           "client_id": user["user_id"], "client_name": conv.get("client_name"),
           "specialist_id": conv["specialist_id"], "specialist_user_id": conv["specialist_user_id"],
           "status": "completed", "created_at": iso(now()), "confirmed_at": iso(now()),
           "confirmacion": {"estado": "pendiente", "hasta": iso(now() + timedelta(hours=CONFIRMACION_HORAS))}}
    await db.service_requests.insert_one(dict(req))
    spawn(push.send_push(conv["specialist_user_id"],
                                       {"it": "Un cliente ha confermato il lavoro", "es": "Un cliente confirmó el trabajo",
                                        "fr": "Un client a confirmé le travail", "pt": "Um cliente confirmou o trabalho", "en": "A client confirmed the job"},
                                       {"it": "Hai 48 ore per segnalare se non è vero.",
                                        "es": "Tienes 48 horas para decir si no es cierto.",
                                        "fr": "Vous avez 48 heures pour signaler si ce n'est pas vrai.",
                                        "pt": "Tem 48 horas para indicar se não for verdade.",
                                        "en": "You have 48 hours to say if it isn't true."},
                                       {"type": "job_confirmed", "conversation_id": cid}))
    return {"ok": True, "request_id": req["request_id"]}


@router.get("/conversations/{cid}")
async def get_conversation(cid: str, request: Request):
    user = await current_user(request)
    conv = await get_conv_for(cid, user)
    spec = await db.specialists.find_one({"specialist_id": conv["specialist_id"]}, {"_id": 0, "membership_expires_at": 1,
                                                                                     "avatar": 1}) or {}
    conv["specialist_can_reply"] = specialists.membership_active(spec)
    conv["specialist_avatar"] = spec.get("avatar") or conv.get("specialist_avatar")
    conv["review_prompt"] = await pro.review_prompt_for(conv, user)
    # Trabajo confirmado desde el chat (Daniel, 3/12): el cliente lo confirma, el especialista puede objetar 48 h
    trabajo = await db.service_requests.find_one({"conversation_id": cid, "origen": "chat"}, {"_id": 0},
                                                 sort=[("created_at", -1)])
    conv["trabajo"] = None
    if trabajo:
        conv["trabajo"] = {"request_id": trabajo["request_id"], "estado": (trabajo.get("confirmacion") or {}).get("estado"),
                           "hasta": (trabajo.get("confirmacion") or {}).get("hasta")}
    conv["puede_confirmar"] = (user["user_id"] == conv["client_id"] and not trabajo and bool(conv.get("first_reply_at")))
    d = conv.get("diagnosis")
    if d and d.get("materials") and d.get("category") in CATEGORIES:
        # Ferreterias cerca: del cliente (su ultima posicion) o de la zona del especialista
        if user["user_id"] == conv["client_id"] and user.get("last_loc"):
            center = (user["last_loc"]["lat"], user["last_loc"]["lng"])
        else:
            full = await db.specialists.find_one({"specialist_id": conv["specialist_id"]}, {"_id": 0, "zone": 1}) or {}
            center = pro.spec_zone(full)[0]
        try:
            if center is None:
                raise LookupError("sin zona")
            conv["stores_nearby"] = len([x async for x in db.stores.aggregate([
                {"$geoNear": {"near": {"type": "Point", "coordinates": [center[1], center[0]]}, "distanceField": "d",
                              "maxDistance": 10000, "spherical": True,
                              "query": {"status": "approved", "hidden": {"$ne": True}, "categories": d["category"]}}},
                {"$limit": 50}, {"$project": {"_id": 1}}])])
        except Exception:
            conv["stores_nearby"] = None
        if center is not None:
            conv["stores_center"] = {"lat": center[0], "lng": center[1]}
    return conv


@router.get("/conversations/{cid}/messages")
async def list_messages(cid: str, request: Request, before: Optional[str] = None,
                        limit: int = Query(500, ge=1, le=500)):
    """Los ultimos `limit` mensajes (500 por defecto), del mas viejo al mas nuevo. Con `before` (la fecha del mensaje mas
    antiguo que ya se tiene) devuelve los `limit` anteriores: asi se pueden leer chats de mas de 500 mensajes."""
    user = await current_user(request)
    await get_conv_for(cid, user)
    query: dict = {"conversation_id": cid}
    if before:
        query["created_at"] = {"$lt": before}
    else:  # leer lo mas reciente es lo que marca el chat como leido; ver mensajes viejos no
        await db.conversations.update_one({"conversation_id": cid}, {"$set": {f"unread.{user['user_id']}": 0}})
    msgs = list(reversed(await db.messages.find(query, {"_id": 0}).sort("created_at", -1).to_list(limit)))
    qids = [m["quote_id"] for m in msgs if m.get("quote_id")]
    if qids:
        quotes = {q["quote_id"]: q for q in await db.quotes.find({"quote_id": {"$in": qids}}, {"_id": 0}).to_list(500)}
        for m in msgs:
            if m.get("quote_id"):
                m["quote"] = quotes.get(m["quote_id"])
    return msgs


@router.post("/conversations/{cid}/messages")
async def send_message(cid: str, body: MessageIn, request: Request):
    user = await current_user(request)
    rate_limit(f"msg:{user['user_id']}", 30, 60)
    conv = await get_conv_for(cid, user)
    other_id = [p for p in conv["participants"] if p != user["user_id"]][0]
    if await moderation.blocked_between(user["user_id"], other_id):
        raise HTTPException(403, "No puedes enviar mensajes a este usuario")
    if not body.text.strip():
        raise HTTPException(400, "Empty message")
    if user["user_id"] == conv.get("specialist_user_id"):
        await specialists.require_active_specialist(await db.specialists.find_one({"specialist_id": conv["specialist_id"]}, {"_id": 0}) or {})
    return await push_message(conv, user, body.text.strip())


@router.delete("/conversations/{cid}/messages/{mid}")
async def delete_message(cid: str, mid: str, request: Request):
    """Borrar para ambos, como WhatsApp: solo quien lo envio puede borrarlo, y desaparece del chat de las dos partes."""
    user = await current_user(request)
    await get_conv_for(cid, user)
    msg = await db.messages.find_one({"message_id": mid, "conversation_id": cid}, {"_id": 0, "sender_id": 1})
    if not msg:
        raise HTTPException(404, "Message not found")
    if msg["sender_id"] != user["user_id"]:
        raise HTTPException(403, "Solo puedes borrar tus propios mensajes")
    await db.messages.delete_one({"message_id": mid, "conversation_id": cid})
    # La vista previa de la lista de chats tiene que mostrar el ultimo mensaje que queda, no el borrado
    last = await db.messages.find_one({"conversation_id": cid}, {"_id": 0, "text": 1}, sort=[("created_at", -1)])
    await db.conversations.update_one({"conversation_id": cid},
                                      {"$set": {"last_message": (last["text"][:120] if last else "")}})
    return {"ok": True}


@router.delete("/conversations/{cid}")
async def delete_conversation(cid: str, request: Request):
    """Borra el chat completo para las dos partes. No se puede si el chat esta ligado a un trabajo o presupuesto,
    porque esos registros dependen de la conversacion."""
    user = await current_user(request)
    await get_conv_for(cid, user)
    if await db.service_requests.find_one({"conversation_id": cid}, {"_id": 1}):
        raise HTTPException(409, "Este chat está ligado a un trabajo y no se puede borrar")
    await db.messages.delete_many({"conversation_id": cid})
    await db.conversations.delete_one({"conversation_id": cid})
    return {"ok": True}
