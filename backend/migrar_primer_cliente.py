"""Pasa a «gratis hasta el primer cliente» a los especialistas que ya estaban registrados.

Uso (desde la carpeta backend, con MONGO_URL y DB_NAME de produccion):
    python migrar_primer_cliente.py            (solo muestra la lista, no cambia nada)
    python migrar_primer_cliente.py --aplicar  (aplica el cambio)

A quien se le aplica: especialistas que nunca recibieron un mensaje de un cliente y que no pagan
(sin membresia o con un periodo gratis: bienvenida, registro web, pre-registro, admin). Su periodo gratis
pasa a durar hasta su primer cliente, con el tope de PRIMER_CLIENTE_TOPE_DIAS desde hoy.
No se toca: a quien paga (Stripe o RevenueCat), a quien ya recibio clientes ni a quien ya esta en la promo.
"""
import argparse
import asyncio

from behappy import membership
from behappy.core import db

PAGADO = {"stripe", "revenuecat", "stripe_web"}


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


async def main(aplicar: bool) -> None:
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
    print(f"Aplicado a {len(lista)}: gratis hasta su primer cliente (tope {membership.PRIMER_CLIENTE_TOPE_DIAS} dias).")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--aplicar", action="store_true")
    asyncio.run(main(p.parse_args().aplicar))
