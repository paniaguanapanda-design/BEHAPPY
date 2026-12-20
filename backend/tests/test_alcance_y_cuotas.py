"""Cuotas 1 / 5 / 10, historial solo para Pro y alcance de la IA (casa, vehiculo, jardin u otro; pedir contexto)."""
import uuid
from datetime import timedelta

from test_preregistro import api, clean_db, register, server  # noqa: F401
from test_cuota_diagnosticos import GOOD, wait_done  # noqa: E402
from behappy import ai, diagnosis  # noqa: E402
from behappy.core import db, iso, now  # noqa: E402


async def fake_ai(monkeypatch, result=None):
    async def fake(prompt, image_b64=None):
        return result or GOOD
    monkeypatch.setattr(ai, "gemini_json", fake)


async def make_pro_in_db(api, headers):
    uid = (await api.get("/api/auth/me", headers=headers)).json()["user_id"]
    await db.users.update_one({"user_id": uid}, {"$set": {"pro_until": iso(now() + timedelta(days=20))}})
    return uid


def test_defaults_son_1_5_y_10():
    # Si en Render hay variables QUOTA_DIAG_* el valor real puede ser otro; aqui se comprueban los valores por defecto.
    src = open(diagnosis.__file__, encoding="utf-8").read()
    assert 'QUOTA_DIAG_SIN_CUENTA_MES", "1"' in src
    assert 'QUOTA_DIAG_CLIENTE_MES", "5"' in src
    assert 'QUOTA_DIAG_PRO_MES", "10"' in src


async def test_cuenta_gratis_5_y_pro_10(api):
    free = await register(api, "gratis5@example.com")
    q = (await api.get("/api/diagnoses/quota", headers=free)).json()
    assert q["base"] == diagnosis.QUOTA_CLIENT
    pro = await register(api, "pro10@example.com")
    await make_pro_in_db(api, pro)
    q = (await api.get("/api/diagnoses/quota", headers=pro)).json()
    assert q["base"] == diagnosis.QUOTA_PRO and diagnosis.QUOTA_PRO > diagnosis.QUOTA_CLIENT


async def test_historial_es_de_pro_y_los_diagnosticos_no_se_pierden(api, monkeypatch):
    await fake_ai(monkeypatch)
    h = await register(api, "historial@example.com")
    r = await api.post("/api/diagnose", headers=h, json={"note": "pintar", "language": "es"})
    did = r.json()["diagnosis_id"]
    await wait_done(api, h, did)
    blocked = await api.get("/api/diagnoses", headers=h)
    assert blocked.status_code == 403 and blocked.json()["detail"] == "pro_required"
    assert (await api.get(f"/api/diagnoses/{did}", headers=h)).status_code == 200  # el resultado se ve siempre
    await make_pro_in_db(api, h)
    hist = (await api.get("/api/diagnoses", headers=h)).json()
    assert [d["diagnosis_id"] for d in hist] == [did]  # al hacerse Pro vuelve todo lo anterior


async def test_el_historial_se_puede_abrir_a_todos_con_la_variable(api, monkeypatch):
    monkeypatch.setattr(diagnosis, "HISTORIAL_SOLO_PRO", False)
    h = await register(api, "historial-abierto@example.com")
    assert (await api.get("/api/diagnoses", headers=h)).status_code == 200


def test_el_prompt_cubre_mas_ambitos_y_pide_contexto():
    p = diagnosis.DIAG_PROMPT
    assert '"domain"' in p and "vehicle" in p and "garden" in p
    assert "NEVER invent a diagnosis from a bare photo of an electronic board" in p
    assert "ASK INSTEAD OF GUESSING" in p and '"needs_info"' in p


