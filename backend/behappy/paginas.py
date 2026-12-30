"""Pedidos en las paginas de BE HAPPY: lee cada hora los comentarios y las publicaciones que la gente deja en la pagina
de Facebook de cada pais (y en su Instagram, si esta unido a la pagina) y responde solo, en el idioma de cada persona.

Usa la API oficial y gratuita de Meta con una sola clave, la que se pega en redes-web (ver claves.py). Solo contesta en paginas propias: Meta no
deja leer desde un programa los grupos ni las publicaciones de otras personas.
"""
import asyncio
import re
from datetime import timedelta
from typing import Optional

import httpx
from pymongo.errors import DuplicateKeyError

from . import claves, pedidos
from .core import db, iso, logger, now, spawn
from .pedidos import FuenteError

GRAPH = "https://graph.facebook.com/v26.0"
DIAS = 7                # al conectar no se contestan de golpe comentarios viejos
PUBLICACIONES = 25      # las mas recientes de cada pagina
MAX_POR_REVISION = 20   # comentarios que se mandan a la IA cada vez
MAX_AUTO_DIA = 40       # respuestas automaticas al dia entre todas las paginas

# La pagina de cada pais se reconoce por su nombre: el numero del enlace publico no siempre es el de la API.
NOMBRES = (("es", ("españa", "espana")), ("fr", ("france", "francia")), ("pt", ("portugal",)))
FIRMA = {"it": "Risposta automatica di BE HAPPY", "es": "Respuesta automática de BE HAPPY",
         "fr": "Réponse automatique de BE HAPPY", "pt": "Resposta automática da BE HAPPY",
         "en": "Automatic reply from BE HAPPY"}


# Sin estos no se puede leer ni responder en las paginas. Los de Instagram no se exigen: puede no haber cuenta unida.
PERMISOS = ("pages_show_list", "pages_read_engagement", "pages_read_user_content", "pages_manage_engagement")


class SinRespuesta(Exception):
    """Meta no ha dicho si la respuesta se publico: no se puede repetir sin arriesgarse a publicarla dos veces."""


async def conectadas() -> bool:
    return bool(await claves.leer("meta"))


def _pais(nombre: str) -> Optional[str]:
    n = (nombre or "").lower()
    if "happy" not in n:
        return None  # otra pagina del mismo administrador: no se toca
    return next((p for p, claves in NOMBRES if any(c in n for c in claves)), "it")


async def _graph(http: httpx.AsyncClient, metodo: str, ruta: str, clave: str, **params) -> dict:
    # La clave va en la cabecera: en la direccion acabaria escrita en los registros.
    r = await http.request(metodo, f"{GRAPH}/{ruta}", headers={"Authorization": f"Bearer {clave}"},
                           **({"params": params} if metodo == "GET" else {"data": params}))
    if r.status_code == 200:
        return r.json()
    if r.status_code >= 500 and metodo == "POST":
        raise SinRespuesta()
    try:
        codigo = r.json()["error"]["code"]
    except (ValueError, KeyError, TypeError):
        codigo = None
    if codigo == 190:
        raise FuenteError("Meta no acepta la clave: puede que haya caducado")
    if codigo in (4, 17, 32, 613):
        raise FuenteError("Meta pide esperar: se ha llegado al límite de consultas por ahora")
    if codigo == 10 or (isinstance(codigo, int) and 200 <= codigo < 300):
        raise FuenteError("A la clave de Meta le falta un permiso")
    raise FuenteError(f"Meta respondió {r.status_code}{f' (código {codigo})' if codigo else ''}")


async def _cuentas(http: httpx.AsyncClient, clave: str) -> list:
    d = await _graph(http, "GET", "me/accounts", clave, limit=100,
                     fields="id,name,access_token,instagram_business_account{id,username}")
    return [{**c, "pais": _pais(c.get("name"))} for c in d.get("data", []) if _pais(c.get("name")) and c.get("access_token")]


def _resumen(cuentas: list) -> list:
    return [{"pais": c["pais"], "nombre": c["name"],
             "instagram": (c.get("instagram_business_account") or {}).get("username")} for c in cuentas]


