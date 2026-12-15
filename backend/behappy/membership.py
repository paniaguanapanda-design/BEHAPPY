"""Membresia de especialistas, mes gratis y pre-registro (el cobro va por Stripe en la web: ver web.py)."""
import asyncio
import os
from fastapi import HTTPException, Request, APIRouter
from typing import Optional
from datetime import datetime, timezone, timedelta
from pymongo import ReturnDocument
from .core import db, iso, logger, new_id, now, spawn
from .security import current_user


router = APIRouter(prefix="/api")


# ---------------- Membership (Stripe) ----------------
PLANS = {"monthly": {"amount": 19.99, "days": 30}, "yearly": {"amount": 199.99, "days": 365}}


async def activate_membership(user_id: str, plan: str, source: str, expires_at: Optional[datetime] = None,
                              promo: Optional[str] = None):
    """promo="primer_cliente" marks the free period that lasts until the first client writes; any other activation
    (a payment, admin) clears that mark."""
    current = await db.memberships.find_one({"user_id": user_id}, {"_id": 0})
    if expires_at is None:
        base = now()
        if current and current.get("expires_at") and current["expires_at"] > iso(base):
            base = datetime.fromisoformat(current["expires_at"])
        expires_at = base + timedelta(days=PLANS[plan]["days"])
    exp = iso(expires_at)
    update = {"$set": {"user_id": user_id, "plan": plan, "source": source, "expires_at": exp, "updated_at": iso(now())}}
    if promo:
        update["$set"].update({"promo": promo, "promo_desde": iso(now())})
        update["$unset"] = {"promo_cliente_en": "", "clientes_chat": "", "promo_motivo": ""}
    else:
        update["$unset"] = {"promo": "", "promo_desde": "", "promo_cliente_en": "", "clientes_chat": "",
                            "promo_motivo": ""}
    await db.memberships.update_one({"user_id": user_id}, update, upsert=True)
    await db.specialists.update_one({"user_id": user_id}, {"$set": {"membership_expires_at": exp, "membership_plan": plan}})
    return exp


# ---------------- Gratis hasta el primer trabajo o 3 clientes (Daniel, 3/12/2026) ----------------
# Un especialista nuevo no paga nada hasta que se cumpla lo primero de esto:
#   - responde a 3 clientes distintos por el chat (no cuenta quien escribe y no recibe respuesta), o
#   - un cliente confirma un trabajo hecho con el y pasan 48 h sin objeción.
# Entonces tiene PRIMER_CLIENTE_AVISO_DIAS para activar la membresía; después sigue el cobro normal.
# Si nada de eso llega, el periodo gratis se corta como máximo a los PRIMER_CLIENTE_TOPE_DIAS desde el registro.
PROMO_PRIMER_CLIENTE = os.environ.get("PROMO_PRIMER_CLIENTE", "true").strip().lower() != "false"
PRIMER_CLIENTE_TOPE_DIAS = int(os.environ.get("PRIMER_CLIENTE_TOPE_DIAS", "365"))
CLIENTES_PARA_COBRAR = int(os.environ.get("CLIENTES_PARA_COBRAR", "3"))
PRIMER_CLIENTE_AVISO_DIAS = int(os.environ.get("PRIMER_CLIENTE_AVISO_DIAS", "7"))


async def grant_free_period(user_id: str, source: str, extend_current: bool = True) -> str:
    """Periodo gratis de un especialista nuevo: hasta el disparador (tope PRIMER_CLIENTE_TOPE_DIAS) o, con la promo
    apagada, 30 dias como antes."""
    current = await db.memberships.find_one({"user_id": user_id}, {"_id": 0}) or {}
    if (PROMO_PRIMER_CLIENTE and current.get("promo") == "primer_cliente" and not current.get("promo_cliente_en")
            and (current.get("expires_at") or "") > iso(now())):
        return current["expires_at"]  # ya espera el disparador: dos promos no se suman
    base = now()
    active = bool(current.get("expires_at") and current["expires_at"] > iso(base))
    if extend_current and active:
        base = datetime.fromisoformat(current["expires_at"])
    plan = current.get("plan") or "monthly"
    # Con una membresia activa (por ejemplo pagada) se suman 30 dias como antes: la marca de la promo le acortaria lo pagado.
    if PROMO_PRIMER_CLIENTE and not (extend_current and active):
        return await activate_membership(user_id, plan, source, base + timedelta(days=PRIMER_CLIENTE_TOPE_DIAS),
                                         promo="primer_cliente")
    return await activate_membership(user_id, plan, source, base + timedelta(days=30))


