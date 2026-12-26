"""Panel de administracion: cuantas personas usan la app, diagnosticos, IA, especialistas, solicitudes y tiendas."""
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import admin, ai, geo, membership, pro, storage
from .core import db, iso, now


router = APIRouter(prefix="/api")


def _day(dt) -> str:
    return dt.strftime("%Y-%m-%d")


async def _per_day(coll: str, since_day: str, match: Optional[dict] = None, field: str = "created_at") -> dict:
    """{dia: cuantos} de una coleccion cuyas fechas son texto ISO ("2026-11-23T...")."""
    pipeline = [
        {"$match": {**(match or {}), field: {"$gte": since_day}}},
        {"$group": {"_id": {"$substrCP": [f"${field}", 0, 10]}, "n": {"$sum": 1}}},
    ]
    return {r["_id"]: r["n"] async for r in db[coll].aggregate(pipeline)}


async def _count(coll: str, match: Optional[dict] = None) -> int:
    return await db[coll].count_documents(match or {})


NO_PROVINCE = "Sin ubicación"


async def _by_province(coll: str, match: dict) -> dict:
    """{provincia: cuantos} de una coleccion. Quien no tiene zona cuenta como «Sin ubicación»."""
    out: dict = {}
    async for r in db[coll].aggregate([{"$match": match}, {"$group": {"_id": "$zone.province.name", "n": {"$sum": 1}}}]):
        name = r["_id"] or NO_PROVINCE
        out[name] = out.get(name, 0) + r["n"]
    return out


def _top(counts: dict, limit: int = 10) -> list:
    """Las provincias con mas personas, y el resto agrupado en «Otras»."""
    rows = sorted(counts.items(), key=lambda kv: (kv[0] == NO_PROVINCE, -kv[1]))
    top, rest = rows[:limit], rows[limit:]
    out = [{"name": k, "count": v} for k, v in top]
    if rest:
        out.append({"name": "Otras", "count": sum(v for _, v in rest)})
    return out


async def _geo(d30: str, today: str) -> dict:
    """De donde son las personas: provincia de clientes y especialistas, origen (codigo de referido) y retencion."""
    clients = {"role": {"$ne": "specialist"}}
    clients_30d = {**clients, "created_at": {"$gte": d30}}
    # Retencion: de las personas registradas en los ultimos 30 dias (sin contar hoy), cuantas han vuelto a abrir
    # la app en algun dia posterior a su registro.
    cohort = await db.users.find({**clients, "created_at": {"$gte": d30, "$lt": today}},
                                 {"_id": 0, "user_id": 1, "created_at": 1}).to_list(50000)
    cohort_day = {u["user_id"]: u["created_at"][:10] for u in cohort}
    returned = set()
    if cohort_day:
        async for a in db.activity_days.find({"user_id": {"$in": list(cohort_day)}, "day": {"$gte": d30}},
                                             {"_id": 0, "user_id": 1, "day": 1}):
            if a["day"] > cohort_day.get(a["user_id"], "9999"):
                returned.add(a["user_id"])
    referral_counts: dict = {}
    async for r in db.users.aggregate([{"$match": clients_30d}, {"$group": {"_id": "$referido_por", "n": {"$sum": 1}}}]):
        referral_counts[r["_id"] or ""] = r["n"]
    total_30d = sum(referral_counts.values())
    with_code = sorted(((k, v) for k, v in referral_counts.items() if k), key=lambda kv: -kv[1])
    return {
        "clients_by_province": _top(await _by_province("users", clients)),
        "specialists_by_province": _top(await _by_province("specialists", {})),
        "clients_new_30d": total_30d,
        "origin_new_30d": {
            "with_referral": sum(v for _, v in with_code),
            "without_referral": referral_counts.get("", 0),
            "top_referrals": [{"code": k, "count": v} for k, v in with_code[:8]],
        },
        "retention_30d": {
            "cohort": len(cohort_day),
            "returned": len(returned),
            "pct": round(100 * len(returned) / len(cohort_day)) if cohort_day else 0,
        },
    }


