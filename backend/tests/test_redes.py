"""Redes en el panel de administracion: guardar cifras, tareas y textos sin pisar cambios de otro dispositivo."""
import copy

import pytest

from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import admin, core  # noqa: E402

ADMIN = {"X-Admin-Token": "test-admin-token"}


@pytest.fixture(autouse=True)
def admin_token(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")


def estado():
    pagina = {"note": "", "history": [{"date": "2026-12-24", "followers": 26, "views": 13241}],
              "tasks": [{"id": "t1", "text": "Publicar", "done": False}]}
    return {"version": 2, "pages": {c: copy.deepcopy(pagina) for c in ("it", "es", "fr", "pt")},
            "customTexts": [], "edits": {}, "published": {"it:grifo": "2026-12-24"}}


async def guardar(api, rev, state):
    return await api.put("/api/admin/redes", headers=ADMIN, json={"rev": rev, "state": state})


async def test_pide_la_clave(api):
    assert (await api.get("/api/admin/redes")).status_code == 403
    assert (await api.put("/api/admin/redes", json={"rev": 0, "state": estado()})).status_code == 403


async def test_guarda_y_devuelve_lo_mismo(api):
    assert (await api.get("/api/admin/redes", headers=ADMIN)).json() == {"rev": 0, "state": None}
    s = estado()
    r = await guardar(api, 0, s)
    assert r.status_code == 200 and r.json() == {"rev": 1}, r.text
    assert (await api.get("/api/admin/redes", headers=ADMIN)).json() == {"rev": 1, "state": s}


async def test_no_pisa_los_cambios_de_otro_dispositivo(api):
    s = estado()
    await guardar(api, 0, s)
    assert (await guardar(api, 0, s)).status_code == 409
    movil = estado()
    movil["pages"]["es"]["note"] = "desde el movil"
    assert (await guardar(api, 1, movil)).json() == {"rev": 2}
    assert (await guardar(api, 1, s)).status_code == 409
    guardado = (await api.get("/api/admin/redes", headers=ADMIN)).json()
    assert guardado["rev"] == 2 and guardado["state"]["pages"]["es"]["note"] == "desde el movil"


@pytest.mark.parametrize("romper", [
    lambda s: s["pages"].pop("pt"),
    lambda s: s["pages"]["it"]["history"][0].update(followers=-1),
    lambda s: s["pages"]["it"]["history"][0].update(date="2026-02-31"),
    lambda s: s["pages"]["it"]["tasks"][0].update(text=""),
    lambda s: s.update(otra="cosa"),
    lambda s: s.update(version=1),
])
async def test_rechaza_datos_no_validos(api, romper):
    s = estado()
    romper(s)
    assert (await guardar(api, 0, s)).status_code == 422
    assert await core.db.admin_redes.count_documents({}) == 0


async def test_borrar_una_cuenta_no_toca_las_redes(api):
    await guardar(api, 0, estado())
    h = await register(api, "adios@example.com")
    r = await api.post("/api/auth/delete-account", headers=h, json={"password": "secret123"})
    assert r.status_code == 200, r.text
    assert (await api.get("/api/admin/redes", headers=ADMIN)).json()["rev"] == 1
