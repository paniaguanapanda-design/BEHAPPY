"""Notificaciones web: guardar el navegador de cada persona y enviarle el aviso."""
from test_preregistro import api, clean_db, server, register  # noqa: F401
from behappy import core, web_push, push  # noqa: E402

ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123456789"
SUB = {"endpoint": ENDPOINT, "p256dh": "BPtestkeyaaaaaaaaaa", "auth": "authkey1"}


async def test_server_creates_its_key_once(api, monkeypatch):
    monkeypatch.setattr(web_push, "_keys", None)
    first = (await api.get("/api/push/web/key")).json()
    monkeypatch.setattr(web_push, "_keys", None)  # como si el servidor se reiniciara
    second = (await api.get("/api/push/web/key")).json()
    assert first["enabled"] is True and first["key"] == second["key"] and len(first["key"]) > 80
    assert await core.db.app_config.count_documents({"_id": "vapid"}) == 1


async def test_subscription_is_saved_once_per_browser(api):
    h = await register(api, "web-push@test.com")
    assert (await api.post("/api/push/web", headers=h, json=SUB)).status_code == 200
    assert (await api.post("/api/push/web", headers=h, json=SUB)).status_code == 200
    doc = await core.db.users.find_one({"email": "web-push@test.com"})
    assert len(doc["web_push_subs"]) == 1


async def test_non_https_endpoint_is_rejected(api):
    h = await register(api, "web-push-bad@test.com")
    r = await api.post("/api/push/web", headers=h, json={**SUB, "endpoint": "http://ejemplo.com/endpoint123"})
    assert r.status_code == 400


async def test_send_push_reaches_the_browser_and_removes_dead_subscriptions(api, monkeypatch):
    h = await register(api, "web-envio@test.com")
    await api.post("/api/push/web", headers=h, json=SUB)
    uid = (await core.db.users.find_one({"email": "web-envio@test.com"}))["user_id"]
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----")
    enviados = []

    def fake_send(sub, payload, private):
        enviados.append((sub["endpoint"], payload))
        return None
    monkeypatch.setattr(web_push, "_send_one", fake_send)
    await push.send_push(uid, {"es": "Sí", "it": "Sì", "en": "Yes"}, {"es": "Hola", "it": "Ciao", "en": "Hi"},
                         {"type": "notice"})
    import json
    assert enviados and enviados[0][0] == ENDPOINT
    # El usuario no tiene idioma guardado: el aviso sale en italiano, como el resto de avisos del servidor.
    assert json.loads(enviados[0][1])["title"] == "Sì"

    def dead(sub, payload, private):
        return 410
    monkeypatch.setattr(web_push, "_send_one", dead)
    await push.send_push(uid, {"es": "Sí", "it": "Sì", "en": "Yes"}, {"es": "Hola", "it": "Ciao", "en": "Hi"}, {})
    doc = await core.db.users.find_one({"user_id": uid})
    assert doc.get("web_push_subs") == []


async def test_only_real_push_services_are_accepted(api):
    """El servidor llama a la direccion de cada suscripcion: solo los servicios de los navegadores."""
    h = await register(api, "web-push-ssrf@test.com")
    bad = ["https://evil.example.com/push/abcdef123", "https://fcm.googleapis.com.evil.com/fcm/send/abc123",
           "https://evilfcm.googleapis.com.attacker.net/x123456", "https://user@fcm.googleapis.com/fcm/send/abc123",
           "https://fcm.googleapis.com:8443/fcm/send/abc123", "https://127.0.0.1/push/abcdef123",
           "https://169.254.169.254/latest/meta-data/", "https://notfcm.googleapis.com.example.org/abc123"]
    for url in bad:
        r = await api.post("/api/push/web", headers=h, json={**SUB, "endpoint": url})
        assert r.status_code == 400, url
    good = ["https://updates.push.services.mozilla.com/wpush/v2/abcdef123", "https://web.push.apple.com/QabcDEF123456",
            "https://fcm.googleapis.com/fcm/send/abc123456789", "https://wns2-par02p.notify.windows.com/w/?token=abc123"]
    for url in good:
        r = await api.post("/api/push/web", headers=h, json={**SUB, "endpoint": url})
        assert r.status_code == 200, url


async def test_old_subscription_to_a_foreign_address_is_dropped_and_never_called(api, monkeypatch):
    h = await register(api, "web-push-vieja@test.com")
    uid = (await core.db.users.find_one({"email": "web-push-vieja@test.com"}))["user_id"]
    await core.db.users.update_one({"user_id": uid}, {"$set": {"web_push_subs": [
        {"endpoint": "https://intranet.example.com/hook", "keys": {"p256dh": "x" * 20, "auth": "y" * 8}}]}})
    llamadas = []
    monkeypatch.setattr(web_push, "_send_one", lambda sub, payload, private: llamadas.append(sub) or None)
    await push.send_push(uid, {"es": "Hola"}, {"es": "Hola"}, {})
    assert llamadas == []
    assert (await core.db.users.find_one({"user_id": uid})).get("web_push_subs") == []
