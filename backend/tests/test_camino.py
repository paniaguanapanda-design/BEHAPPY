"""Contador anonimo del camino sin cuenta."""
from datetime import timedelta

from test_panel_admin import admin_token, stats  # noqa: F401
from test_preregistro import api, clean_db, server  # noqa: F401
from behappy import core  # noqa: E402


async def test_counts_without_keeping_who(api):
    for step in ("front", "front", "ask"):
        r = await api.post("/api/camino", json={"step": step}, headers={"X-BeHappy-Device": "device-1234567890"})
        assert r.status_code == 200
    assert (await api.post("/api/camino", json={"step": "otro"})).status_code == 422
    rows = await core.db.path_days.find({}).to_list(10)
    assert {r["step"]: r["n"] for r in rows} == {"front": 2, "ask": 1}
    assert all(set(r) == {"_id", "day", "step", "n"} for r in rows)  # nada que identifique a nadie


async def test_panel_compares_two_weeks(api):
    async def put(back, step, n):
        day = (core.now() - timedelta(days=back)).strftime("%Y-%m-%d")
        await core.db.path_days.insert_one({"_id": f"{day}:{step}", "day": day, "step": step, "n": n})
    p = (await stats(api))["dash"]["path_7d"]
    assert p["since"] is None and p["comparable"] is False and p["now"]["front"] == 0
    await put(0, "front", 10)
    await put(6, "front", 5)
    await put(7, "front", 3)
    p = (await stats(api))["dash"]["path_7d"]
    assert p["now"]["front"] == 15 and p["prev"]["front"] == 3 and p["comparable"] is False
    await put(13, "front", 4)
    await put(14, "front", 100)
    p = (await stats(api))["dash"]["path_7d"]
    assert p["prev"]["front"] == 7 and p["comparable"] is True
