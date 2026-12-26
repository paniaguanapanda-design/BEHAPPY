"""Seguimiento a los 7 dias: solo a quien dio permiso, una sola vez, y apagado por defecto."""
from datetime import timedelta

from test_preregistro import api, clean_db, server, register  # noqa: F401
from behappy import core, seguimiento  # noqa: E402
from behappy.core import iso, now  # noqa: E402


async def _diagnosis(user_id, days_ago, lang="es", did=None):
    did = did or f"d-{user_id}-{days_ago}"
    await core.db.diagnoses.insert_one({"diagnosis_id": did, "user_id": user_id, "status": "ready",
                                        "language": lang, "is_deleted": False, "kind": "fault",
                                        "title_es": "Grifo", "title_it": "Rubinetto",
                                        "created_at": iso(now() - timedelta(days=days_ago, hours=6))})
    return did


async def test_off_by_default_sends_nothing(api, monkeypatch):
    monkeypatch.delenv("SEGUIMIENTO_ACTIVO", raising=False)
    sent = []

    async def fake(to, subject, text, html):
        sent.append(to)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "apagado@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "apagado@test.com"}))["user_id"]
    await _diagnosis(uid, 7)
    assert await seguimiento.run_followups() == {"enabled": False, "d7": 0}
    assert sent == []


async def test_sends_only_with_consent_and_once(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append((to, subject))
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)

    h_si = await register(api, "si@test.com")
    await api.put("/api/me/seguimiento", headers=h_si, json={"ok": True})
    h_no = await register(api, "no@test.com")  # no dio permiso
    uid_si = (await core.db.users.find_one({"email": "si@test.com"}))["user_id"]
    uid_no = (await core.db.users.find_one({"email": "no@test.com"}))["user_id"]
    await _diagnosis(uid_si, 7)
    await _diagnosis(uid_no, 7)

    first = await seguimiento.run_followups()
    assert first["d7"] == 1
    assert sent == [("si@test.com", "¿Ya está arreglado? Grifo")]
    assert await seguimiento.run_followups() == {"enabled": True, "d7": 0}  # no se repite
    assert [to for to, _ in sent] == ["si@test.com"]


