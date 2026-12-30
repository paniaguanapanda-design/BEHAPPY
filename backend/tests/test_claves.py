"""Claves de las redes pegadas en el panel: se comprueban antes de guardarlas, van cifradas y no se devuelven."""
import httpx
import pytest

from test_paginas import Meta, ia, meta, ver  # noqa: F401
from test_pedidos import ADMIN, entorno, red  # noqa: F401
from test_preregistro import api, clean_db, server  # noqa: F401
from behappy import claves, core, paginas, pedidos  # noqa: E402

CLAVE = "EAAB" + "x1" * 40
TODOS = [*paginas.PERMISOS, "instagram_basic"]


def con_permisos(base, dados):
    def responder(req):
        if req.url.path.endswith("me/permissions"):
            return httpx.Response(200, json={"data": [{"permission": p, "status": "granted"} for p in dados]})
        return base(req)
    return responder


@pytest.fixture(autouse=True)
def sin_render(monkeypatch):
    """Como en produccion hoy: la variable existe en Render, pero vacia."""
    monkeypatch.setenv("META_ACCESS_TOKEN", "")
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)

    def no_lanzar(tarea):
        tarea.close()
    monkeypatch.setattr(pedidos, "spawn", no_lanzar)


async def poner(api, cual, clave):
    return await api.put(f"/api/admin/pedidos/claves/{cual}", headers=ADMIN, json={"clave": clave})


async def test_pide_la_clave_del_panel(api):
    assert (await api.put("/api/admin/pedidos/claves/meta", json={"clave": CLAVE})).status_code == 403


async def test_meta_se_conecta_desde_el_panel_y_responde(api, monkeypatch):
    m = Meta()
    red(monkeypatch, con_permisos(m, TODOS))
    assert (await ver(api))["paginas"]["conectadas"] is False
    r = await poner(api, "meta", f' META_ACCESS_TOKEN="{CLAVE[:30]}\n{CLAVE[30:]}" ')  # como suele salir al copiar
    assert r.status_code == 200, r.text
    assert [c["pais"] for c in r.json()["cuentas"]] == ["it", "es"]
    d = await ver(api)
    assert d["paginas"]["conectadas"] is True and len(d["paginas"]["cuentas"]) == 2
    assert CLAVE not in str(d) and CLAVE not in r.text
    assert CLAVE not in str(await core.db.admin_claves.find_one({"_id": "meta"}))
    assert await claves.leer("meta") == CLAVE
    assert (await paginas.revisar())["respondidos"] == 1
    assert all(CLAVE not in str(q.url) for q in m.peticiones)


async def test_clave_mala_no_borra_la_buena(api, monkeypatch):
    await claves.guardar("meta", CLAVE)
    red(monkeypatch, lambda r: httpx.Response(400, json={"error": {"code": 190}}))
    r = await poner(api, "meta", "EAAC" + "y" * 40)
    assert r.status_code == 400 and "no acepta la clave" in r.json()["detail"]
    assert (await poner(api, "meta", "hola")).status_code == 422
    assert await claves.leer("meta") == CLAVE


async def test_dice_que_permisos_faltan(api, monkeypatch):
    red(monkeypatch, con_permisos(Meta(), ["pages_show_list", "pages_read_engagement"]))
    r = await poner(api, "meta", CLAVE)
    assert r.status_code == 400 and "pages_manage_engagement" in r.json()["detail"] and "pages_show_list" not in r.json()["detail"]
    assert await claves.leer("meta") == ""


async def test_clave_sin_paginas_de_be_happy(api, monkeypatch):
    red(monkeypatch, lambda r: httpx.Response(200, json={"data": []}))
    r = await poner(api, "meta", CLAVE)
    assert r.status_code == 400 and "ninguna página" in r.json()["detail"]


async def test_youtube(api, monkeypatch):
    error = {"error": {"errors": [{"reason": "accessNotConfigured"}]}}
    red(monkeypatch, lambda r: httpx.Response(403, json=error))
    r = await poner(api, "youtube", "AIza" + "z" * 35)
    assert r.status_code == 400 and "falta activar" in r.json()["detail"]
    red(monkeypatch, lambda r: httpx.Response(200, json={"items": []}))
    assert (await poner(api, "youtube", "AIza" + "z" * 35)).status_code == 200
    assert (await ver(api))["fuentes"]["youtube"] is True


async def test_render_sigue_valiendo_y_manda_el_panel(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", " de-render ")
    assert await claves.leer("meta") == "de-render"
    await claves.guardar("meta", CLAVE)
    assert await claves.leer("meta") == CLAVE
