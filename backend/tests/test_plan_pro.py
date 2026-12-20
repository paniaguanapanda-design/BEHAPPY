"""BeHappy Pro para clientes: pago con Stripe, 10 escaneos, historial, coste por material y informe PDF solo con Pro."""
from test_preregistro import api, clean_db, make_profile, register, server  # noqa: F401
from test_stripe_web import signed, stripe  # noqa: F401
from test_cuota_diagnosticos import wait_done
from behappy import ai, cliente_pro, diagnosis, web  # noqa: E402
from behappy.core import db, iso, now  # noqa: E402
from datetime import timedelta
import time
from pathlib import Path

EASY = {"is_home_problem": True, "is_appliance": False, "title_es": "Grifo que gotea", "title_it": "Rubinetto che gocciola",
        "category": "plumbing", "description": "La junta esta gastada.", "difficulty": "easy", "safety_warnings": [],
        "materials": [{"name": "Junta", "quantity": "1", "price_eur": 2}, {"name": "Teflon", "quantity": "1", "price_eur": "1,50 €"}],
        "tools": ["Llave"], "steps": [{"title": "Cierra el agua", "detail": "Bajo el lavabo."}]}


def pro_sub(uid, status="active", days=30, cancel=False):
    return {"id": "sub_pro", "customer": "cus_9", "status": status, "cancel_at_period_end": cancel,
            "metadata": {"user_id": uid, "kind": "client_pro"},
            "items": {"data": [{"current_period_end": int(time.time()) + days * 86400,
                                "price": {"lookup_key": cliente_pro.PRO_LOOKUP, "recurring": {"interval": "month"}}}]}}


async def me(api, h):
    return (await api.get("/api/auth/me", headers=h)).json()


async def make_pro(api, stripe, h, evt="evt_pro"):
    uid = (await me(api, h))["user_id"]
    stripe["subs"]["sub_pro"] = pro_sub(uid)
    body, headers = signed({"id": evt, "type": "checkout.session.completed",
                            "data": {"object": {"mode": "subscription", "subscription": "sub_pro", "customer": "cus_9",
                                                "client_reference_id": uid}}})
    assert (await api.post("/api/stripe/webhook", content=body, headers=headers)).status_code == 200
    return uid


async def test_checkout_webhook_activates_pro_and_10_scans(api, stripe):
    h = await register(api, "cliente@x.it")
    u = await me(api, h)
    assert u["plan"] == "free"
    r = await api.post("/api/pro/checkout", headers=h, json={"lang": "es"})
    assert r.status_code == 200 and r.json()["url"].startswith("https://checkout.stripe.com/")
    _, _, data = stripe["calls"][-1]
    assert data["subscription_data"]["metadata"] == {"user_id": u["user_id"], "kind": "client_pro"}
    price_call = [c for c in stripe["calls"] if c[1] == "prices" and c[0] == "POST"][-1][2]
    assert price_call["unit_amount"] == 599 and price_call["recurring"] == {"interval": "month"}

    await make_pro(api, stripe, h)
    u = await me(api, h)
    assert u["plan"] == "pro" and u["pro_renews_at"] and u["pro_ends_at"] is None
    q = (await api.get("/api/diagnoses/quota", headers=h)).json()
    assert q["base"] == 10
    # ya es Pro: no paga dos veces, pero si gestiona
    assert (await api.post("/api/pro/checkout", headers=h, json={})).json()["detail"] == "already_pro"
    assert (await api.post("/api/pro/portal", headers=h)).json()["url"].startswith("https://billing.stripe.com/")
    # la suscripcion Pro no toca la membresia de especialista
    assert await db.memberships.find_one({"user_id": u["user_id"]}) is None


async def test_cancel_keeps_pro_until_period_end_then_free(api, stripe):
    h = await register(api, "baja@x.it")
    uid = await make_pro(api, stripe, h)
    body, headers = signed({"id": "evt_upd", "type": "customer.subscription.updated",
                            "data": {"object": pro_sub(uid, cancel=True)}})
    await api.post("/api/stripe/webhook", content=body, headers=headers)
    u = await me(api, h)
    assert u["plan"] == "pro" and u["pro_ends_at"] and u["pro_renews_at"] is None
    body, headers = signed({"id": "evt_del", "type": "customer.subscription.deleted",
                            "data": {"object": pro_sub(uid, status="canceled")}})
    await api.post("/api/stripe/webhook", content=body, headers=headers)
    assert (await me(api, h))["plan"] == "free"
    assert (await api.get("/api/diagnoses/quota", headers=h)).json()["base"] == diagnosis.QUOTA_CLIENT


async def test_confirm_after_checkout_activates_without_webhook(api, stripe, monkeypatch):
    h = await register(api, "vuelve@x.it")
    uid = (await me(api, h))["user_id"]
    stripe["subs"]["sub_pro"] = pro_sub(uid)
    base = web.stripe_api

    async def fake(method, path, data=None):
        if path == "checkout/sessions/cs_test_1":
            return {"client_reference_id": uid, "subscription": "sub_pro"}
        if path == "checkout/sessions/cs_test_2":
            return {"client_reference_id": "otra", "subscription": "sub_pro"}
        return await base(method, path, data)
    monkeypatch.setattr(web, "stripe_api", fake)
    assert (await api.post("/api/pro/confirm", headers=h, json={"session_id": "cs_test_2"})).status_code == 403
    r = await api.post("/api/pro/confirm", headers=h, json={"session_id": "cs_test_1"})
    assert r.status_code == 200 and r.json()["plan"] == "pro"


