"""Redes sociales en el panel de administracion: cifras de las paginas por pais, tareas y textos, y de que red llega
cada alta. Sin conexion con Meta: las cifras las apunta a mano el administrador."""
import re
from datetime import date, timedelta
from typing import Annotated, Dict, List, Literal, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pymongo.errors import DuplicateKeyError

from .admin import require_admin
from .core import db, iso, now

router = APIRouter(prefix="/api")

DOC_ID = "panel"
Pais = Literal["it", "es", "fr", "pt"]
PAISES = ("it", "es", "fr", "pt")
REDES = ("facebook", "instagram", "tiktok", "youtube", "threads", "bluesky", "x", "linkedin")
# Los primeros textos de Facebook llevaban ?ref=fb-es en vez de UTM: esas altas tambien vienen de Facebook.
REF_FACEBOOK = re.compile(r"^fb-(it|es|fr|pt)$")


def _fecha(v: str) -> str:
    if date.fromisoformat(v).isoformat() != v:
        raise ValueError("Fecha no valida")
    return v


Fecha = Annotated[str, Field(max_length=10), AfterValidator(_fecha)]
Clave = Annotated[str, Field(min_length=1, max_length=80)]
Cuenta = Annotated[int, Field(ge=0, le=10**12)]


class _Estricto(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Medicion(_Estricto):
    date: Fecha
    followers: Cuenta
    views: Optional[Cuenta] = None


class Tarea(_Estricto):
    id: Clave
    text: str = Field(min_length=1, max_length=300)
    done: bool = False


class Pagina(_Estricto):
    note: str = Field(default="", max_length=1000)
    history: List[Medicion] = Field(max_length=2000)
    tasks: List[Tarea] = Field(max_length=500)


class TextoPropio(_Estricto):
    id: Clave
    code: Pais
    title: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=5000)


class Estado(_Estricto):
    version: Literal[2]
    pages: Dict[Pais, Pagina]
    customTexts: List[TextoPropio] = Field(default_factory=list, max_length=300)
    edits: Dict[Clave, Annotated[str, Field(min_length=1, max_length=5000)]] = Field(default_factory=dict, max_length=500)
    published: Dict[Clave, Fecha] = Field(default_factory=dict, max_length=1000)


class GuardarIn(_Estricto):
    rev: int = Field(ge=0)  # version que tenia el panel al hacer el cambio (0: todavia no hay nada guardado)
    state: Estado


@router.get("/admin/redes")
async def ver_redes(x_admin_token: Optional[str] = Header(default=None)):
    require_admin(x_admin_token)
    doc = await db.admin_redes.find_one({"_id": DOC_ID})
    # state None: aun no se ha guardado nada y el panel empieza con sus datos de partida.
    return {"rev": doc["rev"], "state": doc["state"]} if doc else {"rev": 0, "state": None}


@router.put("/admin/redes")
async def guardar_redes(body: GuardarIn, x_admin_token: Optional[str] = Header(default=None)):
    """Guarda el estado completo. Si otro dispositivo guardo antes, responde 409 y no pisa sus cambios."""
    require_admin(x_admin_token)
    if set(body.state.pages) != set(PAISES):
        raise HTTPException(422, "Faltan paginas")
    nuevo = {"rev": body.rev + 1, "state": body.state.model_dump(), "updated_at": iso(now())}
    if body.rev == 0:
        try:
            await db.admin_redes.insert_one({"_id": DOC_ID, **nuevo})
        except DuplicateKeyError:
            raise HTTPException(409, "Hay cambios mas recientes")
    else:
        res = await db.admin_redes.update_one({"_id": DOC_ID, "rev": body.rev}, {"$set": nuevo})
        if res.matched_count == 0:
            raise HTTPException(409, "Hay cambios mas recientes")
    return {"rev": nuevo["rev"]}


@router.get("/admin/altas-origen")
async def altas_origen(days: int = 30, x_admin_token: Optional[str] = Header(default=None)):
    """Cuentas creadas en los ultimos dias segun la red y el pais del enlace por el que llegaron."""
    require_admin(x_admin_token)
    days = max(1, min(days, 365))
    desde = (now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
    filas: dict = {}
    textos: dict = {}
    total = con_origen = 0
    async for r in db.users.aggregate([
        {"$match": {"created_at": {"$gte": desde}}},
        {"$group": {"_id": {"o": "$origen", "ref": "$referido_por", "rol": "$role"}, "n": {"$sum": 1}}}]):
        n, clave = r["n"], r["_id"]
        total += n
        origen = clave.get("o") or {}
        if not origen:
            m = REF_FACEBOOK.match(clave.get("ref") or "")
            if not m:
                continue
            origen = {"source": "facebook", "country": m.group(1)}
        con_origen += n
        red, pais = origen["source"], origen.get("country")
        fila = filas.setdefault((red, pais), {"source": red, "country": pais, "clientes": 0, "especialistas": 0})
        fila["especialistas" if clave.get("rol") == "specialist" else "clientes"] += n
        if red in REDES and origen.get("content"):
            textos[(origen["content"], pais)] = textos.get((origen["content"], pais), 0) + n
    return {
        "days": days, "total": total, "con_origen": con_origen,
        "filas": sorted(filas.values(), key=lambda f: -(f["clientes"] + f["especialistas"])),
        "textos": [{"content": c, "country": p, "altas": n}
                   for (c, p), n in sorted(textos.items(), key=lambda kv: -kv[1])[:20]],
    }
