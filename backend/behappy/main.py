import os
import asyncio
from contextlib import asynccontextmanager
import sentry_sdk
from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from . import admin, ai, anuncios, app_feedback, app_reviews, auth, chat, diagnosis, files, geo, marketplace, membership, moderation, notices, pro, specialists, stats, storage, stores, web, web_push
from .core import CATEGORIES, client, db, logger, spawn
from . import camino, cliente_pro, codigo, guias, informe_pdf, pedidos, redes, seguimiento, waitlist

# Sentry: sin SENTRY_DSN no hace nada (en local y en tests). Se configura en Render.
_sentry_dsn = os.environ.get("SENTRY_DSN", "").strip()
if _sentry_dsn:
    sentry_sdk.init(
        dsn=_sentry_dsn,
        environment=os.environ.get("SENTRY_ENVIRONMENT", "production"),
        release=os.environ.get("SENTRY_RELEASE") or None,
        traces_sample_rate=float(os.environ.get("SENTRY_TRACES_SAMPLE_RATE", "0.1")),
        send_default_pii=False,
    )


async def _migraciones():
    """Migraciones de una sola vez (ver behappy/migraciones.py). Un fallo aqui no tumba el servidor."""
    try:
        from . import migraciones
        await migraciones.limpieza_arranque()
        await migraciones.migrar_primer_trabajo()
    except Exception as e:
        logger.warning("MIGRACION fallo: %s", e)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await _startup()
    seguimiento_task = asyncio.create_task(seguimiento.loop())
    spawn(_migraciones())
    resume_task = asyncio.create_task(diagnosis.resume_after_start())
    yield
    seguimiento_task.cancel()
    resume_task.cancel()
    try:
        await diagnosis.hand_over()  # los escaneos a medias terminan aqui o los repite el servidor nuevo
    except Exception as e:
        logger.warning("al apagar, escaneos sin soltar: %s", e)
    client.close()


app = FastAPI(lifespan=lifespan)


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


async def _startup():
    if os.environ.get("RENDER") and not os.environ.get("WEB_PROXY_KEY"):
        logger.critical("Falta WEB_PROXY_KEY: los pagos y altas de la web (require_web) rechazan todas las peticiones")
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.user_sessions.create_index("session_token", unique=True)
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.specialists.create_index("specialist_id", unique=True)
    await db.messages.create_index("conversation_id")
    await db.files.create_index("storage_path")
    await db.reviews.create_index([("specialist_id", 1), ("user_id", 1)], unique=True)
    await db.conversations.create_index([("client_id", 1), ("specialist_id", 1)], unique=True)
    await db.payment_transactions.create_index("session_id", unique=True)
    await db.auth_sessions.create_index("jti", unique=True)
    await db.password_resets.create_index("user_id", unique=True)
    await db.password_resets.create_index("email")
    await db.password_resets.create_index("expires_at", expireAfterSeconds=0)
    await db.auth_sessions.create_index("user_id")
    await db.auth_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.stores.create_index("store_id", unique=True)
    await db.profile_views.create_index([("specialist_id", 1), ("viewer_id", 1), ("day", 1)], unique=True)
    await db.profile_views.create_index([("specialist_id", 1), ("at", 1)])
    await db.response_times.create_index([("specialist_id", 1), ("at", -1)])
    await db.push_quota.create_index([("specialist_id", 1), ("day", 1)], unique=True)
    await db.waitlist.create_index([("user_id", 1), ("province_code", 1)], unique=True)
    await db.waitlist.create_index("province_code")
    await db.guides.create_index("diagnosis_id", unique=True)  # guias Pro con fotos (guias.py)
    await db.img_bank.create_index("img_id", unique=True)
    await db.img_bank.create_index([("category", 1), ("created_at", -1)])
    await db.img_bank.create_index("seed_file", unique=True, sparse=True)
    spawn(guias.seed_bank())  # fotos de backend/banco_inicial (solo las que falten)
    await db.followups.create_index([("diagnosis_id", 1), ("stage", 1)], unique=True)
    await db.stripe_events.create_index("id", unique=True)
    await db.app_reviews.create_index("user_id", unique=True)
    await db.app_feedback.create_index("user_id", unique=True)
    await db.app_reviews.create_index([("hidden", 1), ("created_at", -1)])
    await db.web_login_codes.create_index("email", unique=True)
    await db.app_login_codes.create_index("email", unique=True)
    await db.app_login_codes.create_index("expires_at", expireAfterSeconds=0)
    await db.users.create_index("stripe_customer_id", sparse=True)
    spawn(web.ensure_stripe_webhook())
    await db.stores.create_index([("location", "2dsphere")])
    await db.specialists.create_index("zone.province.code")
    await db.specialists.create_index([("zone.lat", 1), ("zone.lng", 1)])  # filtro por zona (ver geo.bbox)
    await db.activity_days.create_index("day")
    await db.path_days.create_index("day")
    await db.activity_days.create_index("at", expireAfterSeconds=400 * 86400)  # panel admin: 400 dias
    await db.stores.create_index([("cap", 1), ("address_norm", 1)])
    await db.admin_pedidos.create_index("caduca", expireAfterSeconds=0)  # textos de otras personas: no se guardan siempre
    await db.admin_pedidos.create_index([("estado", 1), ("encontrado", -1)])
    try:
        await db[membership.PREREG].create_index("email", unique=True, name="email_unico")
    except Exception as e:
        logger.warning("indice de pre-registro: %s", e)
    try:
        storage.init_storage()
    except Exception as e:
        logger.error("Storage init failed: %s", e)


app.include_router(ai.router)
app.include_router(auth.router)
app.include_router(codigo.router)
app.include_router(files.router)
app.include_router(diagnosis.router)
app.include_router(specialists.router)
app.include_router(moderation.router)
app.include_router(admin.router)
app.include_router(chat.router)
app.include_router(marketplace.router)
app.include_router(membership.router)
app.include_router(stores.router)
app.include_router(web_push.router)
app.include_router(geo.router)
app.include_router(pro.router)
app.include_router(web.router)
app.include_router(cliente_pro.router)
app.include_router(informe_pdf.router)
app.include_router(guias.router)
app.include_router(app_reviews.router)
app.include_router(app_feedback.router)
app.include_router(stats.router)
app.include_router(notices.router)
app.include_router(anuncios.router)
app.include_router(redes.router)
app.include_router(pedidos.router)
app.include_router(waitlist.router)
app.include_router(seguimiento.router)
app.include_router(camino.router)

_cors = [o.strip() for o in os.environ.get("CORS_ORIGINS", "https://www.be-happyapp.com").split(",") if o.strip()]
# The installable web app calls the server directly (through Cloudflare), so each visitor keeps their own IP for the
# per-IP limits; going through the Vercel proxy would put every web user behind the same address.
if "https://app.be-happyapp.com" not in _cors:
    _cors.append("https://app.be-happyapp.com")
app.add_middleware(CORSMiddleware, allow_credentials=False, allow_origins=_cors, allow_methods=["*"], allow_headers=["*"])

