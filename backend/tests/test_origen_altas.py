"""De que red y pais llega cada alta: se guarda al crear la cuenta y se cuenta en el panel."""
from datetime import timedelta

import pytest

from test_preregistro import api, clean_db, make_profile, server  # noqa: F401
from behappy import admin, core  # noqa: E402

ADMIN = {"X-Admin-Token": "test-admin-token"}


@pytest.fixture(autouse=True)
def admin_token(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")


async def alta(api, email, **extra):
    r = await api.post("/api/auth/register", json={"email": email, "password": "secret123", "name": "Ana", **extra})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


async def guardado(email):
    return (await core.db.users.find_one({"email": email})).get("origen")


async def test_guarda_el_origen_limpio_y_con_pais(api):
    await alta(api, "a@example.com", origen={"source": "FB", "medium": "post", "campaign": "panel-es", "content": "grifo"})
    assert await guardado("a@example.com") == {"source": "facebook", "medium": "post", "campaign": "panel-es",
                                               "content": "grifo", "country": "es"}
    await alta(api, "b@example.com", origen={"source": "tiktok", "campaign": "perfil"})
    assert await guardado("b@example.com") == {"source": "tiktok", "campaign": "perfil"}


@pytest.mark.parametrize("origen", [None, {}, {"campaign": "panel-es"}, {"source": "<b>"}, {"source": {"$gt": ""}},
                                    {"source": "x" * 200}])
async def test_un_origen_no_valido_no_impide_el_alta(api, origen):
    await alta(api, "c@example.com", origen=origen)
    assert await guardado("c@example.com") is None


async def test_google_guarda_el_origen_solo_en_cuentas_nuevas(api, monkeypatch):
    from google.oauth2 import id_token
    monkeypatch.setattr(id_token, "verify_oauth2_token", lambda *a, **k: {
        "aud": "test-client", "email_verified": True, "email": "g@example.com", "name": "Gio"})
    for red in ("instagram", "tiktok"):
        r = await api.post("/api/auth/google", json={"id_token": "t", "ref": "amigo", "origen": {"source": red}})
        assert r.status_code == 200, r.text
    assert await guardado("g@example.com") == {"source": "instagram"}


async def test_cuenta_por_red_pais_y_texto(api):
    fb_es = {"source": "facebook", "medium": "post", "campaign": "panel-es", "content": "grifo"}
    await alta(api, "1@example.com", origen=fb_es)
    await alta(api, "2@example.com", origen=fb_es)
    pro = await alta(api, "3@example.com", origen={"source": "facebook", "campaign": "pagina-es"})
    await make_profile(api, pro, zone=None)
    await alta(api, "4@example.com", ref="fb-fr")  # enlaces antiguos, sin UTM
    await alta(api, "5@example.com", ref="embajador")
    await alta(api, "6@example.com", origen={"source": "guia", "campaign": "muffa"})
    await alta(api, "viejo@example.com", origen=fb_es)
    await core.db.users.update_one({"email": "viejo@example.com"},
                                   {"$set": {"created_at": core.iso(core.now() - timedelta(days=60))}})

    assert (await api.get("/api/admin/altas-origen")).status_code == 403
    d = (await api.get("/api/admin/altas-origen", headers=ADMIN)).json()
    assert d["total"] == 6 and d["con_origen"] == 5
    filas = {(f["source"], f["country"]): (f["clientes"], f["especialistas"]) for f in d["filas"]}
    assert filas == {("facebook", "es"): (2, 1), ("facebook", "fr"): (1, 0), ("guia", None): (1, 0)}
    assert d["textos"] == [{"content": "grifo", "country": "es", "altas": 2}]
    d90 = (await api.get("/api/admin/altas-origen?days=90", headers=ADMIN)).json()
    assert d90["total"] == 7 and d90["textos"][0]["altas"] == 3
