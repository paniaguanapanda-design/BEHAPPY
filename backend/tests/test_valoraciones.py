"""Valoraciones desde la app: estrellas de la app, «¿te ha servido?» del diagnostico y preguntas del servicio."""
import pytest

from test_preregistro import api, clean_db, register, server  # noqa: F401
from test_especialistas_pro import pro, pushes, settle  # noqa: F401
from behappy import core  # noqa: E402


async def test_app_feedback_one_per_person_and_validation(api):
    h = await register(api, "afb-uno@example.com")
    assert (await api.get("/api/app-feedback/mine", headers=h)).json() == {"feedback": None}
    r = await api.post("/api/app-feedback", headers=h, json={"stars": 4, "uses": ["diagnosis", "chat", "diagnosis"],
                                                             "helped": "yes", "comment": "  Muy   útil  "})
    assert r.status_code == 200, r.text
    assert r.json()["uses"] == ["chat", "diagnosis"] and r.json()["comment"] == "Muy útil"
    r = await api.post("/api/app-feedback", headers=h, json={"stars": 5, "uses": [], "helped": None})
    assert r.status_code == 200 and r.json()["stars"] == 5
    mine = (await api.get("/api/app-feedback/mine", headers=h)).json()["feedback"]
    assert mine["stars"] == 5 and mine["helped"] is None
    assert await core.db.app_feedback.count_documents({}) == 1
    assert (await api.post("/api/app-feedback", headers=h, json={"stars": 3, "uses": ["juegos"]})).status_code == 422
    assert (await api.post("/api/app-feedback", headers=h, json={"stars": 3, "helped": "quizá"})).status_code == 422
    assert (await api.post("/api/app-feedback", headers=h, json={"stars": 6})).status_code == 422
    assert (await api.post("/api/app-feedback", json={"stars": 3})).status_code in (401, 403)


async def test_diagnosis_helped_is_answered_by_its_owner_and_can_change(api):
    h = await register(api, "diag-helped@example.com")
    other = await register(api, "diag-otro@example.com")
    me = (await api.get("/api/auth/me", headers=h)).json()
    await core.db.diagnoses.insert_one({"diagnosis_id": "diag_helped", "user_id": me["user_id"], "category": "plumbing",
                                        "status": "ready", "created_at": core.iso(core.now())})
    assert (await api.post("/api/diagnoses/diag_helped/feedback", headers=other, json={"helped": "no"})).status_code == 404
    assert (await api.post("/api/diagnoses/diag_helped/feedback", headers=h, json={"helped": "tal vez"})).status_code == 422
    r = await api.post("/api/diagnoses/diag_helped/feedback", headers=h, json={"helped": "partly"}); assert r.status_code == 200, r.text
    assert (await api.post("/api/diagnoses/diag_helped/feedback", headers=h, json={"helped": "yes"})).status_code == 200
    doc = await core.db.diagnoses.find_one({"diagnosis_id": "diag_helped"}, {"_id": 0, "feedback": 1})
    assert doc["feedback"]["helped"] == "yes"


async def test_specialist_review_accepts_service_questions(api, pushes):
    h, s = await pro(api, "valoracion-esp@example.com")
    c = await register(api, "valoracion-cli@example.com")
    cid = (await api.post("/api/conversations", headers=c, json={"specialist_id": s["specialist_id"]})).json()["conversation_id"]
    await api.post(f"/api/conversations/{cid}/messages", headers=c, json={"text": "Ciao"})
    await settle()
    await core.db.conversations.update_one({"conversation_id": cid}, {"$set": {"first_reply_at": core.iso(core.now())}})
    url = f"/api/specialists/{s['specialist_id']}/reviews"
    bad = await api.post(url, headers=c, json={"rating": 5, "on_time": "pronto"})
    assert bad.status_code == 422
    ok = await api.post(url, headers=c, json={"rating": 5, "comment": "Bien", "on_time": "yes", "fair_price": "unsure",
                                              "would_hire_again": "yes", "resolved": "pending"})
    assert ok.status_code == 200, ok.text
    stored = await core.db.reviews.find_one({"user_id": (await api.get("/api/auth/me", headers=c)).json()["user_id"]},
                                            {"_id": 0})
    assert stored["on_time"] == "yes" and stored["resolved"] == "pending" and stored["would_hire_again"] == "yes"
    # Tambien se puede valorar sin contestar las preguntas nuevas: la valoracion sigue funcionando igual.
    c2 = await register(api, "valoracion-cli2@example.com")
    cid2 = (await api.post("/api/conversations", headers=c2, json={"specialist_id": s["specialist_id"]})).json()["conversation_id"]
    await api.post(f"/api/conversations/{cid2}/messages", headers=c2, json={"text": "Hola"})
    await settle()
    await core.db.conversations.update_one({"conversation_id": cid2}, {"$set": {"first_reply_at": core.iso(core.now())}})
    plain = await api.post(url, headers=c2, json={"rating": 3})
    assert plain.status_code == 200, plain.text
    stored2 = await core.db.reviews.find_one({"user_id": (await api.get("/api/auth/me", headers=c2)).json()["user_id"]},
                                             {"_id": 0})
    assert "on_time" not in stored2
