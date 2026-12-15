"""Avisos push: se mandan al navegador o a la pantalla de inicio de cada persona (web push, ver web_push.py)."""
from . import pro, web_push
from .core import db, logger


async def send_push(user_id: str, title_by_lang: dict, body_by_lang: dict, data: dict) -> None:
    try:
        u = await db.users.find_one({"user_id": user_id}, {"_id": 0, "lang": 1})
        lang = (u or {}).get("lang") or "it"
        title = title_by_lang.get(lang) or title_by_lang.get("es", "")
        body = body_by_lang.get(lang) or body_by_lang.get("es", "")
        await web_push.send_web(user_id, title, body, data)
    except Exception as e:
        logger.warning("web push a %s no enviado: %s", user_id, e)


def _quote(text: str, n: int = 80) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1] + "…"


async def notify_message(conv: dict, sender: dict, text: str, first_from_client: bool) -> None:
    other = [p for p in conv["participants"] if p != sender["user_id"]][0]
    data = {"type": "message", "conversation_id": conv["conversation_id"]}
    name = sender["name"].split()[0] if sender.get("name") else ""
    if first_from_client and other == conv.get("specialist_user_id"):
        spec = await db.specialists.find_one({"specialist_id": conv["specialist_id"]}, {"_id": 0, "zone": 1}) or {}
        loc = sender.get("last_loc")
        zc = pro.spec_zone(spec)[0]
        dist = f" a {round(pro.km_between((loc['lat'], loc['lng']), zc))} km" if loc and zc else ""
        title = {"it": f"Nuovo cliente{dist}", "es": f"Nuevo cliente{dist}",
                 "fr": f"Nouveau client{dist}", "pt": f"Novo cliente{dist}", "en": f"New client{dist}"}
        body = {"it": f"{name} ti ha scritto: «{_quote(text)}». Rispondi presto!",
                "es": f"{name} te ha escrito: «{_quote(text)}». ¡Responde pronto!",
                "fr": f"{name} vous a écrit : «{_quote(text)}». Répondez vite !",
                "pt": f"{name} escreveu-lhe: «{_quote(text)}». Responda depressa!",
                "en": f"{name} wrote to you: “{_quote(text)}”. Reply soon!"}
    else:
        title = {"it": sender.get("name") or "BeHappy", "es": sender.get("name") or "BeHappy"}
        body = {"it": _quote(text, 140), "es": _quote(text, 140)}
    await send_push(other, title, body, data)
