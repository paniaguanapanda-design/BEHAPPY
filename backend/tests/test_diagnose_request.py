from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import ai, core, pro  # noqa: E402


async def test_text_only_home_request_creates_specialist_diagnosis(api, monkeypatch):
    headers = await register(api, "home-request@example.com")
    received = {}

    async def fake_gemini_json(prompt, image_b64=None):
        received["prompt"] = prompt
        received["image_b64"] = image_b64
        return {
            "is_home_problem": True,
            "is_appliance": False,
            "title_es": "Pintar una habitación",
            "title_it": "Dipingere una stanza",
            "category": "masonry",
            "description": "Solicitud para pintar una habitación.",
            "difficulty": "expert",
            "safety_warnings": [],
            "materials": [],
            "tools": [],
            "steps": [],
        }

    monkeypatch.setattr(ai, "gemini_json", fake_gemini_json)
    response = await api.post(
        "/api/diagnose",
        headers=headers,
        json={"note": "Quiero pintar el dormitorio de azul", "language": "es"},
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "processing"
    import asyncio
    for _ in range(50):  # the analysis runs in the background
        diagnosis = (await api.get(f"/api/diagnoses/{response.json()['diagnosis_id']}", headers=headers)).json()
        if diagnosis.get("status") != "processing":
            break
        await asyncio.sleep(0.02)
    assert diagnosis["status"] == "ready"
    assert diagnosis["category"] == "masonry"
    assert diagnosis["image_path"] is None
    assert received["image_b64"] is None
    assert "Quiero pintar el dormitorio de azul" in received["prompt"]
    stored = await core.db.diagnoses.find_one({"diagnosis_id": diagnosis["diagnosis_id"]})
    assert stored["image_path"] is None
    assert pro.diagnosis_summary(stored)["user_note"] == "Quiero pintar el dormitorio de azul"


async def test_diagnose_requires_photo_or_description(api):
    headers = await register(api, "empty-request@example.com")
    response = await api.post("/api/diagnose", headers=headers, json={"language": "es"})
    assert response.status_code == 422


async def test_text_only_fault_keeps_the_ai_steps(api, monkeypatch):
    """Sin foto, una averia facil se resuelve igual que con foto: la IA da pasos, materiales y herramientas."""
    headers = await register(api, "text-fault@example.com")
    seen = {}

    async def fake_ai_json(prompt, image_b64=None):
        seen["image_b64"] = image_b64
        seen["prompt"] = prompt
        return {
            "is_home_problem": True, "is_appliance": False, "object": "grifo", "observed": "Segun tu descripcion, gotea",
            "recommended_action": "repair", "title_es": "Grifo que gotea", "title_it": "Rubinetto che gocciola",
            "category": "plumbing", "description": "Probable junta gastada.", "difficulty": "easy",
            "safety_warnings": [], "materials": [{"name": "Junta", "quantity": "1"}], "tools": ["Llave inglesa"],
            "steps": [{"title": "Cerrar la llave", "detail": "Cierra el paso de agua."}],
        }

    monkeypatch.setattr(ai, "ai_json", fake_ai_json)
    r = await api.post("/api/diagnose", headers=headers, json={"note": "El grifo de la cocina gotea", "language": "es"})
    assert r.status_code == 200, r.text
    import asyncio
    for _ in range(50):
        d = (await api.get(f"/api/diagnoses/{r.json()['diagnosis_id']}", headers=headers)).json()
        if d.get("status") != "processing":
            break
        await asyncio.sleep(0.02)
    assert d["status"] == "ready"
    assert seen["image_b64"] is None
    assert d["difficulty"] == "easy" and len(d["steps"]) == 1 and d["materials"] and d["tools"]
    assert "The user wrote this message with their problem or question" in seen["prompt"]
    assert "El grifo de la cocina gotea" in seen["prompt"]
    assert "El grifo de la cocina gotea" in seen["prompt"]


def test_urgent_forces_a_technician_and_hides_diy_steps():
    base = {"category": "plumbing", "title_es": "x", "title_it": "x", "difficulty": "easy",
            "steps": [{"title": "a", "detail": "b"}], "materials": [{"name": "m"}], "tools": ["t"]}
    from behappy.diagnosis import normalize_diagnosis
    r = normalize_diagnosis({**base, "urgent": True})
    assert r["urgent"] is True and r["difficulty"] == "expert" and r["steps"] == [] and r["tools"] == []
    r = normalize_diagnosis({**base, "urgent": False})
    assert r["urgent"] is False and r["difficulty"] == "easy" and len(r["steps"]) == 1
    assert normalize_diagnosis({**base, "urgent": "false"})["urgent"] is False
    assert normalize_diagnosis(dict(base))["urgent"] is False
