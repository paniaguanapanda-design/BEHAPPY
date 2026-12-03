"""Pasa a «gratis hasta el primer cliente» a los especialistas que ya estaban registrados.

Uso (desde la carpeta backend, con MONGO_URL y DB_NAME de produccion):
    python migrar_primer_cliente.py                      (solo muestra la lista, no cambia nada)
    python migrar_primer_cliente.py --aplicar            (aplica el cambio y avisa por push y correo)
    python migrar_primer_cliente.py --aplicar --sin-aviso (aplica el cambio sin avisar)

A quien se le aplica: especialistas que nunca recibieron un mensaje de un cliente y que no pagan
(sin membresia o con un periodo gratis: bienvenida, registro web, pre-registro, admin). Su periodo gratis
pasa a durar hasta su primer cliente, con el tope de PRIMER_CLIENTE_TOPE_DIAS desde hoy.
No se toca: a quien paga (Stripe o RevenueCat), a quien ya recibio clientes ni a quien ya esta en la promo.
"""
import argparse
import asyncio

from behappy import membership
from behappy.core import db, logger

PAGADO = {"stripe", "revenuecat", "stripe_web"}


def aviso_textos(name: str, lang) -> tuple:
    """Push y correo para quien ya estaba inscrito antes del cambio: su periodo gratis dura hasta su primer cliente.
    Sin precios (regla de especialistas): solo se dice que es gratis hasta el primer cliente."""
    from behappy.mail import _esc
    if lang == "es":
        push = ("Tu periodo gratis sigue hasta tu primer cliente 🎉",
                "No pagas nada hasta que recibas tu primer cliente. Te avisamos cuando pase.")
        subject = "BE HAPPY: tu periodo gratis dura hasta tu primer cliente"
        lines = (f"Hola {name}: tu periodo gratis ya no tiene fecha fija.",
                 "Sigues gratis hasta que recibas tu primer cliente (o tres clientes en el chat, o un trabajo confirmado). "
                 "Después tienes 7 días para activar la membresía.")
    else:
        push = ("Il tuo periodo gratis dura fino al primo cliente 🎉",
                "Non paghi nulla finché non ricevi il primo cliente. Ti avvisiamo quando succede.")
        subject = "BE HAPPY: il tuo periodo gratuito dura fino al primo cliente"
        lines = (f"Ciao {name}: il tuo periodo gratuito non ha più una data fissa.",
                 "Resti gratuito finché non ricevi il primo cliente (o tre clienti in chat, o un lavoro confermato). "
                 "Dopo hai 7 giorni per attivare l'abbonamento.")
    text = f"{lines[0]} {lines[1]}"
    html = f"<p>{_esc(lines[0])}</p><p>{_esc(lines[1])}</p>"
    return push, subject, text, html


async def avisar(s: dict) -> None:
    """Avisa al especialista por push y correo. Nunca frena la migración si un envío falla."""
    from behappy import push, mail
    user = await db.users.find_one({"user_id": s["user_id"]}, {"_id": 0, "email": 1, "name": 1, "lang": 1}) or {}
    lang = "es" if user.get("lang") == "es" else "it"
    (title, body), subject, text, html = aviso_textos(user.get("name") or s.get("name") or "", lang)
    try:
        await push.send_push(s["user_id"], {lang: title}, {lang: body}, {"type": "membership"})
    except Exception as e:
        logger.warning("push de migracion no enviado a %s: %s", s["user_id"], e)
    if user.get("email"):
        try:
            await mail.send_email(user["email"], subject, text, html)
        except Exception as e:
            logger.warning("correo de migracion no enviado a %s: %s", s["user_id"], e)


async def candidatos() -> list:
    out = []
    async for s in db.specialists.find({}, {"_id": 0, "user_id": 1, "specialist_id": 1, "name": 1,
                                            "membership_expires_at": 1}):
        m = await db.memberships.find_one({"user_id": s["user_id"]}, {"_id": 0}) or {}
        if m.get("promo") == "primer_cliente" or (m.get("source") or "") in PAGADO:
            continue
        if await db.conversations.find_one({"specialist_id": s["specialist_id"], "last_message": {"$ne": ""}},
                                           {"_id": 1}):
            continue  # ya le escribio algun cliente
        out.append((s, m))
    return out


async def main(aplicar: bool, avisar_ya: bool = True) -> None:
    lista = await candidatos()
    for s, m in lista:
        print(f"- {s.get('name') or s['specialist_id']}: fuente={m.get('source') or '-'} "
              f"vence={(s.get('membership_expires_at') or '-')[:10]}")
    print(f"\n{len(lista)} especialistas sin clientes y sin pago.")
    if not aplicar:
        print("No se cambio nada. Para aplicar: python migrar_primer_cliente.py --aplicar")
        return
    for s, m in lista:
        await membership.grant_free_period(s["user_id"], m.get("source") or "migracion", extend_current=False)
        if avisar_ya:
            await avisar(s)
    print(f"Aplicado a {len(lista)}: gratis hasta su primer cliente (tope {membership.PRIMER_CLIENTE_TOPE_DIAS} dias)."
          + ("" if avisar_ya else " Sin aviso (--sin-aviso)."))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--aplicar", action="store_true")
    p.add_argument("--sin-aviso", action="store_true", help="aplica el cambio sin enviar push ni correo")
    args = p.parse_args()
    asyncio.run(main(args.aplicar, not args.sin_aviso))