async def on_chat_client(specialist_user_id: str, client_id: str) -> bool:
    """El especialista responde por primera vez a este cliente (ver pro.after_message). Con CLIENTES_PARA_COBRAR clientes
    distintos cuenta como cumplido el disparador. Devuelve True si esta llamada lo cumplió."""
    try:
        m = await db.memberships.find_one_and_update(
            {"user_id": specialist_user_id, "promo": "primer_cliente", "promo_cliente_en": {"$exists": False},
             "expires_at": {"$gt": iso(now())}},
            {"$addToSet": {"clientes_chat": client_id}}, return_document=ReturnDocument.AFTER)
        if not m or len(m.get("clientes_chat") or []) < CLIENTES_PARA_COBRAR:
            return False
        return await cobro_proximo(specialist_user_id, f"{CLIENTES_PARA_COBRAR} clientes en el chat")
    except Exception as e:
        logger.warning("disparador por chat no aplicado a %s: %s", specialist_user_id, e)
        return False


async def on_trabajo_confirmado(specialist_user_id: str) -> bool:
    """Un trabajo confirmado por el cliente (y sin objecion en 48 h) cumple el disparador."""
    return await cobro_proximo(specialist_user_id, "trabajo confirmado")


ABBONAMENTO_URL = {"it": "https://be-happyapp.com/abbonamento", "es": "https://be-happyapp.com/es/abbonamento",
                   "fr": "https://be-happyapp.com/fr/abbonamento", "pt": "https://be-happyapp.com/pt/abbonamento", "en": "https://be-happyapp.com/en/abbonamento"}


def cobro_email(name: str, fecha: str, lang: Optional[str]) -> tuple:
    """Correo «tu periodo gratis termina»: en el idioma del especialista (italiano por defecto) y con el enlace a la
    pagina de pago que existe en la web (/abbonamento; /es/abbonamento en español)."""
    from .mail import _esc
    lang = lang if lang in ABBONAMENTO_URL else "it"
    url = ABBONAMENTO_URL[lang]
    show = url.removeprefix("https://")
    if lang == "fr":
        subject = f"BE HAPPY : votre période gratuite se termine le {fecha}"
        lines = (f"Bonjour {name} : vous avez reçu vos premiers clients.",
                 f"Votre période gratuite se termine le {fecha}. Pour continuer à recevoir des messages, activez l'abonnement sur")
    elif lang == "pt":
        subject = f"BE HAPPY: o seu período grátis termina a {fecha}"
        lines = (f"Olá {name}: já tem os seus primeiros clientes.",
                 f"O seu período grátis termina a {fecha}. Para continuar a receber mensagens, ative a subscrição em")
    elif lang == "en":
        subject = f"BE HAPPY: your free period ends on {fecha}"
        lines = (f"Hello {name}: you have received your first clients.",
                 f"Your free period ends on {fecha}. To keep receiving messages, activate the subscription at")
    elif lang == "es":
        subject = f"BE HAPPY: tu periodo gratis termina el {fecha}"
        lines = (f"Hola {name}: ya tienes tus primeros clientes.",
                 f"Tu periodo gratis termina el {fecha}. Para seguir recibiendo mensajes, activa la membresía en")
    else:
        subject = f"BE HAPPY: il tuo periodo gratuito termina il {fecha}"
        lines = (f"Ciao {name}: hai ricevuto i tuoi primi clienti.",
                 f"Il periodo gratuito termina il {fecha}. Per continuare a ricevere messaggi, attiva l'abbonamento su")
    text = f"{lines[0]} {lines[1]} {show}."
    html = (f"<p>{_esc(lines[0])}</p><p>{_esc(lines[1]).replace(_esc(fecha), f'<b>{_esc(fecha)}</b>', 1)} "
            f"<a href=\"{url}\">{show}</a>.</p>")
    return subject, text, html


