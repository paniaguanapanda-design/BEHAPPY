"""Migraciones de datos que corren una vez al arrancar el servidor, controladas por variables de entorno.

Sirven en el plan gratis de Render, que no tiene consola: se cambia la variable en Render, el servidor se reinicia y
la migracion corre sola.

MIGRACION_PRIMER_TRABAJO (Daniel, 3/12/2026):
  - sin valor: no hace nada;
  - «listar»: escribe en los logs a quien se le aplicaria, sin cambiar nada;
  - «aplicar»: pasa a «gratis hasta el primer trabajo o 3 clientes» a los especialistas que no pagan y que tienen menos
    de 3 clientes en el chat. Corre una sola vez (queda una marca en la coleccion `migraciones`).
"""
import os

from pymongo.errors import DuplicateKeyError

from . import membership
from .core import db, iso, logger, now

PAGADO = {"stripe", "revenuecat", "stripe_web"}
CLAVE_PRIMER_TRABAJO = "primer_trabajo_3_clientes"
CLAVE_LIMPIEZA = "limpieza_arranque_v1"


async def limpieza_arranque() -> bool:
    """Limpieza de datos antiguos que antes corria en CADA arranque del servidor (y en Render gratis eso es cada vez que
    despierta, alargando el despertar). Ahora se hace una sola vez y queda una marca en la coleccion `migraciones`.
    Devuelve True si esta llamada la ejecuto."""
    from .core import CATEGORIES
    try:
        await db.migraciones.insert_one({"_id": CLAVE_LIMPIEZA, "estado": "en_curso", "inicio": iso(now())})
    except DuplicateKeyError:
        return False  # ya se hizo (o la esta haciendo otra instancia)
    try:
        # El numero de documento ya no se guarda (la revision se hace con la foto).
        await db.specialists.update_many({"document_number": {"$exists": True}}, {"$unset": {"document_number": ""}})
        # De un solo oficio a una lista de oficios (solo los 5 que admite la app).
        async for s in db.specialists.find({"categories": {"$exists": False}}, {"_id": 0, "specialist_id": 1, "category": 1}):
            cats = [s["category"]] if s.get("category") in CATEGORIES else []
            await db.specialists.update_one({"specialist_id": s["specialist_id"]}, {"$set": {"categories": cats}})
        await db.specialists.update_many({"categories": "appliances"}, {"$pull": {"categories": "appliances"}})
        # Verificados sin que nadie los revisara (antiguo auto-aprobado): vuelven a revision manual.
        await db.specialists.update_many({"verification_status": "verified", "verified_by": {"$exists": False}},
                                         {"$set": {"verification_status": "in_review", "verified": False}})
        # Campos que ya no existen en el perfil.
        await db.specialists.update_many({}, {"$unset": {"city": "", "years_experience": "", "hourly_rate": "",
                                                         "recommend_count": "", "category": ""}})
    except Exception:
        await db.migraciones.delete_one({"_id": CLAVE_LIMPIEZA, "estado": "en_curso"})  # se reintenta en el proximo arranque
        raise
    await db.migraciones.update_one({"_id": CLAVE_LIMPIEZA}, {"$set": {"estado": "aplicada", "fin": iso(now())}})
    logger.info("MIGRACION %s aplicada", CLAVE_LIMPIEZA)
    return True


async def candidatos_primer_trabajo() -> list:
    """Especialistas que no pagan, no estan ya esperando el disparador y tienen menos de 3 clientes en el chat.
    Devuelve (especialista, membresia, clientes que ya le escribieron)."""
    out = []
    async for s in db.specialists.find({}, {"_id": 0, "user_id": 1, "specialist_id": 1, "name": 1,
                                            "membership_expires_at": 1}):
        m = await db.memberships.find_one({"user_id": s["user_id"]}, {"_id": 0}) or {}
        if (m.get("source") or "") in PAGADO:
            continue
        if m.get("promo") == "primer_cliente" and not m.get("promo_cliente_en"):
            continue  # ya espera el disparador
        clientes = await db.conversations.distinct("client_id", {"specialist_id": s["specialist_id"],
                                                                  "last_message": {"$ne": ""}})
        if len(clientes) >= membership.CLIENTES_PARA_COBRAR:
            continue  # ya cumpliria el disparador
        out.append((s, m, clientes))
    return out


async def migrar_primer_trabajo(modo: str = "") -> int:
    """Devuelve cuantos especialistas se cambiaron (0 si solo lista o si ya se aplico).
    Sin `modo`, lo toma de la variable MIGRACION_PRIMER_TRABAJO."""
    modo = (modo or os.environ.get("MIGRACION_PRIMER_TRABAJO") or "").strip().lower()
    if modo not in ("listar", "aplicar"):
        return 0
    if await db.migraciones.find_one({"_id": CLAVE_PRIMER_TRABAJO, "estado": "aplicada"}):
        logger.info("MIGRACION %s: ya se aplico antes, no se repite", CLAVE_PRIMER_TRABAJO)
        return 0
    lista = await candidatos_primer_trabajo()
    for s, m, clientes in lista:
        logger.info("MIGRACION %s candidato: %s (%s) fuente=%s vence=%s clientes_chat=%d", CLAVE_PRIMER_TRABAJO,
                    (s.get("name") or "").split(" ")[0] or "-", s["specialist_id"], m.get("source") or "-",
                    (s.get("membership_expires_at") or "-")[:10], len(clientes))
    logger.info("MIGRACION %s: %d candidatos (modo %s)", CLAVE_PRIMER_TRABAJO, len(lista), modo)
    if modo != "aplicar":
        return 0
    try:
        await db.migraciones.insert_one({"_id": CLAVE_PRIMER_TRABAJO, "estado": "en_curso", "inicio": iso(now())})
    except DuplicateKeyError:
        logger.info("MIGRACION %s: otra instancia la esta aplicando o quedo a medias; revisar a mano",
                    CLAVE_PRIMER_TRABAJO)
        return 0
    ids = []
    for s, m, clientes in lista:
        await membership.grant_free_period(s["user_id"], m.get("source") or "migracion", extend_current=False)
        if clientes:  # cuentan los clientes que ya le escribieron
            await db.memberships.update_one({"user_id": s["user_id"]},
                                            {"$addToSet": {"clientes_chat": {"$each": clientes}}})
        ids.append(s["user_id"])
    await db.migraciones.update_one({"_id": CLAVE_PRIMER_TRABAJO},
                                    {"$set": {"estado": "aplicada", "fin": iso(now()), "n": len(ids), "user_ids": ids}})
    logger.info("MIGRACION %s: aplicada a %d especialistas", CLAVE_PRIMER_TRABAJO, len(ids))
    return len(ids)
