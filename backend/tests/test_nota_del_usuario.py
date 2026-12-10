"""La nota del usuario manda: si la IA dice que no hubo descripcion, se le vuelve a pedir; una obra nueva no es una averia."""
import asyncio

from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import ai
from behappy.diagnosis import DIAG_PROMPT, ignores_user_note

NOTE = "Voglio mettere un rubinetto su questa traccia, come posso fare."


def test_answer_that_denies_a_present_note_is_flagged():
    r = {"observed": "Tubo verticale en el muro. L'utente non ha fornito una descrizione testuale aggiuntiva.", "description": ""}
    assert ignores_user_note(r, NOTE) is True


def test_answer_that_uses_the_note_is_not_flagged():
    r = {"observed": "Tubo en la pared. Quiere poner un grifo en la traza.", "description": "Es obra nueva."}
    assert ignores_user_note(r, NOTE) is False


def test_no_note_never_flags_anything():
    r = {"observed": "Nessuna descrizione dell'utente.", "description": ""}
    assert ignores_user_note(r, None) is False and ignores_user_note(r, "   ") is False


def test_prompt_treats_new_work_as_advice_not_repair():
    assert "NEW WORK" in DIAG_PROMPT and "THE USER'S NOTE IS THE MAIN QUESTION" in DIAG_PROMPT


async def test_ignored_note_is_asked_again_and_new_work_gets_advice(api, monkeypatch):
    headers = await register(api, "nota-retry@example.com")
    calls = []

    async def fake_ai_json(prompt, image_b64=None):
        calls.append(prompt)
        if len(calls) == 1:  # primera respuesta: ignora la nota
            return {"is_home_problem": True, "observed": "Tubo de desagüe. L'utente non ha fornito una descrizione testuale.",
                    "description": "Tubo dañado.", "recommended_action": "repair", "title_es": "Tubo dañado",
                    "title_it": "Tubo danneggiato", "category": "plumbing", "difficulty": "easy",
                    "steps": [{"title": "Enlucido", "detail": "Repara el muro."}]}
        return {"is_home_problem": True, "observed": "El usuario quiere poner un grifo en la traza del tubo.",
                "description": "Es obra nueva: se puede valorar, pero hay que revisar antes el tipo de tubo y la llave de paso.",
                "recommended_action": "inspect", "action_reason": "Antes de decidir, revisar tubo y pared.",
                "title_es": "Instalar un grifo en la traza", "title_it": "Installare un rubinetto nella traccia",
                "category": "plumbing", "difficulty": "expert", "steps": [], "materials": [], "tools": []}

    monkeypatch.setattr(ai, "ai_json", fake_ai_json)
    r = await api.post("/api/diagnose", headers=headers, json={"note": NOTE, "language": "it"})
    assert r.status_code == 200, r.text
    for _ in range(100):
        d = (await api.get(f"/api/diagnoses/{r.json()['diagnosis_id']}", headers=headers)).json()
        if d.get("status") != "processing":
            break
        await asyncio.sleep(0.02)
    assert len(calls) == 2 and "CORRECTION" in calls[1] and NOTE in calls[1]
    assert d["status"] == "ready" and d["recommended_action"] == "inspect" and d["steps"] == []