async def test_specialist_cannot_buy_client_pro(api, stripe):
    h = await register(api, "spec@x.it")
    await make_profile(api, h)
    r = await api.post("/api/pro/checkout", headers=h, json={})
    assert r.status_code == 400 and r.json()["detail"] == "not_client"


async def test_material_cost_and_pdf_only_with_pro(api, stripe, monkeypatch):
    async def fake(prompt, image_b64=None):
        return dict(EASY, materials=[dict(m) for m in EASY["materials"]])
    monkeypatch.setattr(ai, "gemini_json", fake)
    h = await register(api, "costes@x.it")
    did = (await api.post("/api/diagnose", headers=h, json={"note": "grifo", "language": "es"})).json()["diagnosis_id"]
    d = await wait_done(api, h, did)
    assert d["cost_locked"] is True and all("price_eur" not in m for m in d["materials"])
    assert [m["name"] for m in d["materials"]] == ["Junta", "Teflon"]  # la lista sigue siendo gratis
    assert (await api.get("/api/diagnoses", headers=h)).status_code == 403  # el historial es de Pro
    assert (await api.post(f"/api/diagnoses/{did}/pdf-link", headers=h)).status_code == 403

    await make_pro(api, stripe, h)
    d = (await api.get(f"/api/diagnoses/{did}", headers=h)).json()
    assert d["cost_locked"] is False and [m["price_eur"] for m in d["materials"]] == [2.0, 1.5]
    hist = (await api.get("/api/diagnoses", headers=h)).json()  # con Pro vuelve el historial, con precios
    assert [m["price_eur"] for m in hist[0]["materials"]] == [2.0, 1.5]
    link = (await api.post(f"/api/diagnoses/{did}/pdf-link?lang=es", headers=h)).json()["url"]
    pdf = await api.get(link)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF") and pdf.headers["content-type"] == "application/pdf"
    # el enlace es de este diagnostico: no sirve para otro
    assert (await api.get(link.replace(did, "diag_otro"))).status_code == 401


async def test_pro_expired_falls_back_to_free(api):
    h = await register(api, "caducado@x.it")
    uid = (await me(api, h))["user_id"]
    await db.users.update_one({"user_id": uid}, {"$set": {"plan": "pro", "pro_until": iso(now() - timedelta(hours=1))}})
    assert (await me(api, h))["plan"] == "free"


def test_prices_survive_translation_and_bad_values():
    assert diagnosis._price("3,5 €") == 3.5 and diagnosis._price(True) is None and diagnosis._price(-1) is None
    orig = [{"name": "Junta", "quantity": "1", "price_eur": 2.0}]
    out = diagnosis.keep_prices(orig, [{"name": "Guarnizione", "quantity": "1", "price_eur": 99}])
    assert out == [{"name": "Guarnizione", "quantity": "1", "price_eur": 2.0}]


# ---------------- Fase 2: guias con fotos de un banco que crece solo ----------------
from behappy import guias  # noqa: E402
import asyncio
import base64

JPG = b"\xff\xd8\xff" + b"0" * 20
ADMIN = {"X-Admin-Token": "admin-test"}


async def easy_diag(api, h, monkeypatch):
    async def fake(prompt, image_b64=None):
        return dict(EASY, steps=[{"title": "Cierra el agua", "detail": "x"}, {"title": "Cambia la junta", "detail": "y"}])
    monkeypatch.setattr(ai, "gemini_json", fake)
    did = (await api.post("/api/diagnose", headers=h, json={"note": "grifo", "language": "es"})).json()["diagnosis_id"]
    await wait_done(api, h, did)
    return did


async def wait_guide(api, h, did):
    for _ in range(100):
        g = (await api.get(f"/api/diagnoses/{did}/guide", headers=h)).json()
        if g["guide"] and g["guide"]["status"] != "processing":
            return g["guide"]
        await asyncio.sleep(0.02)
    raise AssertionError("la guia no termino")


