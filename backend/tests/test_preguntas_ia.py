"""Si la IA no sabe que es o que le pasa, pregunta; la persona responde y se vuelve a analizar sin gastar otro escaneo."""
import asyncio

from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import ai, diagnosis

VAGUE = {"is_home_problem": True, "object": "Placa electrónica", "observed": "Una placa electrónica sin daños visibles.",
         "description": "No se sabe de qué aparato es.", "recommended_action": "repair", "title_es": "Placa electrónica",
         "title_it": "Scheda elettronica", "category": "electrical", "difficulty": "medium",
         "needs_info": True, "questions": ["¿De qué aparato es?", "¿Qué hace mal?", "¿Desde cuándo?", "¿Huele a quemado?"]}
CLEAR = {"is_home_problem": True, "object": "Placa de lavadora", "observed": "Placa de la lavadora; no enciende.",
         "description": "Probable fallo de la placa.", "recommended_action": "repair", "title_es": "Placa de lavadora",
         "title_it": "Scheda lavatrice", "category": "appliance", "difficulty": "expert", "is_appliance": True,
         "needs_info": False, "questions": []}


def test_questions_are_kept_only_when_the_ai_needs_info():
    r = diagnosis.normalize_diagnosis(dict(VAGUE))
    assert r["needs_info"] is True and len(r["questions"]) == 3 and r["recommended_action"] == "inspect"
    r = diagnosis.normalize_diagnosis({**CLEAR, "questions": ["¿algo?"]})
    assert r["needs_info"] is False and r["questions"] == []
    r = diagnosis.normalize_diagnosis({**VAGUE, "questions": []})  # sin preguntas no se puede preguntar
    assert r["needs_info"] is False


def test_prompt_asks_instead_of_guessing():
    assert "ASK INSTEAD OF GUESSING" in diagnosis.DIAG_PROMPT and '"needs_info"' in diagnosis.DIAG_PROMPT


async def _wait(api, did, headers):
    for _ in range(150):
        d = (await api.get(f"/api/diagnoses/{did}", headers=headers)).json()
        if d.get("status") != "processing":
            return d
        await asyncio.sleep(0.02)
    return d


async def test_answer_reanalyses_without_spending_a_scan(api, monkeypatch):
    headers = await register(api, "preguntas-ia@example.com")
    calls = []

    async def fake_ai_json(prompt, image_b64=None):
        calls.append(prompt)
        return dict(VAGUE) if len(calls) == 1 else dict(CLEAR)

    monkeypatch.setattr(ai, "ai_json", fake_ai_json)
    r = await api.post("/api/diagnose", headers=headers, json={"note": "esto", "language": "es"})
    assert r.status_code == 200, r.text
    did = r.json()["diagnosis_id"]
    d = await _wait(api, did, headers)
    assert d["needs_info"] is True and d["questions"][0] == "¿De qué aparato es?"
    used = (await api.get("/api/diagnoses/quota", headers=headers)).json()["used"]

    r = await api.post(f"/api/diagnoses/{did}/clarify", headers=headers, json={"answer": "Lavadora, no enciende desde ayer"})
    assert r.status_code == 200, r.text
    d = await _wait(api, did, headers)
    assert d["status"] == "ready" and d["needs_info"] is False and d["object"] == "Placa de lavadora"
    assert "Lavadora, no enciende desde ayer" in calls[1] and "¿De qué aparato es?" in calls[1]
    assert (await api.get("/api/diagnoses/quota", headers=headers)).json()["used"] == used
    # Ya no pide mas datos: no se puede volver a preguntar
    r = await api.post(f"/api/diagnoses/{did}/clarify", headers=headers, json={"answer": "otra vez"})
    assert r.status_code == 409


async def test_failed_reanalysis_keeps_the_previous_answer(api, monkeypatch):
    headers = await register(api, "preguntas-fallo@example.com")
    calls = []

    async def fake_ai_json(prompt, image_b64=None):
        calls.append(prompt)
        if len(calls) == 1:
            return dict(VAGUE)
        raise RuntimeError("ia caida")

    monkeypatch.setattr(ai, "ai_json", fake_ai_json)
    did = (await api.post("/api/diagnose", headers=headers, json={"note": "esto", "language": "es"})).json()["diagnosis_id"]
    await _wait(api, did, headers)
    assert (await api.post(f"/api/diagnoses/{did}/clarify", headers=headers, json={"answer": "Caldera"})).status_code == 200
    d = await _wait(api, did, headers)
    assert d["status"] == "ready" and d.get("clarify_error") is True and d["needs_info"] is True


async def test_only_the_owner_can_answer(api, monkeypatch):
    owner = await register(api, "preguntas-dueno@example.com")
    other = await register(api, "preguntas-otro@example.com")

    async def fake_ai_json(prompt, image_b64=None):
        return dict(VAGUE)

    monkeypatch.setattr(ai, "ai_json", fake_ai_json)
    did = (await api.post("/api/diagnose", headers=owner, json={"note": "esto", "language": "es"})).json()["diagnosis_id"]
    await _wait(api, did, owner)
    assert (await api.post(f"/api/diagnoses/{did}/clarify", headers=other, json={"answer": "x"})).status_code == 403