async def cobro_proximo(specialist_user_id: str, motivo: str) -> bool:
    """El disparador se cumplio: el periodo gratis acaba en PRIMER_CLIENTE_AVISO_DIAS y se avisa. Solo una vez."""
    try:
        claimed = await db.memberships.find_one_and_update(
            {"user_id": specialist_user_id, "promo": "primer_cliente", "promo_cliente_en": {"$exists": False}},
            {"$set": {"promo_cliente_en": iso(now()), "promo_motivo": motivo,
                      "expires_at": iso(now() + timedelta(days=PRIMER_CLIENTE_AVISO_DIAS)), "updated_at": iso(now())}},
            return_document=ReturnDocument.AFTER)
        if not claimed:
            return False
        exp = claimed["expires_at"]
        await db.specialists.update_one({"user_id": specialist_user_id}, {"$set": {"membership_expires_at": exp}})
        from . import push, mail  # aqui dentro para no crear un import circular
        fecha = datetime.fromisoformat(exp).strftime("%d/%m/%Y")
        await push.send_push(specialist_user_id,
                             {"it": "Hai ricevuto i primi clienti! 🎉", "es": "¡Ya tienes tus primeros clientes! 🎉",
                              "fr": "Vous avez vos premiers clients ! 🎉", "pt": "Já tem os primeiros clientes! 🎉", "en": "You have your first clients! 🎉"},
                             {"it": f"Il periodo gratuito termina il {fecha}. Attiva l'abbonamento dal sito.",
                              "es": f"Tu periodo gratis termina el {fecha}. Activa la membresía desde el sitio.",
                              "fr": f"Votre période gratuite se termine le {fecha}. Activez l'abonnement depuis le site.",
                              "pt": f"O seu período grátis termina a {fecha}. Ative a subscrição a partir do site.",
                              "en": f"Your free period ends on {fecha}. Activate the subscription from the website."},
                             {"type": "membership"})
        user = await db.users.find_one({"user_id": specialist_user_id}, {"_id": 0, "email": 1, "name": 1, "lang": 1})
        if user and user.get("email"):
            subject, text, html = cobro_email(user.get("name") or "", fecha, user.get("lang"))
            spawn(mail.send_email(user["email"], subject, text, html))
        logger.info("Primer disparo (%s) para %s: gratis hasta %s", motivo, specialist_user_id, exp)
        return True
    except Exception as e:
        logger.warning("cobro_proximo no aplicado a %s: %s", specialist_user_id, e)
        return False


async def membership_payload(user_id: str) -> dict:
    m = await db.memberships.find_one({"user_id": user_id}, {"_id": 0}) or {}
    if not m.get("expires_at"):
        s = await db.specialists.find_one({"user_id": user_id}, {"_id": 0, "membership_expires_at": 1, "membership_plan": 1}) or {}
        if s.get("membership_expires_at"):
            m = {"expires_at": s["membership_expires_at"], "plan": s.get("membership_plan"), "source": "admin"}
    exp = m.get("expires_at")
    active = bool(exp and exp > iso(now()))
    waiting = active and m.get("promo") == "primer_cliente" and not m.get("promo_cliente_en")
    return {"active": active, "plan": m.get("plan"), "source": m.get("source"), "expires_at": exp,
            # True: gratis hasta el trabajo confirmado o 3 clientes en el chat (expires_at es solo el tope)
            "waiting_first_client": waiting,
            "clientes_chat": len(m.get("clientes_chat") or []), "clientes_para_cobrar": CLIENTES_PARA_COBRAR,
            "plans": {k: v["amount"] for k, v in PLANS.items()}, "currency": "EUR"}


# ---------------- Registro desde la web ----------------
PROMO_WEB = os.environ.get("PROMO_MES_GRATIS_WEB", "true").strip().lower() != "false"


def client_kind(request: Request) -> str:
    """Solo acepta como web las peticiones firmadas por el proxy de confianza."""
    kind = (request.headers.get("x-behappy-client") or "").strip().lower()
    if kind != "web":
        return kind
    import hmac
    key = os.environ.get("WEB_PROXY_KEY", "")
    supplied = request.headers.get("x-behappy-proxy-key", "")
    return "web" if key and hmac.compare_digest(supplied, key) else ""


async def start_web_promo(user: dict, request: Request) -> None:
    """Quien se registro como especialista en la web empieza su mes gratis al entrar por primera vez en la app."""
    try:
        if client_kind(request) != "app" or not user.get("specialist_id"):
            return
        claimed = await db.users.find_one_and_update({"user_id": user["user_id"], "promo_mes_gratis": "pendiente"},
                                                     {"$set": {"promo_mes_gratis": "aplicada", "promo_aplicada_en": iso(now())}})
        if not claimed:
            await grant_welcome_month(user)
            return
        await grant_free_period(user["user_id"], "registro_web")
        logger.info("Periodo gratis de registro web aplicado a %s", user["user_id"])
    except Exception as e:
        logger.warning("mes gratis web no aplicado a %s: %s", user.get("user_id"), e)