async def test_guide_reuses_bank_photo_and_grows_the_bank(api, stripe, monkeypatch):
    monkeypatch.setattr(guias, "require_admin", lambda t: None)
    added = (await api.post("/api/admin/bank", headers=ADMIN, json={
        "image_base64": base64.b64encode(JPG).decode(), "description": "hands closing a water valve under a sink",
        "category": "plumbing"})).json()
    made = []

    async def fake_img(prompt):
        made.append(prompt)
        return JPG

    async def fake_ai(prompt, image_b64=None):
        if "Photo bank" in prompt:  # eleccion de fotos: el paso 1 esta en el banco, el 2 no
            return {"steps": [{"img_id": added["img_id"]}, {"img_id": None, "new_photo": "hands fitting a new tap washer"}]}
        return dict(EASY, steps=[{"title": "Cierra el agua", "detail": "x"}, {"title": "Cambia la junta", "detail": "y"}])
    monkeypatch.setattr(guias, "generate_image", fake_img)
    h = await register(api, "guia@x.it")
    did = await easy_diag(api, h, monkeypatch)
    monkeypatch.setattr(ai, "gemini_json", fake_ai)
    assert (await api.post(f"/api/diagnoses/{did}/guide", headers=h)).status_code == 403  # sin Pro
    await make_pro(api, stripe, h)
    assert (await api.post(f"/api/diagnoses/{did}/guide", headers=h)).status_code == 200
    g = await wait_guide(api, h, did)
    assert g["status"] == "done" and g["steps"][0]["img_id"] == added["img_id"] and g["steps"][1]["img_id"]
    assert len(made) == 1 and "tap washer" in made[0]
    # la foto nueva queda en el banco para todos y se ve sin sesion
    assert await db.img_bank.count_documents({}) == 2
    pic = await api.get(f"/api/bank/{g['steps'][1]['img_id']}")
    assert pic.status_code == 200 and pic.content == JPG and "public" in pic.headers["cache-control"]
    # abrirla otra vez no vuelve a generar nada
    await api.post(f"/api/diagnoses/{did}/guide", headers=h)
    assert len(made) == 1


async def test_new_photos_have_a_monthly_safety_cap(api, stripe, monkeypatch):
    monkeypatch.setattr(guias, "FOTOS_NUEVAS_MES", 1)
    made = []

    async def fake_img(prompt):
        made.append(prompt)
        return JPG

    async def fake_ai(prompt, image_b64=None):
        if "Photo bank" in prompt:
            return {"steps": [{"img_id": None, "new_photo": "a"}, {"img_id": None, "new_photo": "b"}]}
        return dict(EASY, steps=[{"title": "Uno", "detail": "x"}, {"title": "Dos", "detail": "y"}])
    monkeypatch.setattr(guias, "generate_image", fake_img)
    h = await register(api, "tope@x.it")
    await make_pro(api, stripe, h)
    did = await easy_diag(api, h, monkeypatch)
    monkeypatch.setattr(ai, "gemini_json", fake_ai)
    await api.post(f"/api/diagnoses/{did}/guide", headers=h)
    g = await wait_guide(api, h, did)
    assert len(made) == 1 and sum(1 for s in g["steps"] if s["img_id"]) == 1  # el otro paso queda solo con texto


async def test_failed_photo_gives_the_slot_back(api, stripe, monkeypatch):
    monkeypatch.setattr(guias, "FOTOS_NUEVAS_MES", 1)

    async def broken(prompt):
        raise RuntimeError("xAI caido")

    async def fake_ai(prompt, image_b64=None):
        if "Photo bank" in prompt:
            return {"steps": [{"img_id": None, "new_photo": "a"}]}
        return dict(EASY, steps=[{"title": "Uno", "detail": "x"}])
    monkeypatch.setattr(guias, "generate_image", broken)
    h = await register(api, "falla@x.it")
    await make_pro(api, stripe, h)
    did = await easy_diag(api, h, monkeypatch)
    monkeypatch.setattr(ai, "gemini_json", fake_ai)
    await api.post(f"/api/diagnoses/{did}/guide", headers=h)
    g = await wait_guide(api, h, did)
    assert g["steps"][0]["img_id"] is None
    assert await guias._take_new_photo((await me(api, h))["user_id"]) is True  # el hueco se devolvio


async def test_seed_bank_loads_each_photo_once(api, tmp_path):
    import json
    (tmp_path / "a.jpg").write_bytes(JPG)
    (tmp_path / "b.jpg").write_bytes(JPG)
    (tmp_path / "banco.json").write_text(json.dumps([
        {"file": "a.jpg", "category": "plumbing", "description": "hands closing a valve"},
        {"file": "b.jpg", "category": "rare", "description": "boiler gauge"},
        {"file": "missing.jpg", "category": "hvac", "description": "not there"}]))
    assert await guias.seed_bank(tmp_path) == 2
    assert await guias.seed_bank(tmp_path) == 0  # reiniciar no duplica
    recs = {r["seed_file"]: r async for r in db.img_bank.find({}, {"_id": 0})}
    assert set(recs) == {"a.jpg", "b.jpg"}
    assert recs["b.jpg"]["category"] == "general" and recs["a.jpg"]["source"] == "seed"
    pic = await api.get(f"/api/bank/{recs['a.jpg']['img_id']}")
    assert pic.status_code == 200 and pic.content == JPG


def test_initial_bank_manifest_matches_photos():
    import json
    folder = Path(guias.__file__).resolve().parent.parent / "banco_inicial"
    items = json.loads((folder / "banco.json").read_text(encoding="utf-8"))
    files = sorted(p.name for p in folder.glob("*.jpg"))
    assert sorted(i["file"] for i in items) == files and len(files) >= 60
    assert all(i["category"] in ("plumbing", "electrical", "hvac", "masonry", "carpentry", "general") for i in items)
