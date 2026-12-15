"""Configuracion, base de datos y utilidades comunes (fechas, ids, oficios, idiomas)."""
import os
import logging
import uuid
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pathlib import Path
from datetime import datetime, timezone


ROOT_DIR = Path(__file__).resolve().parent.parent  # carpeta backend/
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_SECRET = os.environ["JWT_SECRET"]
APP_NAME = os.environ.get("APP_NAME", "behappy")

storage_key = None

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


CATEGORIES = ["plumbing", "electrical", "hvac", "masonry", "carpentry"]
SUBTRADES = {"masonry": ["muratura", "piastrellista", "pintura", "suelos", "tejados"],
             "carpentry": ["puertas", "ventanas", "parquet", "cerrajeria", "cristales"]}
LANG_NAME = {"es": "Spanish", "it": "Italian", "en": "English", "fr": "French", "pt": "European Portuguese (pt-PT)"}
# Idiomas que acepta la app y la web. Para anadir un idioma: aqui, en LANG_NAME y en los textos que lo usen.
SUPPORTED_LANGS = tuple(LANG_NAME)


def normalize_lang(value, default: str = "it") -> str:
    """Idioma valido (it, es, fr, pt, en) o el de respaldo. Nunca devuelve un idioma sin soporte."""
    v = (value or "").strip().lower()[:2]
    return v if v in SUPPORTED_LANGS else default


_tasks: set = set()


def spawn(coro):
    """Lanza una tarea en segundo plano guardando su referencia (Python puede recoger a mitad una tarea que nadie
    guarda) y escribiendo en el registro cualquier error en vez de perderlo."""
    import asyncio
    task = asyncio.create_task(coro)
    _tasks.add(task)

    def _done(t):
        _tasks.discard(t)
        if not t.cancelled() and t.exception():
            logger.error("tarea en segundo plano fallo: %r", t.exception())
    task.add_done_callback(_done)
    return task


def now():
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"
