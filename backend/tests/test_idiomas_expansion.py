"""Expansion a Francia y Portugal: idiomas soportados y seguridad de gas en frances y portugues."""
from test_preregistro import server  # noqa: F401
from behappy import core, diagnosis  # noqa: E402


def norm(**r):
    base = {"category": "plumbing", "difficulty": "easy", "steps": [{"title": "x", "detail": "y"}]}
    return diagnosis.normalize_diagnosis({**base, **r})


def test_normalize_lang_accepts_supported_languages_only():
    assert core.normalize_lang("fr") == "fr"
    assert core.normalize_lang("PT") == "pt"
    assert core.normalize_lang("es") == "es"
    assert core.normalize_lang("de") == "it"  # sin soporte: respaldo
    assert core.normalize_lang(None) == "it"
    assert core.normalize_lang("xx", default="es") == "es"


def test_fr_and_pt_are_known_to_the_diagnosis_translator():
    assert core.LANG_NAME["fr"] == "French"
    assert core.LANG_NAME["pt"] .startswith("European Portuguese")


def test_french_gas_fault_is_forced_to_expert():
    r = norm(object="Chaudière murale qui ne chauffe plus", title_es="Caldera parada", title_it="Caldaia ferma")
    assert r["difficulty"] == "expert"


def test_portuguese_gas_heater_is_forced_to_expert():
    r = norm(object="Esquentador a gás com fuga", title_es="Calentador", title_it="Scaldabagno")
    assert r["difficulty"] == "expert"


def test_chauffe_eau_is_forced_to_expert():
    r = norm(object="Chauffe-eau électrique qui fuit", title_es="Termo", title_it="Scaldabagno")
    assert r["difficulty"] == "expert"


def test_cobro_email_in_french_and_portuguese():
    from behappy import membership
    s_fr, t_fr, _ = membership.cobro_email("Luc", "01/02/2027", "fr")
    s_pt, t_pt, _ = membership.cobro_email("Rui", "01/02/2027", "pt")
    assert "période gratuite" in t_fr and "be-happyapp.com/fr/abbonamento" in t_fr
    assert "período grátis" in t_pt and "be-happyapp.com/pt/abbonamento" in t_pt


def test_store_and_login_emails_have_fr_pt():
    from behappy import stores, web, pro
    for lang in ("fr", "pt"):
        assert set(stores.STORE_EMAIL[lang]) == set(stores.STORE_EMAIL["it"])
        assert lang in web.WEB_LOGIN_EMAIL and lang in pro.DEFAULT_QUICK_REPLIES
        assert len(pro.DEFAULT_QUICK_REPLIES[lang]) == len(pro.DEFAULT_QUICK_REPLIES["it"])


def test_store_country_and_postal_are_global():
    import re
    from behappy import stores
    assert stores.country_code("fr") == "FR" and stores.country_code("jp") == "JP"
    assert stores.country_code("") == "IT" and stores.country_code("xyz") == "IT"
    for cap in ("10121", "75001", "1000-001", "SW1A 1AA", "100-0001"):
        assert re.fullmatch(stores.POSTAL_RE, cap)
    assert not re.fullmatch(stores.POSTAL_RE, "")


def test_english_texts_match_other_languages():
    """Cada diccionario de textos tiene ingles con las mismas claves que el italiano."""
    from behappy import auth, stores, pro, web, membership
    for d in (auth.RESET_EMAIL, stores.STORE_EMAIL, pro.CAT_NAME):
        assert set(d["en"]) == set(d["it"])
    assert len(pro.DEFAULT_QUICK_REPLIES["en"]) == len(pro.DEFAULT_QUICK_REPLIES["it"])
    assert "en" in web.WEB_LOGIN_EMAIL
    subject, text, html = membership.cobro_email("Sam", "01/01/2027", "en")
    assert "free period" in subject and "/en/abbonamento" in text


def test_specialists_are_sectorized_by_country():
    """Un cliente de Paris no alcanza a un especialista de Madrid; cada ciudad solo se ve a si misma."""
    from behappy import geo
    c = {"Paris": (48.857, 2.352), "Madrid": (40.417, -3.704), "Lisboa": (38.722, -9.139), "Roma": (41.903, 12.496)}
    spec = lambda p: {"zone": {"lat": p[0], "lng": p[1], "radius_km": 50}}
    for name, point in c.items():
        assert [n for n, q in c.items() if geo.in_reach(point, spec(q))] == [name]
    assert not geo.in_reach(None, spec(c["Paris"]))
    assert not geo.in_reach(c["Paris"], {})


def test_gps_zone_follows_traveller_but_manual_zone_stays():
    from behappy import geo
    madrid = {"lat": 40.417, "lng": -3.704, "source": "gps"}
    assert geo.gps_zone_is_stale(madrid, (48.857, 2.352))
    assert not geo.gps_zone_is_stale(madrid, (40.45, -3.7))
    assert not geo.gps_zone_is_stale({**madrid, "source": "manual"}, (48.857, 2.352))