# Dispositivo sin cuenta de un diagnostico: el suyo, o el de origen si luego creo cuenta y se lo llevo.
_DEVICE = {"$cond": [{"$ifNull": ["$from_device", False]}, {"$concat": ["anon-", "$from_device"]}, "$user_id"]}
_ANON = {"$regex": r"^anon-"}


async def _anon_people(since_day: str) -> dict:
    """{dia: personas sin cuenta que escanearon}. Se cuentan por dispositivo, una vez al dia."""
    out: dict = {}
    async for r in db.diagnoses.aggregate([
        {"$match": {"created_at": {"$gte": since_day}}},
        {"$project": {"day": {"$substrCP": ["$created_at", 0, 10]}, "dev": _DEVICE}},
        {"$match": {"dev": _ANON}},
        {"$group": {"_id": {"day": "$day", "dev": "$dev"}}},
        {"$group": {"_id": "$_id.day", "n": {"$sum": 1}}}]):
        out[r["_id"]] = r["n"]
    return out


async def _dash(t, today: str, d7: str, d30: str) -> dict:
    """Lo que el panel principal necesita ademas de los totales: embudo, opiniones, horas, especialistas e ingresos."""
    now_iso = iso(t)
    # Embudo de 30 dias por dispositivo sin cuenta: escanea, ve la respuesta, llega al tope, crea cuenta.
    funnel = {"scanned": 0, "saw_answer": 0, "hit_cap": 0, "created_account": 0, "came_back": 0}
    async for r in db.diagnoses.aggregate([
        {"$match": {"created_at": {"$gte": d30}}},
        {"$project": {"dev": _DEVICE, "ready": {"$eq": ["$status", "ready"]}, "day": {"$substrCP": ["$created_at", 0, 10]},
                      "claimed": {"$cond": [{"$ifNull": ["$from_device", False]}, True, False]}}},
        {"$match": {"dev": _ANON}},
        {"$group": {"_id": "$dev", "n": {"$sum": 1}, "ready": {"$max": "$ready"}, "claimed": {"$max": "$claimed"},
                    "days": {"$addToSet": "$day"}}}]):
        funnel["scanned"] += 1
        funnel["saw_answer"] += 1 if r["ready"] else 0
        funnel["hit_cap"] += 1 if r["n"] >= 3 else 0
        funnel["created_account"] += 1 if r["claimed"] else 0
        funnel["came_back"] += 1 if len(r["days"]) > 1 else 0  # escaneo sin cuenta en dos dias distintos o mas
    funnel["pro"] = await db.users.count_documents({"plan": "pro"})

    helped = {"yes": 0, "partly": 0, "no": 0}
    async for r in db.diagnoses.aggregate([
        {"$match": {"created_at": {"$gte": d30}, "feedback.helped": {"$in": list(helped)}}},
        {"$group": {"_id": "$feedback.helped", "n": {"$sum": 1}}}]):
        helped[r["_id"]] = r["n"]
    ready_30d = await db.diagnoses.count_documents({"created_at": {"$gte": d30}, "status": "ready"})
    ready_ids = [d["diagnosis_id"] async for d in db.diagnoses.find(
        {"created_at": {"$gte": d30}, "status": "ready", "user_id": {"$not": re.compile(r"^anon-")}}, {"_id": 0, "diagnosis_id": 1})]
    chats = len(await db.conversations.distinct("diagnosis.diagnosis_id", {"diagnosis.diagnosis_id": {"$in": ready_ids}})) if ready_ids else 0
    reqs = len(await db.service_requests.distinct("diagnosis_id", {"diagnosis_id": {"$in": ready_ids}})) if ready_ids else 0

    hours = [0] * 24  # por hora de Italia
    async for d in db.diagnoses.find({"created_at": {"$gte": d30}}, {"_id": 0, "created_at": 1}):
        try:
            hours[datetime.fromisoformat(d["created_at"]).astimezone(pro.ROME).hour] += 1
        except (ValueError, TypeError):
            pass
    langs = {r["_id"] or "?": r["n"] async for r in db.diagnoses.aggregate([
        {"$match": {"created_at": {"$gte": d30}}}, {"$group": {"_id": "$language", "n": {"$sum": 1}}}])}

    # Especialistas ahora: disponibles (membresia, sin pausa y en horario), en pausa y perfiles a medias.
    sp = {"total": 0, "available_now": 0, "paused": 0, "no_photos": 0, "not_verified": 0, "no_zone": 0}
    async for s in db.specialists.find({}, {"_id": 0, "membership_expires_at": 1, "paused": 1, "schedule": 1, "zone": 1,
                                            "portfolio": 1, "verification_status": 1}):
        sp["total"] += 1
        sp["available_now"] += 1 if pro.public_pro_fields(s)["available_now"] else 0
        sp["paused"] += 1 if s.get("paused") else 0
        sp["no_photos"] += 1 if len(s.get("portfolio") or []) < 3 else 0
        sp["not_verified"] += 1 if (s.get("verification_status") or "none") != "verified" else 0
        sp["no_zone"] += 1 if not geo.zone_point(s.get("zone")) else 0
    mins = [x["minutes"] async for x in db.response_times.find({"at": {"$gte": d7}}, {"_id": 0, "minutes": 1})]
    day_ago = iso(t - timedelta(hours=24))
    unanswered = await db.conversations.count_documents({"first_reply_at": {"$exists": False}, "last_message": {"$nin": ["", None]},
                                                         "updated_at": {"$gte": d30, "$lte": day_ago}})

    # Ingresos: estimacion mensual de las membresias pagadas con Stripe que siguen activas (la anual, repartida en 12).
    paid = {"monthly": 0, "yearly": 0}
    async for m in db.memberships.find({"source": "stripe", "expires_at": {"$gt": now_iso}}, {"_id": 0, "plan": 1}):
        if m.get("plan") in paid:
            paid[m["plan"]] += 1
    mrr = paid["monthly"] * membership.PLANS["monthly"]["amount"] + paid["yearly"] * membership.PLANS["yearly"]["amount"] / 12

    latest = await db.diagnoses.find({}, _ROW_FIELDS).sort("created_at", -1).to_list(8)
    blocked = {r["_id"].split(":")[0]: r["count"] async for r in db.usage.find({"_id": {"$regex": rf"^cap_(ip|anon|user):{today}$"}})}
    total_users = await db.users.count_documents({})
    push_users = await db.users.count_documents({"web_push_subs.0": {"$exists": True}})
    return {
        "funnel_30d": funnel,
        "feedback_30d": {**helped, "answered": sum(helped.values()), "ready": ready_30d},
        "after_30d": {"with_account": len(ready_ids), "chat": chats, "request": reqs},
        "hours_30d": hours,
        "languages_30d": langs,
        "specialists_now": sp,
        "response_7d": {"count": len(mins), "avg_min": round(sum(mins) / len(mins)) if mins else None,
                        "within_hour_pct": round(100 * sum(1 for m in mins if m <= 60) / len(mins)) if mins else None,
                        "unanswered_24h": unanswered},
        "revenue": {"mrr": round(mrr, 2), "paid_monthly": paid["monthly"], "paid_yearly": paid["yearly"],
                    "active_memberships": await db.memberships.count_documents({"expires_at": {"$gt": now_iso}}),
                    "ended_30d": await db.memberships.count_documents({"expires_at": {"$gte": d30, "$lte": now_iso}})},
        "push_users": push_users,
        "push_pct": round(100 * push_users / total_users) if total_users else 0,
        "blocked_today": {"ip": blocked.get("cap_ip", 0), "anon": blocked.get("cap_anon", 0), "user": blocked.get("cap_user", 0)},
        "latest": [_diag_row(d) for d in latest],
    }