def test_dominio_fuera_de_casa_no_ofrece_oficio_de_especialista():
    r = diagnosis.normalize_diagnosis({"domain": "garden", "category": "masonry", "title_es": "Azalea con hojas amarillas",
                                       "difficulty": "easy", "steps": [{"title": "a", "detail": "b"}]})
    assert r["domain"] == "garden" and r["category"] == "unknown" and r["difficulty"] == "easy"
    r = diagnosis.normalize_diagnosis({"category": "plumbing", "title_es": "Grifo", "difficulty": "easy"})
    assert r["domain"] == "home" and r["category"] == "plumbing"  # sin dominio = casa
    r = diagnosis.normalize_diagnosis({"domain": "marte", "category": "plumbing", "title_es": "Grifo"})
    assert r["domain"] == "home"


def test_vehiculo_con_frenos_o_direccion_siempre_es_de_taller():
    for text in ("Pastillas de freno gastadas", "Holgura en la dirección", "Airbag encendido", "Perdida de combustible",
                 "Freins qui grincent", "Travões a ranger", "Freni che stridono"):
        r = diagnosis.normalize_diagnosis({"domain": "vehicle", "category": "unknown", "title_es": text, "difficulty": "easy",
                                           "steps": [{"title": "a", "detail": "b"}], "materials": [{"name": "x"}], "tools": ["y"]})
        assert r["difficulty"] == "expert" and r["steps"] == [] and r["materials"] == [] and r["tools"] == [], text
    # Algo no critico (limpiaparabrisas) puede seguir siendo facil
    r = diagnosis.normalize_diagnosis({"domain": "vehicle", "category": "unknown", "title_es": "Escobilla del limpiaparabrisas gastada",
                                       "difficulty": "easy", "steps": [{"title": "a", "detail": "b"}]})
    assert r["difficulty"] == "easy" and r["steps"]


async def test_una_placa_sin_contexto_pide_datos_y_no_inventa(api, monkeypatch):
    vague = {"is_home_problem": True, "domain": "other", "object": "Placa electrónica", "observed": "Una placa sin daños visibles.",
             "title_es": "Placa electrónica", "title_it": "Scheda elettronica", "category": "unknown",
             "description": "No se puede saber qué falla solo con la foto.", "difficulty": "medium",
             "needs_info": True, "questions": ["¿De qué aparato es?", "¿Qué hace mal?"]}
    await fake_ai(monkeypatch, vague)
    h = await register(api, "placa@example.com")
    r = await api.post("/api/diagnose", headers=h, json={"note": "foto de una placa", "language": "es"})
    d = await wait_done(api, h, r.json()["diagnosis_id"])
    assert d["needs_info"] is True and d["recommended_action"] == "inspect" and len(d["questions"]) == 2
    assert d["domain"] == "other" and d["category"] == "unknown"


def test_el_prompt_tiene_modo_consejo_y_ejemplos():
    p = diagnosis.DIAG_PROMPT
    assert '"kind"' in p and "advice" in p and "off_topic" in p
    assert "azalea" in p and "braking" in p and "tap drips" in p
    assert "is_home_problem" not in p  # el nombre confundia a la IA: solo se mantiene en la base de datos


def test_consejo_conserva_ideas_y_no_es_electrodomestico():
    ideas = [{"title": "Galería de cuadros", "detail": "Agrupa 5 cuadros a 15 cm entre sí."}]
    r = diagnosis.normalize_diagnosis({"kind": "advice", "domain": "home", "title_es": "Decorar la pared del salón",
                                       "difficulty": "easy", "is_appliance": True, "steps": ideas, "materials": [{"name": "Marcos"}]})
    assert r["kind"] == "advice" and r["is_home_problem"] is True and r["is_appliance"] is False
    assert r["steps"] == ideas and r["materials"][0]["name"] == "Marcos"
    # Consejo sobre una lavadora: tampoco se vacian los pasos como con una averia de electrodomestico
    r = diagnosis.normalize_diagnosis({"kind": "advice", "title_es": "Cómo cuidar tu lavadora", "difficulty": "easy", "steps": ideas})
    assert r["is_appliance"] is False and r["steps"] == ideas


