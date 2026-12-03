"""Pasa a «gratis hasta el primer trabajo o 3 clientes» a los especialistas que ya estaban registrados.

En Render (plan gratis, sin consola) se hace con la variable MIGRACION_PRIMER_TRABAJO: ver behappy/migraciones.py.
Este script hace lo mismo desde una computadora con MONGO_URL y DB_NAME de produccion:
    python migrar_primer_cliente.py            (solo muestra la lista, no cambia nada)
    python migrar_primer_cliente.py --aplicar  (aplica el cambio, una sola vez)
"""
import argparse
import asyncio

from behappy import migraciones


async def main(aplicar: bool) -> None:
    lista = await migraciones.candidatos_primer_trabajo()
    for s, m, clientes in lista:
        print(f"- {s.get('name') or s['specialist_id']}: fuente={m.get('source') or '-'} "
              f"vence={(s.get('membership_expires_at') or '-')[:10]} clientes_chat={len(clientes)}")
    print(f"\n{len(lista)} especialistas sin pago y con menos de 3 clientes.")
    if not aplicar:
        print("No se cambio nada. Para aplicar: python migrar_primer_cliente.py --aplicar")
        return
    n = await migraciones.migrar_primer_trabajo("aplicar")
    print(f"Aplicado a {n}.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--aplicar", action="store_true")
    asyncio.run(main(p.parse_args().aplicar))