async def conectar(clave: str) -> dict:
    """Comprueba con Meta la clave pegada en el panel y, solo si llega a alguna pagina de BE HAPPY, la guarda."""
    async with httpx.AsyncClient(timeout=20) as http:
        try:
            cuentas = await _cuentas(http, clave)
            try:
                dados = {p.get("permission") for p in (await _graph(http, "GET", "me/permissions", clave)).get("data", [])
                         if p.get("status") == "granted"}
            except FuenteError:
                dados = set()  # si Meta no los dice, el primer fallo de lectura avisara de cual falta
        except httpx.HTTPError:
            raise FuenteError("Meta no ha respondido")
    faltan = [p for p in PERMISOS if p not in dados] if dados else []
    if faltan:
        raise FuenteError(f"A la clave le faltan permisos: {', '.join(faltan)}. Genera otra marcándolos")
    if not cuentas:
        raise FuenteError("La clave funciona, pero no llega a ninguna página de BE HAPPY")
    await claves.guardar("meta", clave)
    resumen = _resumen(cuentas)
    await db.admin_pedidos_estado.update_one({"_id": "paginas"}, {"$set": {"cuentas": resumen, "avisos": []}}, upsert=True)
    return {"cuentas": resumen}


def _fecha(valor):
    """Meta escribe la zona como +0000, sin los dos puntos."""
    return pedidos._fecha(re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", str(valor)))


def _reciente(texto: str, fecha) -> bool:
    f = _fecha(fecha)
    return bool(f and f >= now() - timedelta(days=DIAS) and 5 <= len(texto) <= 1500)


def _pedido(red: str, cuenta: dict, objeto: str, texto: str, autor: str, url: str, contexto: str, fecha: str) -> dict:
    return {"_id": pedidos._id(red, objeto), "red": red, "pais": cuenta["pais"], "tema": "hogar", "url": url or "",
            "autor": (autor or "")[:80], "texto": texto, "contexto": (contexto or "")[:200], "publicado": fecha,
            "via": "paginas", "objeto": objeto, "cuenta": cuenta["id"]}


async def _leer_facebook(http: httpx.AsyncClient, c: dict, propias: set) -> list:
    d = await _graph(http, "GET", f"{c['id']}/feed", c["access_token"], limit=PUBLICACIONES, fields=(
        "id,message,from,created_time,permalink_url,comments.order(reverse_chronological).limit(50)"
        "{id,message,from,created_time,permalink_url,comment_count}"))
    salida = []
    for post in d.get("data", []):
        comentarios = post.get("comments", {}).get("data", [])
        autor = post.get("from") or {}
        texto = (post.get("message") or "").strip()
        if autor.get("id") and autor["id"] not in propias and not comentarios and _reciente(texto, post.get("created_time")):
            salida.append(_pedido("facebook", c, post["id"], texto, autor.get("name"), post.get("permalink_url"), "",
                                  post["created_time"]))
        for k in comentarios:
            quien, dice = k.get("from") or {}, (k.get("message") or "").strip()
            if quien.get("id") in propias or k.get("comment_count") or not _reciente(dice, k.get("created_time")):
                continue
            salida.append(_pedido("facebook", c, k["id"], dice, quien.get("name"), k.get("permalink_url"), texto, k["created_time"]))
    return salida


async def _leer_instagram(http: httpx.AsyncClient, c: dict, propias: set) -> list:
    d = await _graph(http, "GET", f"{c['instagram_business_account']['id']}/media", c["access_token"], limit=PUBLICACIONES,
                     fields="id,caption,permalink,comments.limit(50){id,text,username,timestamp,replies{id}}")
    salida = []
    for m in d.get("data", []):
        for k in m.get("comments", {}).get("data", []):
            dice = (k.get("text") or "").strip()
            if k.get("username") in propias or k.get("replies", {}).get("data") or not _reciente(dice, k.get("timestamp")):
                continue
            salida.append(_pedido("instagram", c, k["id"], dice, k.get("username"), m.get("permalink"), m.get("caption"), k["timestamp"]))
    return salida


# ---------- publicar ----------
async def _enviar(http: httpx.AsyncClient, p: dict, clave: str) -> None:
    ruta = f"{p['objeto']}/{'replies' if p['red'] == 'instagram' else 'comments'}"
    firma = FIRMA.get(p.get("idioma_real") or p["idioma"], FIRMA["en"])
    try:
        try:
            await _graph(http, "POST", ruta, clave, message=f"{p['respuesta']}\n\n{p['enlaces']}\n\n{firma}")
        except FuenteError as e:
            if not str(e).startswith("Meta respondió"):
                raise
            # Facebook limita los enlaces al mes de cada pagina: si rechaza el mensaje, va sin enlace.
            await _graph(http, "POST", ruta, clave, message=f"{p['respuesta']}\n\n{firma}")
    except httpx.ConnectError:
        raise FuenteError("Meta no ha respondido")
    except httpx.HTTPError:
        raise SinRespuesta()


async def publicar(http: httpx.AsyncClient, p: dict, clave: str, automatico: bool) -> bool:
    """Publica una respuesta una sola vez. Se reserva antes de enviarla: dos avisos a la vez no la repiten."""
    reservado = await db.admin_pedidos.find_one_and_update(
        {"_id": p["_id"], "estado": "nuevo", "dudoso": {"$ne": True}}, {"$set": {"estado": "publicando", "reservado": iso(now())}}, return_document=True)
    if not reservado:
        return False
    try:
        await _enviar(http, reservado, clave)
    except SinRespuesta:
        # Puede estar publicada: queda a la vista para que una persona lo mire, y no se vuelve a enviar sola.
        await db.admin_pedidos.update_one({"_id": p["_id"]}, {"$set": {"estado": "nuevo", "dudoso": True}})
        raise FuenteError("Meta no ha confirmado una respuesta: mira si está publicada antes de enviarla otra vez")
    except BaseException:
        await db.admin_pedidos.update_one({"_id": p["_id"]}, {"$set": {"estado": "nuevo"}})
        raise
    await db.admin_pedidos.update_one({"_id": p["_id"]}, {"$set": {
        "estado": "respondido", "respondido": iso(now()), "automatico": automatico,
        "caduca": now() + timedelta(days=pedidos.DIAS_GUARDADO)}})
    return True


async def publicar_uno(pedido_id: str) -> bool:
    """El boton «Publicar» del panel."""
    p = await db.admin_pedidos.find_one({"_id": pedido_id, "via": "paginas"})
    if not p:
        return False
    async with httpx.AsyncClient(timeout=20) as http:
        try:
            cuenta = next((c for c in await _cuentas(http, await claves.leer("meta")) if c["id"] == p["cuenta"]), None)
        except httpx.HTTPError:
            raise FuenteError("Meta no ha respondido")
        if not cuenta:
            raise FuenteError("La clave de Meta ya no llega a esa página")
        return await publicar(http, p, cuenta["access_token"], automatico=False)


# ---------- revision ----------
async def _estado() -> dict:
    return await db.admin_pedidos_estado.find_one({"_id": "paginas"}) or {}


async def estado_publico() -> dict:
    e = await _estado()
    return {"conectadas": await conectadas(), "auto": e.get("auto", True), "ultima": e.get("ultima"), "avisos": e.get("avisos", []),
            "cuentas": e.get("cuentas", [])}


async def poner_auto(activo: bool) -> None:
    await db.admin_pedidos_estado.update_one({"_id": "paginas"}, {"$set": {"auto": activo}}, upsert=True)


async def _empezar() -> bool:
    limite = iso(now() - timedelta(minutes=pedidos.MINUTOS_ATASCADA))
    try:
        await db.admin_pedidos_estado.find_one_and_update(
            {"_id": "paginas", "$or": [{"en_marcha": None}, {"en_marcha": {"$lt": limite}}]},
            {"$set": {"en_marcha": iso(now())}}, upsert=True)
        return True
    except DuplicateKeyError:
        return False


async def _responder_solo(http: httpx.AsyncClient, cuentas: list, avisos: list) -> int:
    desde = iso(now() - timedelta(days=1))
    quedan = MAX_AUTO_DIA - await db.admin_pedidos.count_documents({"automatico": True, "respondido": {"$gte": desde}})
    claves = {c["id"]: c["access_token"] for c in cuentas}
    pendientes = await db.admin_pedidos.find({"via": "paginas", "estado": "nuevo", "dudoso": {"$ne": True},
                                              "cuenta": {"$in": list(claves)}}).sort("publicado", 1).to_list(max(quedan, 0) or 1)
    hechas = 0
    for p in pendientes[:max(quedan, 0)]:
        if not (await _estado()).get("auto", True):  # se ha apagado a mitad
            break
        try:
            hechas += await publicar(http, p, claves[p["cuenta"]], automatico=True)
        except FuenteError as e:
            if str(e) not in avisos:
                avisos.append(str(e))
    return hechas


async def revision_horaria() -> dict:
    if not await conectadas():
        return {"activa": False}
    spawn(revisar())  # la IA puede tardar: no se hace esperar a las demas tareas
    return {"activa": True}


async def revisar() -> dict:
    """Lee las paginas, prepara las respuestas y, si esta encendido, las publica."""
    clave = await claves.leer("meta")
    if not clave:
        return {"activa": False}
    if not await _empezar():
        return {"activa": True, "empezada": False}
    avisos: list = []
    cambios: dict = {}
    nuevos = hechas = 0

    def avisar(texto: str) -> None:
        if texto not in avisos:
            avisos.append(texto)

    try:
        async with httpx.AsyncClient(timeout=20) as http:
            # Si el servidor se reinicio mientras enviaba, no se sabe si salio: que lo mire una persona.
            await db.admin_pedidos.update_many(
                {"estado": "publicando", "reservado": {"$lt": iso(now() - timedelta(minutes=pedidos.MINUTOS_ATASCADA))}},
                {"$set": {"estado": "nuevo", "dudoso": True}})
            cuentas = await _cuentas(http, clave)
            cambios["cuentas"] = _resumen(cuentas)
            if not cuentas:
                avisar("La clave de Meta no llega a ninguna página de BE HAPPY")
            propias = {c["id"] for c in cuentas} | {(c.get("instagram_business_account") or {}).get("username") for c in cuentas} - {None}
            lecturas = [_leer_facebook(http, c, propias) for c in cuentas]
            lecturas += [_leer_instagram(http, c, propias) for c in cuentas if c.get("instagram_business_account")]
            unicos: dict = {}
            for r in await asyncio.gather(*lecturas, return_exceptions=True):
                if isinstance(r, list):
                    unicos.update({p["_id"]: p for p in r})
                    continue
                logger.warning("paginas: %r", r)
                avisar(str(r) if isinstance(r, FuenteError) else "Una página no ha respondido bien")
            vistos = {d["_id"] async for d in db.admin_pedidos.find({"_id": {"$in": list(unicos)}}, {"_id": 1})}
            # Primero los que llevan mas tiempo esperando.
            elegidos = sorted((p for k, p in unicos.items() if k not in vistos), key=lambda p: _fecha(p["publicado"]))
            elegidos = elegidos[:MAX_POR_REVISION]
            for i in range(0, len(elegidos), pedidos.LOTE_IA):
                try:
                    for p in await pedidos._responder(elegidos[i:i + pedidos.LOTE_IA]):
                        nuevos += await pedidos._guardar(p)
                except Exception as e:
                    logger.warning("paginas IA: %s", e)
                    avisar("La IA no ha respondido a todos")
            if (await _estado()).get("auto", True):
                hechas = await _responder_solo(http, cuentas, avisos)
    except FuenteError as e:
        avisar(str(e))
    except httpx.HTTPError:
        avisar("Meta no ha respondido")
    except Exception as e:
        logger.error("paginas: %r", e)
        avisar("La revisión se ha cortado por un error del servidor")
    finally:
        await db.admin_pedidos_estado.update_one({"_id": "paginas"}, {"$set": {
            **cambios, "en_marcha": None, "ultima": iso(now()), "avisos": avisos}})
    return {"activa": True, "empezada": True, "nuevos": nuevos, "respondidos": hechas}
