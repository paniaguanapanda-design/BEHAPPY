"""Entrar con un codigo por correo, sin contrasena."""
import re
from datetime import timedelta

import pytest
from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import codigo, core, mail  # noqa: E402


@pytest.fixture
def mailbox(monkeypatch):
    box = []

    async def fake(to, subject, text, html):
        box.append({"to": to, "subject": subject, "text": text, "html": html})
        return True
    monkeypatch.setattr(mail, "send_email", fake)
    return box


def code_in(m):
    return re.search(r"\b\d{6}\b", m["text"]).group(0)


async def start(api, email, **extra):
    return await api.post("/api/auth/code/start", json={"email": email, **extra})


async def confirm(api, email, code, **extra):
    return await api.post("/api/auth/code/confirm", json={"email": email, "code": code, **extra})


async def test_crea_la_cuenta_solo_al_confirmar(api, mailbox):
    r = await start(api, " Ana.Perez83@Example.com ", language="es")
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert mailbox[0]["to"] == "ana.perez83@example.com" and "tu código" in mailbox[0]["subject"]
    assert await core.db.users.count_documents({}) == 0
    r = await confirm(api, "ana.perez83@example.com", code_in(mailbox[0]), ref="amigo1", origen={"source": "ig", "campaign": "x-es"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["name"] == "Ana" and "password_hash" not in r.text
    u = await core.db.users.find_one({"email": "ana.perez83@example.com"})
    assert u["referido_por"] == "amigo1" and u["origen"]["source"] == "instagram" and u["email_verified"]
    h = {"Authorization": f"Bearer {r.json()['session_token']}"}
    assert (await api.get("/api/auth/me", headers=h)).status_code == 200


async def test_misma_respuesta_exista_o_no(api, mailbox):
    await register(api, "existe@example.com")
    a, b = await start(api, "existe@example.com"), await start(api, "nadie@example.com")
    assert (a.status_code, a.json()) == (b.status_code, b.json())


async def test_entra_en_su_cuenta_de_siempre(api, mailbox):
    h = await register(api, "antes@example.com")
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    await start(api, "antes@example.com")
    r = await confirm(api, "antes@example.com", code_in(mailbox[0]))
    assert r.json()["user"]["user_id"] == uid


async def test_el_dueno_del_correo_echa_a_quien_lo_uso_antes(api, mailbox):
    intruso = await register(api, "victima@example.com")
    await start(api, "victima@example.com")
    r = await confirm(api, "victima@example.com", code_in(mailbox[0]))
    assert (await api.get("/api/auth/me", headers=intruso)).status_code == 401
    assert (await api.post("/api/auth/login", json={"email": "victima@example.com", "password": "secret123"})).status_code == 401
    # La segunda vez ya esta comprobado: no se cierra la sesion de sus otros dispositivos.
    h = {"Authorization": f"Bearer {r.json()['session_token']}"}
    await start(api, "victima@example.com")
    assert (await confirm(api, "victima@example.com", code_in(mailbox[1]))).status_code == 200
    assert (await api.get("/api/auth/me", headers=h)).status_code == 200


async def test_contrasena_recuperada_por_correo_se_respeta(api, mailbox):
    await register(api, "clave@example.com")
    await core.db.users.update_one({"email": "clave@example.com"}, {"$set": {"email_verified": True}})
    await start(api, "clave@example.com")
    assert (await confirm(api, "clave@example.com", code_in(mailbox[0]))).status_code == 200
    assert (await api.post("/api/auth/login", json={"email": "clave@example.com", "password": "secret123"})).status_code == 200


async def test_codigo_mal_caducado_y_usado(api, mailbox):
    await start(api, "a@example.com")
    good = code_in(mailbox[0])
    bad = "000000" if good != "000000" else "111111"
    r = await confirm(api, "a@example.com", bad)
    assert r.status_code == 400 and r.json()["detail"] == "code_wrong"
    assert (await confirm(api, "a@example.com", f"{good[:3]} {good[3:]}")).status_code == 200
    assert (await confirm(api, "a@example.com", good)).json()["detail"] == "code_expired"
    await start(api, "a@example.com")
    await core.db.app_login_codes.update_many({}, {"$set": {"expires_at": core.now() - timedelta(minutes=1)}})
    assert (await confirm(api, "a@example.com", code_in(mailbox[1]))).json()["detail"] == "code_expired"


async def test_cinco_intentos(api, mailbox):
    await start(api, "fuerza@example.com")
    good = code_in(mailbox[0])
    bad = "000000" if good != "000000" else "111111"
    for _ in range(codigo.ATTEMPTS):
        assert (await confirm(api, "fuerza@example.com", bad)).status_code == 400
    assert (await confirm(api, "fuerza@example.com", good)).status_code == 400
    assert good not in str(await core.db.app_login_codes.find_one({}))


async def test_tope_por_correo_y_fallo_de_envio(api, mailbox, monkeypatch):
    for _ in range(5):
        assert (await start(api, "lleno@example.com")).status_code == 200
    assert (await start(api, "lleno@example.com")).status_code == 429
    assert (await start(api, "sin-arroba")).status_code == 400

    async def fails(*a):
        return False
    monkeypatch.setattr(mail, "send_email", fails)
    assert (await start(api, "otro@example.com")).status_code == 503


async def test_borrar_cuenta_sin_contrasena(api, mailbox):
    await start(api, "adios@example.com")
    r = await confirm(api, "adios@example.com", code_in(mailbox[0]))
    h = {"Authorization": f"Bearer {r.json()['session_token']}"}
    assert (await api.post("/api/auth/delete-account", headers=h, json={})).status_code == 200


async def test_cambiar_el_nombre(api, mailbox):
    h = await register(api, "nombre@example.com")
    r = await api.put("/api/me/name", headers=h, json={"name": "  Ana   Pérez "})
    assert r.status_code == 200 and r.json()["name"] == "Ana Pérez"
    assert (await api.get("/api/auth/me", headers=h)).json()["name"] == "Ana Pérez"
    assert (await api.put("/api/me/name", headers=h, json={"name": "   "})).status_code == 400
    assert (await api.put("/api/me/name", json={"name": "X"})).status_code == 401
