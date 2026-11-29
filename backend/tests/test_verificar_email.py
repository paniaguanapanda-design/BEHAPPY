"""Verificacion del email al crear la cuenta: codigo de 6 digitos, solo una vez."""
import re

import pytest

from test_preregistro import api, clean_db, register, server  # noqa: F401
from behappy import mail  # noqa: E402


@pytest.fixture
def mailbox(monkeypatch):
    sent = []

    async def fake_send(to, subject, text, html):
        sent.append({"to": to, "subject": subject, "text": text, "html": html})
        return True

    monkeypatch.setenv("RESEND_API_KEY", "test")
    monkeypatch.setenv("EMAIL_FROM", "Be Happy <no-reply@be-happyapp.com>")
    monkeypatch.setattr(mail, "send_email", fake_send)
    return sent


def code_in(mail_item) -> str:
    return re.search(r"\b(\d{6})\b", mail_item["text"]).group(1)


async def new_account(api, email):
    r = await api.post("/api/auth/register", json={"email": email, "password": "secret123", "name": "Ana", "language": "it"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


async def test_new_account_is_blocked_until_email_is_confirmed(api, mailbox):
    h = await new_account(api, "ana@example.com")
    assert mailbox[-1]["subject"].startswith("Conferma") and mailbox[-1]["to"] == "ana@example.com"
    me = await api.get("/api/auth/me", headers=h)
    assert me.status_code == 200 and me.json()["email_verified"] is False
    blocked = await api.get("/api/diagnoses/quota", headers=h)
    assert blocked.status_code == 403 and blocked.json()["detail"] == "email_not_verified"

    wrong = "000000" if code_in(mailbox[-1]) != "000000" else "111111"
    assert (await api.post("/api/auth/email/verify", json={"code": wrong}, headers=h)).status_code == 400

    ok = await api.post("/api/auth/email/verify", json={"code": code_in(mailbox[-1])}, headers=h)
    assert ok.status_code == 200 and ok.json()["user"]["email_verified"] is True
    assert (await api.get("/api/diagnoses/quota", headers=h)).status_code == 200


async def test_code_works_only_once(api, mailbox):
    h = await new_account(api, "una@example.com")
    code = code_in(mailbox[-1])
    assert (await api.post("/api/auth/email/verify", json={"code": code}, headers=h)).status_code == 200
    assert (await api.post("/api/auth/email/verify", json={"code": code}, headers=h)).status_code == 200  # ya verificada
    assert (await api.get("/api/diagnoses/quota", headers=h)).status_code == 200


async def test_resend_sends_a_new_code_with_a_limit(api, mailbox):
    h = await new_account(api, "reenvio@example.com")
    for _ in range(3):
        assert (await api.post("/api/auth/email/resend", headers=h)).status_code == 200
    assert (await api.post("/api/auth/email/resend", headers=h)).status_code == 429
    assert len(mailbox) == 4  # el de alta + 3 reenvios


async def test_without_email_service_accounts_are_not_blocked(api, monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    h = await register(api, "sin-correo@example.com")
    assert (await api.get("/api/diagnoses/quota", headers=h)).status_code == 200


async def test_existing_accounts_without_the_field_are_not_blocked(api):
    from behappy import core
    h = await register(api, "antigua@example.com")
    await core.db.users.update_one({"email": "antigua@example.com"}, {"$unset": {"email_verified": ""}})
    assert (await api.get("/api/diagnoses/quota", headers=h)).status_code == 200