# Pais por idioma del diagnostico (it=Italia, es=Espana, fr=Francia, pt=Portugal). Solo conteos agregados:
# ningun dato personal sale de aqui.
COUNTRY_BY_LANG = {"it": "IT", "es": "ES", "fr": "FR", "pt": "PT"}
WEEK_COUNTRIES = ("IT", "ES", "FR", "PT", "other")


def diagnoses_by_week_country(rows: list, today, weeks: int = 8) -> list:
    """Diagnosticos por semana (lunes a domingo) y pais, ultimas `weeks` semanas incluida la actual.
    rows: [{created_at: texto ISO, language}]. Devuelve [{week_start, total, by_country:{IT,ES,FR,PT,other}}]."""
    from datetime import date as _date
    monday = today - timedelta(days=today.weekday())
    starts = [monday - timedelta(weeks=weeks - 1 - i) for i in range(weeks)]
    buckets = {d.isoformat(): {c: 0 for c in WEEK_COUNTRIES} for d in starts}
    for r in rows:
        try:
            day = _date.fromisoformat(str(r.get("created_at") or "")[:10])
        except ValueError:
            continue
        key = (day - timedelta(days=day.weekday())).isoformat()
        if key in buckets:
            buckets[key][COUNTRY_BY_LANG.get(r.get("language"), "other")] += 1
    return [{"week_start": d.isoformat(), "total": sum(buckets[d.isoformat()].values()),
             "by_country": buckets[d.isoformat()]} for d in starts]