async def grant_welcome_month(user: dict) -> None:
    """Every new specialist gets one free month, also those who sign up straight from the app (before, only web
    sign-ups and pre-registered emails did). Once per user; skipped if they ever had a membership (paid, pre-registro
    or web promo). Existing specialists without one get it the next time they open the app."""
    if not PROMO_WEB or await db.memberships.find_one({"user_id": user["user_id"]}, {"_id": 1}):
        return
    claimed = await db.users.find_one_and_update(
        {"user_id": user["user_id"], "promo_mes_gratis": {"$exists": False}},
        {"$set": {"promo_mes_gratis": "aplicada", "promo_aplicada_en": iso(now()), "promo_origen": "bienvenida"}})
    if not claimed:
        return
    await grant_free_period(user["user_id"], "bienvenida", extend_current=False)
    logger.info("Periodo gratis de bienvenida aplicado a %s", user["user_id"])


# ---------------- Pre-registro desde la web ----------------
# La web www.be-happyapp.com guarda los pre-registros en esta coleccion (misma base de datos).
PREREG = "preregistro_especialistas"
PREREG_FREE_DAYS = 30
# Especialidad elegida en la web -> oficio de la app (y sub-oficio si aplica)
PREREG_TRADES = {"idraulica": ("plumbing", None), "elettricita": ("electrical", None), "climatizzazione": ("hvac", None),
                 "muratura": ("masonry", None), "pittura": ("masonry", "pintura"),
                 "falegnameria": ("carpentry", None), "serrature": ("carpentry", "cerrajeria")}


async def claim_prereg_free_month(user: dict) -> bool:
    """Si el email del usuario se pre-registro en la web, le da 1 mes gratis (una sola vez).
    Solo se llama cuando el usuario ya tiene perfil de especialista."""
    email = (user.get("email") or "").strip().lower()
    if not email:
        return False
    pre = await db[PREREG].find_one_and_update(
        {"email": email, "promo.estado": "reservada"},
        {"$set": {"promo.estado": "aplicada", "promo.aplicadaEn": now(), "estado": "activado",
                  "user_id": user["user_id"], "actualizadoEn": now()}})
    if not pre:
        return False
    await grant_free_period(user["user_id"], "preregistro")
    logger.info("Periodo gratis de pre-registro aplicado a %s", user["user_id"])
    return True


async def create_profile_from_prereg(user: dict) -> None:
    """Cuenta nueva con email verificado (Google): si se pre-registro en la web, crea su perfil de
    especialista con esos datos y aplica el mes gratis. Con email sin verificar no se rellenan datos
    para no mostrar el telefono de otra persona a quien use su email."""
    email = (user.get("email") or "").strip().lower()
    pre = await db[PREREG].find_one({"email": email, "promo.estado": "reservada"}, {"_id": 0})
    if not pre or await db.specialists.find_one({"user_id": user["user_id"]}, {"_id": 1}):
        return
    trade = PREREG_TRADES.get(pre.get("especialidad"))
    if not trade:
        return  # especialidad sin equivalente en la app: el mes gratis se aplica cuando cree su perfil
    cat, sub = trade
    phone = str(pre.get("telefono") or "")[:30]
    if not phone:
        return
    sid = new_id("spec")
    await db.specialists.insert_one({"specialist_id": sid, "user_id": user["user_id"],
                                     "name": str(pre.get("nombre") or user.get("name") or "")[:100],
                                     "categories": [cat], "subtrades": [sub] if sub else [], "bio": "",
                                     "phone": phone, "whatsapp": phone, "portfolio": [], "verified": False,
                                     "verification_status": "none", "rating_avg": 0.0, "reviews_count": 0,
                                     "created_at": iso(now()), "origen": "preregistro"})
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"role": "specialist", "specialist_id": sid}})
    user["role"], user["specialist_id"] = "specialist", sid
    await claim_prereg_free_month(user)


async def apply_prereg(user: dict) -> None:
    """Nunca bloquea el login/registro si algo falla aqui."""
    try:
        if user.get("specialist_id"):
            await claim_prereg_free_month(user)
    except Exception as e:
        logger.warning("pre-registro no aplicado a %s: %s", user.get("user_id"), e)


@router.get("/membership/me")
async def membership_me(request: Request):
    user = await current_user(request)
    return await membership_payload(user["user_id"])
