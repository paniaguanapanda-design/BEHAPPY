"""Notificaciones web: guardar el navegador de cada persona y enviarle el aviso."""
from test_preregistro import api, clean_db, server, register  # noqa: F401
from behappy import core, web_push, push  # noqa: E402

ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123456789"
SUB = {"endpoint": ENDPOINT, "p256dh": "BPtestkeyaaaaaaaaaa", "auth": "authkey1"}


async def test_key_is_published_and_disabled_without_private_key(api, monkeypatch):
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    r = (await api.get("/api/push/web/key")).json()
    assert r["key"] and r["enabled"] is False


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


async def test_nothing_is_sent_without_private_key(api, monkeypatch):
    h = await register(api, "web-sin-clave@test.com")
    await api.post("/api/push/web", headers=h, json=SUB)
    uid = (await core.db.users.find_one({"email": "web-sin-clave@test.com"}))["user_id"]
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    called = []
    monkeypatch.setattr(web_push, "_send_one", lambda *a: called.append(a))
    await push.send_push(uid, {"es": "x", "it": "x", "en": "x"}, {"es": "y", "it": "y", "en": "y"}, {})
    assert called == []