def test_fuera_de_tema_y_respuestas_antiguas():
    r = diagnosis.normalize_diagnosis({"kind": "off_topic", "title_es": "Receta"})
    assert r["kind"] == "off_topic" and r["is_home_problem"] is False
    # La IA antigua solo decia is_home_problem
    assert diagnosis.normalize_diagnosis({"is_home_problem": False, "title_es": "x"})["kind"] == "off_topic"
    assert diagnosis.normalize_diagnosis({"is_home_problem": True, "title_es": "x"})["kind"] == "fault"
    assert diagnosis.normalize_diagnosis({"title_es": "x"})["kind"] == "fault"
    assert diagnosis.normalize_diagnosis({"kind": "otra cosa", "title_es": "x"})["kind"] == "fault"


def test_consejo_de_coche_con_frenos_sigue_siendo_de_taller():
    r = diagnosis.normalize_diagnosis({"kind": "advice", "domain": "vehicle", "title_es": "Mejorar los frenos del coche",
                                       "difficulty": "easy", "steps": [{"title": "a", "detail": "b"}]})
    assert r["difficulty"] == "expert" and r["steps"] == []


async def test_un_consejo_llega_completo_a_la_app(api, monkeypatch):
    advice = {"kind": "advice", "domain": "home", "object": "Pared del salón", "observed": "El usuario pide ideas.",
              "title_es": "Decorar una pared vacía", "title_it": "Decorare una parete vuota", "category": "painting",
              "description": "Una galería de cuadros llena la pared.", "difficulty": "easy", "recommended_action": "inspect",
              "steps": [{"title": "Galería", "detail": "Agrupa cuadros."}], "materials": [{"name": "Marcos", "quantity": "5"}],
              "needs_info": False, "questions": []}
    await fake_ai(monkeypatch, advice)
    h = await register(api, "consejo@example.com")
    r = await api.post("/api/diagnose", headers=h, json={"note": "como decorar una pared vacia", "language": "es"})
    d = await wait_done(api, h, r.json()["diagnosis_id"])
    assert d["kind"] == "advice" and d["is_home_problem"] is True and d["needs_info"] is False
    assert d["steps"] and d["materials"][0]["name"] == "Marcos"


def test_una_frase_real_dada_por_fuera_de_tema_se_reintenta():
    assert diagnosis.rejects_real_question({"kind": "off_topic"}, "Mi azalea tiene las hojas amarillas")
    assert not diagnosis.rejects_real_question({"kind": "off_topic"}, "hola")  # una palabra suelta si puede ser fuera de tema
    assert not diagnosis.rejects_real_question({"kind": "fault"}, "Mi azalea tiene las hojas amarillas")
    assert not diagnosis.rejects_real_question({"kind": "off_topic"}, None)


async def test_si_la_ia_da_fuera_de_tema_una_frase_real_se_pregunta_otra_vez(api, monkeypatch):
    llamadas = []
    fault = {"kind": "fault", "domain": "garden", "object": "Azalea", "observed": "El usuario dice que tiene las hojas amarillas.",
             "title_es": "Azalea con hojas amarillas", "title_it": "Azalea con foglie gialle", "category": "unknown",
             "description": "Posible exceso de cal en el riego.", "difficulty": "easy", "recommended_action": "inspect",
             "steps": [{"title": "Riega con agua de lluvia", "detail": "Evita el agua del grifo."}], "needs_info": False, "questions": []}

    async def fake(prompt, image_b64=None):
        llamadas.append(prompt)
        return {"kind": "off_topic", "title_es": "x", "difficulty": "easy"} if len(llamadas) == 1 else fault
    monkeypatch.setattr(ai, "gemini_json", fake)
    h = await register(api, "azalea@example.com")
    r = await api.post("/api/diagnose", headers=h, json={"note": "Mi azalea tiene las hojas amarillas", "language": "es"})
    d = await wait_done(api, h, r.json()["diagnosis_id"])
    assert len(llamadas) == 2 and "CORRECTION" in llamadas[1]
    assert d["kind"] == "fault" and d["domain"] == "garden" and d["steps"]
