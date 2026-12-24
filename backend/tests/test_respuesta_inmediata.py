"""La IA responde siempre al momento: nunca pregunta. Si no se sabe el fallo exacto, da una solucion para cada sintoma."""
from test_preregistro import api, clean_db, register, server  # noqa: F401
from test_cuota_diagnosticos import wait_done  # noqa: E402
from behappy import ai, diagnosis, informe_pdf

CAUSES = [{"title": "Pierde agua por la tuerca", "detail": "La junta esta gastada.", "fix": "Cierra la valvula y aprieta la tuerca.", "difficulty": "easy"},
          {"title": "No calienta", "detail": "Hay aire dentro.", "fix": "Purga el radiador.", "difficulty": "easy"},
          {"title": "El tubo esta roto", "detail": "Corrosion.", "fix": "Suelda el tubo.", "difficulty": "expert"},
          {"title": "Una de mas", "detail": "", "fix": "x", "difficulty": "easy"}]
VALVE = {"kind": "fault", "domain": "home", "object": "Válvula de radiador", "observed": "Una válvula sin daños visibles.",
         "description": "Es la válvula del radiador. No se ve ningún daño.", "recommended_action": "inspect", "category": "plumbing",
         "title_es": "Válvula de radiador", "title_it": "Valvola del termosifone", "difficulty": "easy",
         "safety_warnings": ["Cierra la válvula."], "possible_causes": CAUSES}


def norm(**kw):
    return diagnosis.normalize_diagnosis({**VALVE, **kw})


def test_el_prompt_no_pregunta_ni_adivina():
    p = diagnosis.DIAG_PROMPT
    assert "NEVER ASK, NEVER GUESS" in p and '"possible_causes"' in p
    assert "needs_info" not in p and '"questions"' not in p
    p.format(lang="Italian", cats=[], extra="")  # las llaves del esquema estan bien escapadas


def test_una_solucion_por_sintoma_y_nunca_preguntas():
    r = norm(needs_info=True, questions=["¿Qué le pasa?"])
    assert r["needs_info"] is False and "questions" not in r
    assert [c["title"] for c in r["possible_causes"]] == [c["title"] for c in CAUSES[:3]]
    assert r["possible_causes"][0]["fix"] and r["possible_causes"][2]["fix"] == ""  # lo de experto no lleva instrucciones


def test_sin_instrucciones_cuando_es_peligroso():
    fixes = lambda r: [c["fix"] for c in r["possible_causes"] if c["fix"]]  # noqa: E731
    assert fixes(norm()) and not fixes(norm(difficulty="expert")) and not fixes(norm(urgent=True))
    assert not fixes(norm(title_es="Caldera de gas", object="Caldera de gas"))
    assert not fixes(norm(category="electrical", difficulty="medium"))
    # Electrodomesticos: se explica lo facil, lo demas es del tecnico
    washer = [{"title": "No desagua", "detail": "Filtro sucio.", "fix": "Limpia el filtro.", "difficulty": "easy"},
              {"title": "No gira", "detail": "Correa rota.", "fix": "Cambia la correa.", "difficulty": "medium"}]
    assert fixes(norm(title_es="Lavadora", title_it="Lavatrice", object="Lavadora", is_appliance=True, possible_causes=washer)) == ["Limpia el filtro."]
    brakes = [{"title": "Chirría al frenar", "detail": "Pastillas de freno gastadas.", "fix": "Cambia las pastillas.", "difficulty": "easy"},
              {"title": "Rueda baja", "detail": "Pierde aire.", "fix": "Hínchala.", "difficulty": "easy"}]
    r = norm(domain="vehicle", title_es="Rueda de coche", title_it="Ruota", object="Rueda", observed="", description="", possible_causes=brakes)
    assert [c["fix"] for c in r["possible_causes"]] == ["", "Hínchala."]


def test_consejos_fotos_ilegibles_y_datos_raros():
    assert norm(kind="advice")["possible_causes"] == [] and norm(kind="off_topic")["possible_causes"] == []
    assert norm(photo_unclear=True)["photo_unclear"] is False  # si sabe que objeto es, la foto se entiende
    r = norm(photo_unclear=True, object="")
    assert r["photo_unclear"] is True and r["possible_causes"] == []
    assert norm(photo_unclear="false")["photo_unclear"] is False
    assert norm(possible_causes="x")["possible_causes"] == [] and norm(possible_causes=["x", {"fix": "y"}, None])["possible_causes"] == []


async def test_responde_a_la_primera_y_traduce_las_causas(api, monkeypatch):
    h = await register(api, "respuesta@example.com")
    calls = []

    async def fake(prompt, image_b64=None):
        calls.append(prompt)
        return {"possible_causes": [{"title": "Perde acqua", "detail": "d", "fix": "f"}]} if prompt.startswith("Translate") else dict(VALVE)

    monkeypatch.setattr(ai, "ai_json", fake)
    did = (await api.post("/api/diagnose", headers=h, json={"note": "valvula", "language": "es"})).json()["diagnosis_id"]
    d = await wait_done(api, h, did)
    assert d["status"] == "ready" and d["needs_info"] is False and len(d["possible_causes"]) == 3 and len(calls) == 1
    it = (await api.get(f"/api/diagnoses/{did}?lang=it", headers=h)).json()
    assert it["possible_causes"][0]["title"] == "Perde acqua"


async def test_si_no_da_solucion_se_le_pide_otra_vez(api, monkeypatch):
    h = await register(api, "solucion@example.com")
    empty = {**VALVE, "possible_causes": [], "photo_unclear": True}
    answers = []

    async def fake(prompt, image_b64=None):
        r = answers.pop(0)
        if isinstance(r, Exception):
            raise r
        return dict(r)

    monkeypatch.setattr(ai, "ai_json", fake)
    for second, causes in ((VALVE, 3), (empty, 0), (RuntimeError("ia caida"), 0)):
        answers[:] = [empty, second]
        did = (await api.post("/api/diagnose", headers=h, json={"note": "valvula", "language": "es"})).json()["diagnosis_id"]
        d = await wait_done(api, h, did)
        assert d["status"] == "ready" and len(d["possible_causes"]) == causes and not answers
    assert not diagnosis.lacks_solution(norm(possible_causes=[], difficulty="expert"))
    assert not diagnosis.lacks_solution(norm(possible_causes=[], steps=[{"title": "a", "detail": "b"}]))


def test_el_informe_pdf_incluye_las_causas():
    d = {**norm(), "title": "Válvula", "created_at": "2026-12-24T10:00:00+00:00"}
    fn = informe_pdf.build_pdf
    assert len(fn(d, "es")) > len(fn({**d, "possible_causes": []}, "es"))