async def _diagnoses_by_week_country(t) -> list:
    since = _day(t - timedelta(weeks=8))
    rows = await db.diagnoses.find({"created_at": {"$gte": since}},
                                   {"_id": 0, "created_at": 1, "language": 1}).to_list(200000)
    return diagnoses_by_week_country(rows, t.date())

_ROW_FIELDS = {"_id": 0, "diagnosis_id": 1, "created_at": 1, "title_es": 1, "title_it": 1, "category": 1, "user_id": 1,
               "from_device": 1, "status": 1, "language": 1, "feedback.helped": 1, "error": 1, "user_note": 1, "reviewed_at": 1}


def failure_info(error: Optional[str]) -> dict:
    """Por que fallo un diagnostico y que hacer, en palabras sencillas. La causa sale del texto que guarda diagnosis.py."""
    e = error or ""
    if "interrump" in e or "interrotta" in e:
        return {"cause": "El servidor se reinició a mitad del análisis",
                "why": "Pasa sobre todo al publicar una versión nueva de la app. El servidor repite solo los escaneos cortados, pero este no se pudo recuperar.",
                "fix": ["Si coincide con una publicación, no hay nada que reparar: márcalo como revisado.",
                        "Si pasa sin haber publicado nada, abre Render y mira en «Events» por qué se reinició el servidor."]}
    if "mucha demanda" in e or "molto richiesto" in e:
        return {"cause": "Se acabó el tope diario de la IA",
                "why": "Grok y Gemini llegaron ese día al máximo de análisis permitidos. Se reinicia solo al día siguiente.",
                "fix": ["Mira en «Dinero e IA» cuánto se usó.",
                        "Si se repite, hay que subir el tope diario de la IA en Render."]}
    return {"cause": "La IA no respondió bien",
            "why": "Fallaron las dos IA (Grok y Gemini): estaban caídas, tardaron demasiado o devolvieron una respuesta ilegible.",
            "fix": ["Si es un caso suelto, márcalo como revisado.",
                    "Si hay varios seguidos, revisa el saldo y las claves de Grok y Gemini."]}


