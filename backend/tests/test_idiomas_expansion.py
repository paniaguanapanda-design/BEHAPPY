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
