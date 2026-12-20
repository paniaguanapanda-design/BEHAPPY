"""Escaneos sin cuenta: 1 al mes por dispositivo; al crear cuenta pasa a ella y cuenta dentro de los 5 del mes."""
import uuid

from test_preregistro import api, clean_db, register, server  # noqa: F401
from test_cuota_diagnosticos import GOOD, wait_done  # noqa: E402
from behappy import ai, diagnosis  # noqa: E402


def device_headers():
    return {"X-BeHappy-Device": uuid.uuid4().hex}


async def fake_ai(monkeypatch):
    async def fake(prompt, image_b64=None):
        return GOOD
    monkeypatch.setattr(ai, "gemini_json", fake)


async def test_sin_dispositivo_ni_sesion_da_401(api):
    r = await api.post("/api/diagnose", json={"note": "pintar", "language": "es"})
    assert r.status_code == 401
    bad = await api.post("/api/diagnose", headers={"X-BeHappy-Device": "no-vale"}, json={"note": "pintar"})
    assert bad.status_code == 401


async def test_uno_gratis_por_dispositivo_luego_429(api, monkeypatch):
    await fake_ai(monkeypatch)
    h = device_headers()
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    assert r.status_code == 200, r.text
    d = await wait_done(api, h, r.json()["diagnosis_id"])
    assert d["status"] == "ready"  # sin cuenta se ve la respuesta de la IA
    second = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    assert second.status_code == 429 and second.json()["detail"] == "monthly_limit"
    q = (await api.get("/api/diagnoses/quota", headers=h)).json()
    assert q["anon"] is True and q["limit"] == 1 and q["remaining"] == 0


async def test_otro_dispositivo_no_ve_el_diagnostico(api, monkeypatch):
    await fake_ai(monkeypatch)
    h = device_headers()
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    other = await api.get(f"/api/diagnoses/{r.json()['diagnosis_id']}", headers=device_headers())
    assert other.status_code == 403


async def test_sin_cuenta_no_hay_historial(api):
    r = await api.get("/api/diagnoses", headers=device_headers())
    assert r.status_code == 401


async def test_al_crear_cuenta_el_escaneo_pasa_y_quedan_cuatro(api, monkeypatch):
    await fake_ai(monkeypatch)
    monkeypatch.setattr(diagnosis, "QUOTA_CLIENT", 5)
    h = device_headers()
    ids = []
    for _ in range(1):
        r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
        ids.append(r.json()["diagnosis_id"])
        await wait_done(api, h, ids[-1])

    auth = await register(api, "sin-cuenta-a-cuenta@example.com")
    both = {**auth, **h}
    c = (await api.post("/api/diagnoses/claim", headers=both)).json()
    assert c == {"moved": 1, "counted": 1}

    q = (await api.get("/api/diagnoses/quota", headers=auth)).json()
    assert q["limit"] == 5 and q["used"] == 1 and q["remaining"] == 4
    # El historial es de Pro (403), pero el diagnostico sigue siendo suyo y se puede abrir por su id
    assert (await api.get("/api/diagnoses", headers=auth)).status_code == 403
    assert (await api.get(f"/api/diagnoses/{ids[0]}", headers=auth)).status_code == 200

    again = (await api.post("/api/diagnoses/claim", headers=both)).json()
    assert again["counted"] == 0  # no se suma dos veces

    # Cerrar sesion no da otros 3 gratis en el mismo dispositivo
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    assert r.status_code == 429


# ---------------- Tope por red (IP) al mes, solo sin cuenta ----------------
def from_ip(ip):
    """Dispositivo nuevo que llega desde la IP indicada (como hace la web a traves de su proxy)."""
    return {**device_headers(), "X-BeHappy-Proxy-Key": "test-web-proxy-key", "X-BeHappy-Client-IP": ip}


async def test_borrar_datos_no_da_mas_gratis_en_la_misma_red(api, monkeypatch):
    await fake_ai(monkeypatch)
    monkeypatch.setattr(diagnosis, "ANON_IP_QUOTA", 3)  # el valor real es mayor (redes moviles compartidas)
    for _ in range(3):  # tres dispositivos distintos (p. ej. borrando los datos del navegador) en la misma red
        r = await api.post("/api/diagnose", headers=from_ip("203.0.113.7"), json={"note": "pintar", "language": "es"})
        assert r.status_code == 200, r.text
    nuevo = from_ip("203.0.113.7")
    q = (await api.get("/api/diagnoses/quota", headers=nuevo)).json()
    assert q["anon"] is True and q["remaining"] == 0  # la app ya muestra crear cuenta
    r = await api.post("/api/diagnose", headers=nuevo, json={"note": "pintar", "language": "es"})
    assert r.status_code == 429 and r.json()["detail"] == "monthly_limit"
    # El dispositivo no gasto nada: el rechazo por la red devuelve su reserva
    assert (await api.get("/api/diagnoses/quota", headers={"X-BeHappy-Device": nuevo["X-BeHappy-Device"],
                                                           "X-BeHappy-Proxy-Key": "test-web-proxy-key",
                                                           "X-BeHappy-Client-IP": "198.51.100.1"})).json()["used"] == 0
    # Otra red sigue teniendo sus 3
    otra = await api.post("/api/diagnose", headers=from_ip("198.51.100.9"), json={"note": "pintar", "language": "es"})
    assert otra.status_code == 200


async def test_con_cuenta_no_cuenta_el_tope_de_la_red(api, monkeypatch):
    await fake_ai(monkeypatch)
    monkeypatch.setattr(diagnosis, "ANON_IP_QUOTA", 3)
    for _ in range(3):
        await api.post("/api/diagnose", headers=from_ip("203.0.113.8"), json={"note": "pintar", "language": "es"})
    auth = await register(api, "con-cuenta-misma-red@example.com")
    r = await api.post("/api/diagnose", headers={**auth, **from_ip("203.0.113.8")}, json={"note": "pintar", "language": "es"})
    assert r.status_code == 200, r.text


async def test_si_la_ia_falla_la_red_recupera_el_escaneo(api, monkeypatch):
    async def broken(prompt, image_b64=None):
        raise RuntimeError("IA caida")
    monkeypatch.setattr(ai, "gemini_json", broken)
    h = from_ip("203.0.113.9")
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    d = await wait_done(api, h, r.json()["diagnosis_id"])
    assert d["status"] == "failed"
    q = (await api.get("/api/diagnoses/quota", headers=from_ip("203.0.113.9"))).json()
    assert q["remaining"] == 1  # el escaneo gratis del dispositivo se devuelve
