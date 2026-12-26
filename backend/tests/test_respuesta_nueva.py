"""Pantalla de respuesta nueva: titulo corto, coste total gratis, otra solucion y pasos por correo. La IA es de mentira."""
import asyncio
import uuid

import pytest
from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import ai, core, diagnosis, mail  # noqa: E402

STEPS = [{"title": "Cierra el agua", "detail": "Llave de paso."}, {"title": "Cambia la junta", "detail": "Pon una igual."}]
OTHER = {"title": "El cartucho gastado", "detail": "Si sigue, no era la junta.", "steps": [{"title": "Saca el cartucho", "detail": "Con la llave."}],
         "difficulty": "easy"}


async def put(user_id, **extra):
    did = f"d-{uuid.uuid4().hex[:8]}"
    await core.db.diagnoses.insert_one({"diagnosis_id": did, "user_id": user_id, "status": "ready", "language": "es", "kind": "fault",
                                        "domain": "home", "category": "plumbing", "difficulty": "easy", "object": "grifo",
                                        "short_title": "Junta gastada", "title_es": "Grifo que gotea - cambiar la junta", "title_it": "Rubinetto",
                                        "steps": STEPS, "materials": [{"name": "Junta", "quantity": "1", "price_eur": 2.5}, {"name": "Grasa", "quantity": "1", "price_eur": 3}],
                                        "tools": ["Llave"], "safety_warnings": ["Cierra la llave de paso."], "created_at": core.iso(core.now()), **extra})
    return did


async def uid(api, h):
    return (await api.get("/api/auth/me", headers=h)).json()["user_id"]


@pytest.fixture
def brain(monkeypatch):
    calls = []

    async def fake(prompt, image_b64=None):
        calls.append(prompt)
        await asyncio.sleep(0.05)
        if isinstance(fake.answer, Exception):
            raise fake.answer
        return dict(fake.answer)
    fake.answer, fake.calls = OTHER, calls
    monkeypatch.setattr(ai, "ai_json", fake)
    return fake


def anon():
    dev = uuid.uuid4().hex
    return {"X-BeHappy-Device": dev}, f"anon-{dev}"


async def test_total_gratis_pero_no_el_precio_de_cada_pieza(api):
    h, owner = anon()
    d = (await api.get(f"/api/diagnoses/{await put(owner)}", headers=h)).json()
    assert d["cost_total"] == 5.5 and d["cost_locked"] and all("price_eur" not in m for m in d["materials"])
    half = await put(owner, materials=[{"name": "Junta", "price_eur": 2.5}, {"name": "Grasa"}])
    assert (await api.get(f"/api/diagnoses/{half}", headers=h)).json()["cost_total"] is None


async def test_titulo_en_los_idiomas_sin_titulo_largo(api):
    h, owner = anon()
    did = await put(owner, language="fr", short_title="Joint usé")
    d = (await api.get(f"/api/diagnoses/{did}?lang=fr", headers=h)).json()
    assert d["title"] == "Joint usé" and d["short_title"] == "Joint usé"


async def test_otra_solucion_una_sola_vez_y_sin_gastar(api, brain):
    h, owner = anon()
    did = await put(owner)
    a, b = await asyncio.gather(*(api.post(f"/api/diagnoses/{did}/other?lang=es", headers=h) for _ in range(2)))
    assert sorted([a.status_code, b.status_code]) == [200, 409] and len(brain.calls) == 1
    assert "Cambia la junta" in brain.calls[0]
    r = await api.post(f"/api/diagnoses/{did}/other", headers=h)
    assert r.json() == {"title": OTHER["title"], "detail": OTHER["detail"], "steps": OTHER["steps"], "expert": False} and len(brain.calls) == 1
    assert (await api.get("/api/diagnoses/quota", headers=h)).json()["remaining"] == 1
    assert "other_run" not in (await api.get(f"/api/diagnoses/{did}", headers=h)).json()


async def test_otra_solucion_es_privada(api, brain):
    _, owner = anon()
    h2, _ = anon()
    assert (await api.post(f"/api/diagnoses/{await put(owner)}/other", headers=h2)).status_code == 404 and not brain.calls


@pytest.mark.parametrize("extra", [{"difficulty": "expert"}, {"title": "Fuga de gas"}, {"steps": []},
                                   {"steps": [{"title": "Abre la caldera", "detail": "y mira"}]}])
async def test_lo_peligroso_nunca_lleva_pasos(api, brain, extra):
    brain.answer = {**OTHER, **extra}
    h, owner = anon()
    r = (await api.post(f"/api/diagnoses/{await put(owner)}/other", headers=h)).json()
    assert r["expert"] is True and r["steps"] == []


async def test_un_caso_de_experto_no_llama_a_la_ia(api, brain):
    h, owner = anon()
    r = await api.post(f"/api/diagnoses/{await put(owner, difficulty='expert', steps=[])}/other", headers=h)
    assert r.json()["expert"] is True and not brain.calls


async def test_si_la_ia_falla_se_puede_repetir(api, brain):
    brain.answer = RuntimeError("caida")
    h, owner = anon()
    did = await put(owner)
    assert (await api.post(f"/api/diagnoses/{did}/other", headers=h)).status_code == 503
    brain.answer = OTHER
    assert (await api.post(f"/api/diagnoses/{did}/other", headers=h)).status_code == 200


async def test_responder_sin_cuenta(api):
    h, owner = anon()
    did = await put(owner)
    assert (await api.post(f"/api/diagnoses/{did}/feedback", headers=h, json={"helped": "no"})).status_code == 200
    assert (await api.get(f"/api/diagnoses/{did}", headers=h)).json()["feedback"]["helped"] == "no"


async def test_pasos_por_correo_solo_a_su_cuenta(api, monkeypatch):
    box = []

    async def fake(to, subject, text, html):
        box.append((to, subject, text, html))
        return True
    monkeypatch.setattr(mail, "send_email", fake)
    h = await register(api, "pasos@example.com")
    did = await put(await uid(api, h), short_title="Junta <b>gastada</b>")
    assert (await api.post(f"/api/diagnoses/{did}/email?lang=es", headers=h)).status_code == 200
    to, subject, text, html = box[0]
    assert to == "pasos@example.com" and "Cierra el agua" in text and "Junta, Grasa, Llave" in text and "<b>gastada" not in html
    other = await register(api, "ajeno@example.com")
    assert (await api.post(f"/api/diagnoses/{did}/email", headers=other)).status_code == 403
    a, _ = anon()
    assert (await api.post(f"/api/diagnoses/{did}/email", headers=a)).status_code == 401
    empty = await put(await uid(api, h), steps=[])
    assert (await api.post(f"/api/diagnoses/{empty}/email", headers=h)).status_code == 400
    assert len(box) == 1


def test_la_ia_no_puede_escribir_campos_nuestros():
    r = diagnosis.normalize_diagnosis({"kind": "fault", "short_title": "x" * 200, "difficulty": "easy"})
    assert len(r["short_title"]) == 80
