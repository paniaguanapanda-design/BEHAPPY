"""Claves de las redes (Meta y YouTube) pegadas en redes-web. Se guardan cifradas y nunca se devuelven al panel.

Mandan sobre las variables de Render, que siguen valiendo si en el panel no se ha guardado ninguna.
"""
import base64
import hashlib
import os
import re
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken

from .core import JWT_SECRET, db, iso, logger, now

VARIABLE = {"meta": "META_ACCESS_TOKEN", "youtube": "YOUTUBE_API_KEY"}
_caja = Fernet(base64.urlsafe_b64encode(hashlib.sha256(f"claves-redes:{JWT_SECRET}".encode()).digest()))


def limpia(valor: Optional[str]) -> str:
    """Quita lo que se cuela al copiar: el nombre de la variable delante, comillas, espacios y saltos de linea."""
    v = re.sub(r"[\s\u200b\ufeff]+", "", valor or "")
    v = re.sub(r"^(?:META_ACCESS_TOKEN|YOUTUBE_API_KEY)[=:]", "", v)
    return v.strip("\"'`«»“”")


async def leer(red: str) -> str:
    """La clave de esa red, o una cadena vacia si no hay."""
    d = await db.admin_claves.find_one({"_id": red})
    if d:
        try:
            return _caja.decrypt(d["valor"].encode()).decode()
        except InvalidToken:  # se cambio JWT_SECRET: hay que pegarla otra vez
            logger.warning("claves: la de %s ya no se puede descifrar", red)
    return limpia(os.environ.get(VARIABLE[red]))


async def guardar(red: str, valor: str) -> None:
    await db.admin_claves.update_one({"_id": red}, {"$set": {
        "valor": _caja.encrypt(valor.encode()).decode(), "guardada": iso(now())}}, upsert=True)