def _diag_row(d: dict) -> dict:
    """Una fila de la lista de diagnosticos del panel."""
    return {"diagnosis_id": d.get("diagnosis_id"), "created_at": d.get("created_at"),
            "title": d.get("title_it") or d.get("title_es") or "", "title_es": d.get("title_es") or "",
            "category": d.get("category"), "language": d.get("language"),
            "anon": str(d.get("user_id", "")).startswith("anon-"), "claimed": bool(d.get("from_device")),
            "status": d.get("status"), "helped": (d.get("feedback") or {}).get("helped"),
            "note": (d.get("user_note") or "")[:120], "reviewed": bool(d.get("reviewed_at")),
            "failure": failure_info(d.get("error")) if d.get("status") == "failed" else None}


DIAG_FILTERS = {
    "todos": {},
    "no_sirvio": {"feedback.helped": {"$in": ["no", "partly"]}},
    "fallidos": {"status": "failed"},
    "sin_casa": {"is_home_problem": False},
}


def improvement_hints(d: dict, chats: int, requests: int) -> list:
    """Pistas fijas (sin IA) de por que un diagnostico pudo salir mal y que se podria mejorar."""
    hints = []
    helped = (d.get("feedback") or {}).get("helped")
    note = (d.get("user_note") or "").strip()
    if d.get("status") == "failed":
        return []  # no hubo respuesta que mejorar: la causa y la solucion van en «failure»
    if d.get("status") == "processing":
        hints.append("Sigue analizándose. Si pasan más de 2 minutos, se marcará como fallido.")
    if d.get("is_home_problem") is False:
        hints.append("La IA no vio un problema de casa en la foto. Explicar mejor qué fotografiar antes de escanear.")
    if not d.get("image_path") and len(note) < 25:
        hints.append("Sin foto y con poco texto: es difícil acertar. Pedir una foto o una frase más larga.")
    if d.get("image_path") and not note and helped in ("no", "partly"):
        hints.append("Solo foto, sin texto. Una frase de la persona (qué pasa, desde cuándo, qué probó) habría ayudado.")
    if d.get("recommended_action") == "inspect":
        hints.append("La IA no pudo decidir con lo que vio (inspeccionar). Pedir otra foto más cerca o desde otro ángulo.")
    if helped in ("no", "partly") and not chats and not requests:
        hints.append("No le sirvió y no contactó a ningún técnico. Ofrecerle un especialista en ese momento.")
    if d.get("difficulty") == "expert" and d.get("status") == "ready" and not chats and not requests:
        hints.append("Necesitaba un técnico y no escribió a ninguno. Comprueba si hay especialistas en su zona y oficio.")
    if helped == "yes" and not hints:
        hints.append("Funcionó bien. Nada que mejorar aquí.")
    return hints


def _person(u: dict) -> dict:
    """Quien es una cuenta, para el panel: nombre, correo, de donde y como entro."""
    return {"user_id": u["user_id"], "name": u.get("name") or "", "email": u.get("email") or "",
            "role": "especialista" if u.get("role") == "specialist" else "cliente",
            "province": ((u.get("zone") or {}).get("province") or {}).get("name") or "",
            "via": "correo" if u.get("password_hash") else "Google", "referral": u.get("referido_por") or "",
            "origin": u.get("origen") or None,
            "created_at": u.get("created_at") or ""}


_PERSON_FIELDS = {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1, "zone.province.name": 1, "password_hash": 1,
                  "referido_por": 1, "origen": 1, "created_at": 1}