async def test_day_seven_and_italian_copy(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append(subject)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "it@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "it@test.com"}))["user_id"]
    await _diagnosis(uid, 7, lang="it")
    result = await seguimiento.run_followups()
    assert result["d7"] == 1
    assert sent == ["È risolto? Rubinetto"]


async def test_too_recent_is_not_sent(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append(to)
        return True
    monkeypatch.setattr(seguimiento, "send_email", fake)
    h = await register(api, "reciente@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "reciente@test.com"}))["user_id"]
    await _diagnosis(uid, 1)
    assert (await seguimiento.run_followups())["d7"] == 0
    assert sent == []


async def test_consent_can_be_withdrawn(api):
    h = await register(api, "retira@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    r = await api.put("/api/me/seguimiento", headers=h, json={"ok": False})
    assert r.status_code == 200 and r.json() == {"ok": False}
    doc = await core.db.users.find_one({"email": "retira@test.com"})
    assert doc["seguimiento_ok"] is False


async def test_whatsapp_number_needs_country_prefix_and_consent(api):
    h = await register(api, "wa@test.com")
    bad = await api.put("/api/me/whatsapp", headers=h, json={"phone": "347 000 1753", "ok": True})
    assert bad.status_code == 400
    r = await api.put("/api/me/whatsapp", headers=h, json={"phone": "+39 347 000 1753", "ok": True})
    assert r.status_code == 200 and r.json() == {"phone": "+393470001753", "ok": True}
    assert (await api.get("/api/me/whatsapp", headers=h)).json() == {"phone": "+393470001753", "ok": True}
    await api.put("/api/me/whatsapp", headers=h, json={"phone": "+39 347 000 1753", "ok": False})
    doc = await core.db.users.find_one({"email": "wa@test.com"})
    assert doc["whatsapp_ok"] is False and doc["whatsapp_phone"] is None  # retirar el permiso borra el numero


async def test_consent_can_be_read(api):
    h = await register(api, "lee@test.com")
    assert (await api.get("/api/me/seguimiento", headers=h)).json() == {"ok": False}
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    assert (await api.get("/api/me/seguimiento", headers=h)).json() == {"ok": True}


async def test_followup_lands_in_inbox_and_sends_push(api, monkeypatch):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    pushes = []

    async def fake_email(to, subject, text, html):
        return True

    async def fake_push(user_id, title, body, data):
        pushes.append((user_id, data))
    monkeypatch.setattr(seguimiento, "send_email", fake_email)
    monkeypatch.setattr(seguimiento.push, "send_push", fake_push)
    h = await register(api, "bandeja@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = (await core.db.users.find_one({"email": "bandeja@test.com"}))["user_id"]
    await _diagnosis(uid, 7)
    assert (await seguimiento.run_followups())["d7"] == 1
    avisos = (await api.get("/api/me/avisos", headers=h)).json()
    assert avisos["unread"] == 1 and avisos["items"][0]["subject"] == "¿Ya está arreglado? Grifo"
    assert avisos["items"][0]["stage"] == "d7"
    assert pushes and pushes[0][0] == uid and pushes[0][1]["type"] == "notice"
    assert (await api.post("/api/me/avisos/read", headers=h)).status_code == 200
    assert (await api.get("/api/me/avisos", headers=h)).json()["unread"] == 0


async def test_inbox_is_private_and_requires_login(api):
    assert (await api.get("/api/me/avisos")).status_code in (401, 403)
    h = await register(api, "solo@test.com")
    assert (await api.get("/api/me/avisos", headers=h)).json() == {"unread": 0, "items": []}


async def _sender(monkeypatch, ok=True):
    monkeypatch.setenv("SEGUIMIENTO_ACTIVO", "1")
    sent = []

    async def fake(to, subject, text, html):
        sent.append((to, subject, text))
        return ok
    monkeypatch.setattr(seguimiento, "send_email", fake)
    return sent


async def _uid(email):
    return (await core.db.users.find_one({"email": email}))["user_id"]


async def _pass_week(did):
    await core.db.diagnoses.update_one({"diagnosis_id": did}, {"$set": {"followup_due": iso(now() - timedelta(minutes=1))}})


async def test_permiso_para_una_sola_reparacion(api, monkeypatch):
    sent = await _sender(monkeypatch)
    h = await register(api, "una@test.com")
    uid = await _uid("una@test.com")
    did = await _diagnosis(uid, 0, did="mia")
    await _diagnosis(uid, 7, did="otra")
    assert (await api.post(f"/api/diagnoses/{did}/followup", headers=h, json={"ok": True})).status_code == 200
    await core.db.diagnoses.update_one({"diagnosis_id": did}, {"$set": {"feedback": {"helped": "yes"}}})
    assert (await seguimiento.run_followups())["d7"] == 0  # todavia no ha pasado la semana
    await _pass_week(did)
    assert (await seguimiento.run_followups())["d7"] == 1 and len(sent) == 1 and "d=mia" in sent[0][2]
    assert (await seguimiento.run_followups())["d7"] == 0
    ajena = await register(api, "ajena@test.com")
    assert (await api.post(f"/api/diagnoses/{did}/followup", headers=ajena, json={"ok": True})).status_code == 404


async def test_si_el_correo_falla_se_reintenta(api, monkeypatch):
    await _sender(monkeypatch, ok=False)
    h = await register(api, "falla@test.com")
    did = await _diagnosis(await _uid("falla@test.com"), 0, did="f")
    await api.post(f"/api/diagnoses/{did}/followup", headers=h, json={"ok": True})
    await _pass_week(did)
    assert (await seguimiento.run_followups())["d7"] == 0
    await _sender(monkeypatch)
    assert (await seguimiento.run_followups())["d7"] == 1


async def test_no_se_pregunta_por_fotos_borrosas_consejos_ni_lo_ya_respondido(api, monkeypatch):
    await _sender(monkeypatch)
    h = await register(api, "nada@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = await _uid("nada@test.com")
    for i, extra in enumerate(({"photo_unclear": True}, {"kind": "advice"}, {"kind": "off_topic"}, {"feedback": {"helped": "yes"}})):
        await _diagnosis(uid, 7, did=f"n{i}")
        await core.db.diagnoses.update_one({"diagnosis_id": f"n{i}"}, {"$set": extra})
    assert (await seguimiento.run_followups())["d7"] == 0


async def test_como_mucho_uno_por_semana(api, monkeypatch):
    sent = await _sender(monkeypatch)
    h = await register(api, "muchos@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    uid = await _uid("muchos@test.com")
    await _diagnosis(uid, 7, did="m1")
    await _diagnosis(uid, 7, did="m2")
    assert (await seguimiento.run_followups())["d7"] == 1 and len(sent) == 1


async def test_responder_desde_el_correo_sin_entrar(api):
    await register(api, "toque@test.com")
    did = await _diagnosis(await _uid("toque@test.com"), 7, did="toque")
    t = seguimiento.token_for(did)
    assert (await api.get(f"/api/followup/{did}?t={t}")).json() == {"title": "Grifo", "helped": None}
    assert (await api.get(f"/api/followup/{did}?t=mal")).status_code == 404
    assert (await api.get(f"/api/followup/{did}?t=ñ")).status_code == 404
    assert (await api.post(f"/api/followup/{did}", json={"t": seguimiento.token_for("otro"), "answer": "fixed"})).status_code == 404
    assert (await api.post(f"/api/followup/{did}", json={"t": t, "answer": "same"})).status_code == 200
    assert (await core.db.diagnoses.find_one({"diagnosis_id": did}))["feedback"]["helped"] == "no"


async def test_no_quiero_mas_avisos(api, monkeypatch):
    sent = await _sender(monkeypatch)
    h = await register(api, "basta@test.com")
    await api.put("/api/me/seguimiento", headers=h, json={"ok": True})
    did = await _diagnosis(await _uid("basta@test.com"), 0, did="basta")
    await api.post(f"/api/diagnoses/{did}/followup", headers=h, json={"ok": True})
    assert (await api.post(f"/api/followup/{did}", json={"t": seguimiento.token_for(did), "answer": "stop"})).status_code == 200
    assert (await api.get("/api/me/seguimiento", headers=h)).json() == {"ok": False}
    assert "followup_due" not in await core.db.diagnoses.find_one({"diagnosis_id": did})
    assert (await seguimiento.run_followups())["d7"] == 0 and not sent


def test_correo_en_cinco_idiomas_y_sin_html_ajeno():
    for lang in ("it", "es", "fr", "pt", "en"):
        subject, _, text, html = seguimiento.build_email({"diagnosis_id": "x", "language": lang, "short_title": "Grifo <img src=x>"})
        assert "Grifo" in subject and "<img" not in html and f"l={lang}" in text and "r=stop" in text
