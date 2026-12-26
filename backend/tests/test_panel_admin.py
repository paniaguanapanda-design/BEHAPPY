"""Panel de administracion: /api/admin/stats con la clave de admin, y registro de actividad diaria."""
import pytest

from test_preregistro import api, clean_db, make_profile, register, server  # noqa: F401
from behappy import admin, core  # noqa: E402

ADMIN = {"X-Admin-Token": "test-admin-token"}


@pytest.fixture(autouse=True)
def admin_token(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")


async def stats(api):
    r = await api.get("/api/admin/stats", headers=ADMIN)
    assert r.status_code == 200, r.text
    return r.json()


async def test_needs_admin_token(api):
    assert (await api.get("/api/admin/stats")).status_code == 403
    assert (await api.get("/api/admin/stats", headers={"X-Admin-Token": "nope"})).status_code == 403


async def test_counts_users_activity_diagnoses_and_ai(api):
    a = await register(api, "a@example.com")
    b = await register(api, "b@example.com")
    await register(api, "c@example.com", at=None)
    pro = await register(api, "pro@example.com")
    await make_profile(api, pro)
    for h in (a, b, a, a):  # a uses the app several times today: counted once
        assert (await api.get("/api/auth/me", headers=h)).status_code == 200
    me = (await api.get("/api/auth/me", headers=a)).json()
    today = core.now().strftime("%Y-%m-%d")
    for cat, status in (("plumbing", "ready"), ("plumbing", "ready"), ("electrical", "failed")):
        await core.db.diagnoses.insert_one({"diagnosis_id": core.new_id("diag"), "user_id": me["user_id"],
                                            "category": cat, "status": status, "created_at": core.iso(core.now())})
    await core.db.usage.insert_many([{"_id": f"xai:{today}", "count": 7}, {"_id": f"gemini:{today}", "count": 2}])

    s = await stats(api)
    u = s["users"]
    assert u["total"] == 4 and u["new_today"] == 4 and u["new_7d"] == 4 and u["specialists"] == 1
    assert u["active_today"] >= 2 and u["active_7d"] == u["active_today"]  # register + zone also count as use
    assert s["diagnoses"]["today"] == 3 and s["diagnoses"]["failed_7d"] == 1
    assert s["diagnoses"]["top_categories_30d"][0] == {"category": "plumbing", "count": 2}
    assert s["ai"]["grok_today"] == 7 and s["ai"]["gemini_today"] == 2 and s["ai"]["grok_daily_cap"] == 1000
    assert s["specialists"]["total"] == 1
    last = s["series"][-1]
    assert len(s["series"]) == 30 and last["day"] == today
    assert last["new_users"] == 4 and last["diagnoses"] == 3 and last["ai_grok"] == 7


async def test_activity_is_written_once_per_person_and_day(api):
    h = await register(api, "once@example.com", at=None)
    for _ in range(5):
        await api.get("/api/auth/me", headers=h)
    uid = (await api.get("/api/auth/me", headers=h)).json()["user_id"]
    rows = await core.db.activity_days.find({"user_id": uid}).to_list(10)
    assert len(rows) == 1 and rows[0]["day"] == core.now().strftime("%Y-%m-%d")


async def test_lists_specialists_for_the_panel(api):
    h = await register(api, "esp@example.com")
    await make_profile(api, h)
    r = await api.get("/api/admin/specialists")
    assert r.status_code == 403
    r = await api.get("/api/admin/specialists", headers=ADMIN)
    assert r.status_code == 200
    rows = r.json()
    assert len(rows) == 1
    row = rows[0]
    assert row["email"] == "esp@example.com" and row["name"] and row["categories"]
    assert "verification_document" not in row and "avatar" not in row and "document_number" not in row


async def test_days_parameter_is_limited(api):
    r = await api.get("/api/admin/stats?days=500", headers=ADMIN)
    assert len(r.json()["series"]) == 90
    r = await api.get("/api/admin/stats?days=1", headers=ADMIN)
    assert len(r.json()["series"]) == 7


async def test_geo_province_origin_and_retention(api):
    from datetime import timedelta
    torino = await register(api, "geo-torino@example.com", at=None)
    sin_zona = await register(api, "geo-sin-zona@example.com", at=None)
    ref = await register(api, "geo-referido@example.com", at=None)
    me_t = (await api.get("/api/auth/me", headers=torino)).json()
    await core.db.users.update_one({"user_id": me_t["user_id"]},
                                   {"$set": {"zone": {"province": {"code": "TO", "name": "Torino"}}}})
    me_r = (await api.get("/api/auth/me", headers=ref)).json()
    await core.db.users.update_one({"user_id": me_r["user_id"]}, {"$set": {"referido_por": "embajador1"}})
    # Registrado hace 3 dias y vuelto a entrar hoy: cuenta como retenido.
    old = await register(api, "geo-vuelve@example.com", at=None)
    me_old = (await api.get("/api/auth/me", headers=old)).json()
    await core.db.users.update_one({"user_id": me_old["user_id"]},
                                   {"$set": {"created_at": core.iso(core.now() - timedelta(days=3))}})
    hoy = f"{core.now():%Y-%m-%d}"
    await core.db.activity_days.update_one({"_id": f"{hoy}:{me_old['user_id']}"},
                                           {"$set": {"user_id": me_old["user_id"], "day": hoy, "at": core.iso(core.now())}}, upsert=True)

    geo = (await stats(api))["geo"]
    provs = {r["name"]: r["count"] for r in geo["clients_by_province"]}
    assert provs.get("Torino") == 1 and provs.get("Sin ubicación", 0) >= 2
    assert geo["origin_new_30d"]["with_referral"] >= 1
    assert {"code": "embajador1", "count": 1} in geo["origin_new_30d"]["top_referrals"]
    ret = geo["retention_30d"]
    assert ret["cohort"] >= 1 and ret["returned"] >= 1 and 0 <= ret["pct"] <= 100


async def test_dashboard_funnel_feedback_and_blocked_scans(api):
    now_iso = core.iso(core.now())
    today = core.now().strftime("%Y-%m-%d")
    h = await register(api, "dash@example.com")
    me = (await api.get("/api/auth/me", headers=h)).json()
    rows = [
        # dispositivo A sin cuenta: 3 escaneos, uno con respuesta y opinion «si» -> llega al tope
        {"user_id": "anon-A", "status": "ready", "feedback": {"helped": "yes"}},
        {"user_id": "anon-A", "status": "ready"},
        {"user_id": "anon-A", "status": "failed"},
        # dispositivo B: escaneo sin respuesta
        {"user_id": "anon-B", "status": "processing"},
        # dispositivo C: escaneo con respuesta y luego creo cuenta (claim)
        {"user_id": me["user_id"], "from_device": "C", "status": "ready", "feedback": {"helped": "no"}},
        # con cuenta desde el principio: no entra en el embudo sin cuenta
        {"user_id": me["user_id"], "status": "ready", "language": "es"},
    ]
    for r in rows:
        await core.db.diagnoses.insert_one({"diagnosis_id": core.new_id("diag"), "created_at": now_iso, "language": "it", **r})
    await core.db.usage.insert_one({"_id": f"cap_ip:{today}", "count": 4})

    s = await stats(api)
    d = s["dash"]
    assert d["funnel_30d"] == {"scanned": 3, "saw_answer": 2, "hit_cap": 1, "created_account": 1, "came_back": 0, "pro": 0}
    assert d["feedback_30d"]["yes"] == 1 and d["feedback_30d"]["no"] == 1 and d["feedback_30d"]["answered"] == 2
    assert d["feedback_30d"]["ready"] == 4
    assert sum(d["hours_30d"]) == 6 and len(d["hours_30d"]) == 24
    assert d["languages_30d"] == {"it": 5, "es": 1}
    assert d["blocked_today"]["ip"] == 4
    assert s["users"]["anon_today"] == 3 and s["series"][-1]["anon_users"] == 3
    assert len(d["latest"]) == 6 and d["latest"][0]["created_at"] == now_iso
    assert d["after_30d"]["with_account"] == 2


async def test_dashboard_specialists_now(api):
    h = await register(api, "dash-esp@example.com")
    await make_profile(api, h)
    d = (await stats(api))["dash"]["specialists_now"]
    assert d["total"] == 1 and d["no_photos"] == 1 and d["not_verified"] == 1


async def test_diagnosis_list_filters_and_report(api):
    now_iso = core.iso(core.now())
    bad = {"diagnosis_id": "diag_bad", "user_id": "anon-X", "status": "ready", "created_at": now_iso, "language": "it",
           "title_it": "Porta che non chiude", "category": "carpentry", "image_path": "behappy/uploads/x/p.jpg",
           "recommended_action": "inspect", "difficulty": "easy", "steps": [{"title": "a"}], "feedback": {"helped": "no"}}
    failed = {"diagnosis_id": "diag_fail", "user_id": "anon-Y", "status": "failed", "error": "AI analysis failed",
              "created_at": now_iso, "user_note": "perde"}
    ok = {"diagnosis_id": "diag_ok", "user_id": "anon-Z", "status": "ready", "created_at": now_iso, "feedback": {"helped": "yes"}}
    await core.db.diagnoses.insert_many([bad, failed, ok])
    assert (await api.get("/api/admin/diagnoses")).status_code == 403
    r = await api.get("/api/admin/diagnoses?f=no_sirvio", headers=ADMIN)
    assert [x["diagnosis_id"] for x in r.json()["items"]] == ["diag_bad"]
    r = await api.get("/api/admin/diagnoses?f=fallidos", headers=ADMIN)
    assert [x["diagnosis_id"] for x in r.json()["items"]] == ["diag_fail"]
    assert len((await api.get("/api/admin/diagnoses", headers=ADMIN)).json()["items"]) == 3

    rep = (await api.get("/api/admin/diagnoses/diag_bad", headers=ADMIN)).json()
    assert rep["has_photo"] and rep["helped"] == "no" and rep["steps"] == 1 and rep["chats"] == 0
    assert any("otra foto" in h for h in rep["hints"]) and any("técnico" in h for h in rep["hints"])
    rep = (await api.get("/api/admin/diagnoses/diag_fail", headers=ADMIN)).json()
    assert rep["error"] == "AI analysis failed" and rep["user_note"] == "perde"
    assert rep["hints"] == [] and rep["failure"]["cause"] == "La IA no respondió bien" and len(rep["failure"]["fix"]) == 2
    assert (await api.get("/api/admin/diagnoses/nope", headers=ADMIN)).status_code == 404
    assert (await api.get("/api/admin/diagnoses/diag_ok/photo", headers=ADMIN)).status_code == 404


async def test_failed_scans_say_why_and_can_be_marked_reviewed(api):
    from behappy import diagnosis
    now_iso = core.iso(core.now())
    base = {"user_id": "anon-Y", "created_at": now_iso, "language": "it"}
    await core.db.diagnoses.insert_many([
        {**base, "diagnosis_id": "f_stuck", "status": "failed", "error": diagnosis.STUCK_ERROR, "user_note": "perde"},
        {**base, "diagnosis_id": "f_cap", "status": "failed", "error": "Oggi il servizio è molto richiesto: riprova domani."},
        {**base, "diagnosis_id": "p_ai", "status": "processing"},
        {**base, "diagnosis_id": "r_ok", "status": "ready"}])
    assert await diagnosis._fail("p_ai", "AI analysis failed, please retry", "ServerError 503")
    rows = {x["diagnosis_id"]: x for x in (await api.get("/api/admin/diagnoses", headers=ADMIN)).json()["items"]}
    assert "reinició" in rows["f_stuck"]["failure"]["cause"] and rows["f_stuck"]["note"] == "perde"
    assert "tope diario" in rows["f_cap"]["failure"]["cause"] and "no respondió" in rows["p_ai"]["failure"]["cause"]
    assert rows["r_ok"]["failure"] is None
    assert (await api.get("/api/admin/diagnoses/p_ai", headers=ADMIN)).json()["error_detail"] == "ServerError 503"
    assert (await stats(api))["diagnoses"]["failed_7d"] == 3

    url, ids = "/api/admin/diagnoses/reviewed", {"ids": ["f_stuck", "f_cap", "r_ok"]}
    assert (await api.post(url, json=ids)).status_code == 403
    assert (await api.post(url, json=ids, headers=ADMIN)).json() == {"reviewed": 2}  # el que fue bien no se toca
    assert (await stats(api))["diagnoses"]["failed_7d"] == 1
    items = (await api.get("/api/admin/diagnoses?f=fallidos", headers=ADMIN)).json()["items"]
    assert {x["diagnosis_id"]: x["reviewed"] for x in items} == {"f_stuck": True, "f_cap": True, "p_ai": False}


async def test_new_accounts_list_and_person_report(api):
    h = await register(api, "nueva@example.com", at=None)
    me = (await api.get("/api/auth/me", headers=h)).json()
    await core.db.users.update_one({"user_id": me["user_id"]}, {"$set": {"zone": {"province": {"code": "TO", "name": "Torino"}}}})
    await core.db.diagnoses.insert_one({"diagnosis_id": "diag_claimed", "user_id": me["user_id"], "from_device": "D1",
                                        "status": "ready", "created_at": core.iso(core.now()), "title_it": "Rubinetto"})
    assert (await api.get("/api/admin/users/new")).status_code == 403
    items = (await api.get("/api/admin/users/new?days=1", headers=ADMIN)).json()["items"]
    row = next(x for x in items if x["user_id"] == me["user_id"])
    assert row["email"] == "nueva@example.com" and row["province"] == "Torino" and row["via"] == "correo"
    assert row["scans"] == 1 and row["from_scan"] is True and "password_hash" not in row
    person = (await api.get(f"/api/admin/users/{me['user_id']}", headers=ADMIN)).json()
    assert person["diagnoses"][0]["diagnosis_id"] == "diag_claimed" and "password_hash" not in person
    rep = (await api.get("/api/admin/diagnoses/diag_claimed", headers=ADMIN)).json()
    assert rep["owner"]["email"] == "nueva@example.com"
    assert (await api.get("/api/admin/users/nope", headers=ADMIN)).status_code == 404


def test_diagnoses_by_week_country_buckets():
    """Contador semanal por pais: lunes como inicio, idioma->pais, resto a «other», sin datos personales."""
    from datetime import date

    from behappy.stats import diagnoses_by_week_country

    rows = [
        {"created_at": "2026-12-24T10:00:00+00:00", "language": "es"},   # jueves, semana del 21/12
        {"created_at": "2026-12-21T09:00:00+00:00", "language": "fr"},   # lunes de la misma semana
        {"created_at": "2026-12-20T09:00:00+00:00", "language": "pt"},   # domingo: semana anterior
        {"created_at": "2026-12-24T11:00:00+00:00", "language": "en"},   # -> other
        {"created_at": "2026-10-01T11:00:00+00:00", "language": "it"},   # fuera de las 8 semanas
        {"created_at": "basura", "language": "it"},
    ]
    out = diagnoses_by_week_country(rows, date(2026, 12, 24), weeks=8)
    assert len(out) == 8 and out[-1]["week_start"] == "2026-12-21"
    assert out[-1]["total"] == 3 and out[-1]["by_country"] == {"IT": 0, "ES": 1, "FR": 1, "PT": 0, "other": 1}
    assert out[-2]["week_start"] == "2026-12-14" and out[-2]["by_country"]["PT"] == 1
    assert sum(w["total"] for w in out) == 4


async def test_stats_includes_by_week_country(api):
    await core.db.diagnoses.insert_one({"diagnosis_id": core.new_id("diag"), "user_id": "anon-x",
                                        "status": "ready", "language": "pt",
                                        "created_at": core.iso(core.now())})
    weeks = (await stats(api))["diagnoses"]["by_week_country"]
    assert len(weeks) == 8 and weeks[-1]["by_country"]["PT"] >= 1
    assert set(weeks[-1]["by_country"]) == {"IT", "ES", "FR", "PT", "other"}