@router.get("/admin/users/new")
async def admin_new_users(days: int = 7, x_admin_token: Optional[str] = Header(None)):
    """Cuentas creadas en los ultimos dias (1 = hoy): quien es, de donde, como entro y si venia de escanear sin cuenta."""
    admin.require_admin(x_admin_token)
    days = max(1, min(days, 90))
    t = now().astimezone(pro.ROME)
    # Desde la medianoche de Italia, pasada a UTC (las fechas guardadas son UTC)
    since = iso((t - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc))
    users = await db.users.find({"created_at": {"$gte": since}}, _PERSON_FIELDS).sort("created_at", -1).to_list(200)
    ids = [u["user_id"] for u in users]
    scans: dict = {}
    from_scan: set = set()
    async for r in db.diagnoses.aggregate([{"$match": {"user_id": {"$in": ids}}},
                                           {"$group": {"_id": "$user_id", "n": {"$sum": 1},
                                                       "claimed": {"$max": {"$cond": [{"$ifNull": ["$from_device", False]}, 1, 0]}}}}]):
        scans[r["_id"]] = r["n"]
        if r["claimed"]:
            from_scan.add(r["_id"])
    return {"days": days, "items": [{**_person(u), "scans": scans.get(u["user_id"], 0), "from_scan": u["user_id"] in from_scan}
                                    for u in users]}


@router.get("/admin/users/{user_id}")
async def admin_user(user_id: str, x_admin_token: Optional[str] = Header(None)):
    """Ficha de una cuenta: quien es y sus escaneos."""
    admin.require_admin(x_admin_token)
    u = await db.users.find_one({"user_id": user_id}, _PERSON_FIELDS)
    if not u:
        raise HTTPException(404, "User not found")
    rows = await db.diagnoses.find({"user_id": user_id}, _ROW_FIELDS).sort("created_at", -1).to_list(50)
    days = await db.activity_days.count_documents({"user_id": user_id})
    return {**_person(u), "active_days": days, "diagnoses": [_diag_row(d) for d in rows]}


@router.get("/admin/diagnoses")
async def admin_diagnoses(f: str = "todos", limit: int = 20, x_admin_token: Optional[str] = Header(None)):
    """Ultimos diagnosticos para el panel, con filtro (todos, no_sirvio, fallidos, sin_casa)."""
    admin.require_admin(x_admin_token)
    q = DIAG_FILTERS.get(f, {})
    rows = await db.diagnoses.find(q, _ROW_FIELDS).sort("created_at", -1).to_list(max(1, min(limit, 100)))
    return {"items": [_diag_row(d) for d in rows]}


class ReviewedIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=100)


@router.post("/admin/diagnoses/reviewed")
async def admin_mark_reviewed(body: ReviewedIn, x_admin_token: Optional[str] = Header(None)):
    """Marca fallos como revisados: dejan de salir en «Necesita atención», pero siguen en la lista de fallidos."""
    admin.require_admin(x_admin_token)
    r = await db.diagnoses.update_many({"diagnosis_id": {"$in": body.ids}, "status": "failed", "reviewed_at": {"$exists": False}},
                                       {"$set": {"reviewed_at": iso(now())}})
    return {"reviewed": r.modified_count}


@router.get("/admin/diagnoses/{diagnosis_id}")
async def admin_diagnosis_report(diagnosis_id: str, x_admin_token: Optional[str] = Header(None)):
    """Ficha corta de un diagnostico: que pidio la persona, que respondio la IA, que paso despues y como mejorarlo."""
    admin.require_admin(x_admin_token)
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Diagnosis not found")
    chats = await db.conversations.count_documents({"diagnosis.diagnosis_id": diagnosis_id})
    requests = await db.service_requests.count_documents({"diagnosis_id": diagnosis_id})
    followups = [f["stage"] async for f in db.followups.find({"diagnosis_id": diagnosis_id}, {"_id": 0, "stage": 1})]
    fb = d.get("feedback") or {}
    owner = None
    if not str(d.get("user_id", "")).startswith("anon-"):
        u = await db.users.find_one({"user_id": d["user_id"]}, _PERSON_FIELDS)
        owner = _person(u) if u else None
    return {**_diag_row(d), "owner": owner,
            "user_note": d.get("user_note") or "", "has_photo": bool(d.get("image_path")),
            "object": d.get("object") or "", "observed": d.get("observed") or "", "description": d.get("description") or "",
            "recommended_action": d.get("recommended_action"), "action_reason": d.get("action_reason") or "",
            "difficulty": d.get("difficulty"), "urgent": bool(d.get("urgent")), "is_home_problem": d.get("is_home_problem"),
            "steps": len(d.get("steps") or []), "materials": len(d.get("materials") or []),
            "error": d.get("error") or "", "error_detail": d.get("error_detail") or "", "feedback_at": fb.get("at"),
            "followups": followups, "chats": chats, "requests": requests,
            "hints": improvement_hints(d, chats, requests)}


@router.get("/admin/diagnoses/{diagnosis_id}/photo")
async def admin_diagnosis_photo(diagnosis_id: str, x_admin_token: Optional[str] = Header(None)):
    """La foto del diagnostico, solo para el panel (cabecera X-Admin-Token)."""
    admin.require_admin(x_admin_token)
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0, "image_path": 1})
    if not d or not d.get("image_path"):
        raise HTTPException(404, "No photo")
    try:
        data, ct = await run_in_threadpool(storage.get_object, d["image_path"])
    except Exception:
        raise HTTPException(404, "No photo")
    return Response(content=data, media_type=ct if (ct or "").startswith("image/") else "image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/admin/specialists")
async def admin_specialists(x_admin_token: Optional[str] = Header(None)):
    """Lista de especialistas inscritos (los mas nuevos primero) para el panel. Sin fotos ni documentos."""
    admin.require_admin(x_admin_token)
    items = await db.specialists.find({}, {"_id": 0, "specialist_id": 1, "user_id": 1, "name": 1, "categories": 1,
                                           "phone": 1, "verification_status": 1, "membership_expires_at": 1,
                                           "created_at": 1}) \
        .sort("created_at", -1).to_list(500)
    emails = {u["user_id"]: u.get("email") async for u in db.users.find(
        {"user_id": {"$in": [it["user_id"] for it in items]}}, {"_id": 0, "user_id": 1, "email": 1})}
    now_iso = now().isoformat()
    return [{"specialist_id": it["specialist_id"], "name": it.get("name") or "", "categories": it.get("categories") or [],
             "phone": it.get("phone") or "", "email": emails.get(it["user_id"]) or "",
             "verification_status": it.get("verification_status") or "none",
             "membership_active": (it.get("membership_expires_at") or "") > now_iso,
             "created_at": it.get("created_at") or ""} for it in items]


@router.get("/admin/stats")
async def admin_stats(days: int = 30, x_admin_token: Optional[str] = Header(None)):
    """Numeros de la app para el panel /admin. Solo con la clave de administrador (cabecera X-Admin-Token)."""
    admin.require_admin(x_admin_token)
    days = max(7, min(days, 90))
    t = now()
    today = _day(t)
    since = _day(t - timedelta(days=days - 1))
    d7 = _day(t - timedelta(days=6))
    d30 = _day(t - timedelta(days=29))
    now_iso = t.isoformat()

    new_users = await _per_day("users", since)
    diagnoses = await _per_day("diagnoses", since)
    requests_day = await _per_day("service_requests", since)
    active = {r["_id"]: r["n"] async for r in db.activity_days.aggregate([
        {"$match": {"day": {"$gte": since}}}, {"$group": {"_id": "$day", "n": {"$sum": 1}}}])}
    usage = {r["_id"]: r["count"] async for r in db.usage.find({"_id": {"$regex": r"^(xai|gemini):"}})}
    anon = await _anon_people(since)

    series = []
    for i in range(days):
        day = _day(t - timedelta(days=days - 1 - i))
        series.append({"day": day, "new_users": new_users.get(day, 0), "active_users": active.get(day, 0),
                       "anon_users": anon.get(day, 0),
                       "diagnoses": diagnoses.get(day, 0), "requests": requests_day.get(day, 0),
                       "ai_grok": usage.get(f"xai:{day}", 0), "ai_gemini": usage.get(f"gemini:{day}", 0)})

    def total(key: str, since_day: str) -> int:
        return sum(s[key] for s in series if s["day"] >= since_day)

    top = [{"category": r["_id"], "count": r["n"]} async for r in db.diagnoses.aggregate([
        {"$match": {"created_at": {"$gte": d30}, "category": {"$nin": [None, ""]}}},
        {"$group": {"_id": "$category", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}, {"$limit": 6}])]

    yesterday = _day(t - timedelta(days=1))
    dash = await _dash(t, today, d7, d30)
    return {
        "generated_at": now_iso,
        "days": days,
        "users": {
            "total": await _count("users"),
            "specialists": await _count("users", {"role": "specialist"}),
            "new_today": new_users.get(today, 0),
            "new_7d": total("new_users", d7),
            "new_30d": await _count("users", {"created_at": {"$gte": d30}}),
            "active_today": active.get(today, 0),
            "active_7d": len(await db.activity_days.distinct("user_id", {"day": {"$gte": d7}})),
            "active_30d": len(await db.activity_days.distinct("user_id", {"day": {"$gte": d30}})),
            "active_yesterday": active.get(yesterday, 0),
            "anon_today": anon.get(today, 0),
            "anon_yesterday": anon.get(yesterday, 0),
        },
        "diagnoses": {
            "total": await _count("diagnoses"),
            "today": diagnoses.get(today, 0),
            "last_7d": total("diagnoses", d7),
            "yesterday": diagnoses.get(yesterday, 0),
            "failed_7d": await _count("diagnoses", {"status": "failed", "created_at": {"$gte": d7},
                                                    "reviewed_at": {"$exists": False}}),
            "by_week_country": await _diagnoses_by_week_country(t),
            "top_categories_30d": top,
        },
        "ai": {
            "primary": "grok" if ai.xai_configured() else "gemini",
            "grok_today": usage.get(f"xai:{today}", 0),
            "gemini_today": usage.get(f"gemini:{today}", 0),
            "grok_daily_cap": ai.DAILY_CAPS["xai"],
            "gemini_daily_cap": ai.DAILY_CAPS["gemini"],
        },
        "specialists": {
            "total": await _count("specialists"),
            "active_membership": await _count("specialists", {"membership_expires_at": {"$gt": now_iso}}),
            "verified": await _count("specialists", {"verification_status": "verified"}),
            "in_review": await _count("specialists", {"verification_status": "in_review"}),
            # Gratis hasta el primer cliente: cuantos siguen esperando y cuantos ya recibieron uno
            "waiting_first_client": await _count("memberships", {"promo": "primer_cliente",
                                                                 "promo_cliente_en": {"$exists": False},
                                                                 "expires_at": {"$gt": now_iso}}),
            "got_first_client": await _count("memberships", {"promo": "primer_cliente",
                                                             "promo_cliente_en": {"$exists": True}}),
        },
        "marketplace": {
            "requests_total": await _count("service_requests"),
            "requests_open": await _count("service_requests", {"status": "open"}),
            "requests_30d": await _count("service_requests", {"created_at": {"$gte": d30}}),
            "quotes_30d": await _count("quotes", {"created_at": {"$gte": d30}}),
            "quotes_accepted_30d": await _count("quotes", {"status": "accepted", "created_at": {"$gte": d30}}),
            "conversations_total": await _count("conversations"),
            "conversations_30d": await _count("conversations", {"created_at": {"$gte": d30}}),
        },
        "stores": {
            "on_map": await _count("stores", {"status": "approved"}),
            "pending": await _count("stores", {"status": {"$in": ["email_pending", "checking", "in_review"]}}),
        },
        "geo": await _geo(d30, today),
        "dash": dash,
        "series": series,
    }
