"""Continue with Google and sending through Gmail (Google's endpoints are faked; nothing leaves the computer)."""
import base64
import urllib.parse

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app import google_auth, mailer, platform
from backend.app.main import app

from .conftest import ADMIN, LEGAL_ENTITY

CLIENT = "123-kira-test.apps.googleusercontent.com"


class FakeResponse:
    def __init__(self, status, data):
        self.status_code, self._data, self.headers = status, data, {"content-type": "application/json"}

    def json(self):
        return self._data


@pytest.fixture()
def google(monkeypatch):
    """A fake keyring, token endpoint, Gmail send endpoint and ID-token check."""
    vault: dict[str, str] = {}

    class Keyring:
        @staticmethod
        def get_password(service, name):
            return vault.get(name)

        @staticmethod
        def set_password(service, name, value):
            vault[name] = value

        @staticmethod
        def delete_password(service, name):
            vault.pop(name, None)

    calls = {"token": [], "send": [], "claims": {"email": "kira-test-google@example.test", "email_verified": True, "given_name": "Kira", "family_name": "Test"}}

    def post(url, data=None, json=None, headers=None, timeout=None):
        if url == google_auth.TOKEN_URL:
            calls["token"].append(data)
            if data["grant_type"] == "refresh_token":
                return FakeResponse(200, {"access_token": "kira-test-access", "expires_in": 3600})
            return FakeResponse(200, {"id_token": "kira-test-id-token", "refresh_token": "kira-test-refresh", "access_token": "a"})
        if url == google_auth.SEND_URL:
            calls["send"].append((json, headers))
            return FakeResponse(200, {"id": "m1"})
        raise AssertionError(url)

    monkeypatch.setattr(google_auth, "_keyring", lambda: Keyring)
    monkeypatch.setattr(google_auth.httpx, "post", post)
    monkeypatch.setattr(google_auth, "_verify_id_token", lambda token, aud: dict(calls["claims"], aud=aud))
    google_auth._access.clear()
    google_auth._states.clear()
    calls["vault"] = vault
    return calls


def _org(client) -> str:
    """The admin's organization; the admin is also made a Kira admin, who alone sees Kira's email settings."""
    _kira_admin(ADMIN["email"])
    return client.get("/api/auth/status").json()["organizations"][0]["slug"]


def _kira_admin(email: str, on: bool = True) -> None:
    from backend.app import platform as plat

    with plat.PlatformSessionLocal() as db:
        db.scalar(select(plat.Identity).where(plat.Identity.email == email)).platform_admin = on
        db.commit()


def _state(location: str) -> dict:
    return dict(urllib.parse.parse_qsl(urllib.parse.urlparse(location).query))


def test_continue_with_google_waits_for_a_client(anonymous, google):
    assert anonymous.get("/api/auth/status").json()["google_ready"] is False
    r = anonymous.get("/api/auth/google/start", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/login?google=not_configured"


def test_an_admin_sets_up_the_google_client(client, google):
    org = _org(client)
    assert client.put("/api/kira/email/google", json={"client_id": "nope", "client_secret": "s"}).status_code == 422
    r = client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    assert r.status_code == 200 and r.json()["google"]["ready"] is True
    assert r.json()["redirect_uri"].endswith("/api/auth/google/callback")
    assert google["vault"]["client_secret"] == "kira-test-secret"
    with platform.PlatformSessionLocal() as pdb:  # the secret never reaches the database
        assert "kira-test-secret" not in str([s.value for s in pdb.scalars(select(platform.PlatformSetting))])
    assert client.get("/api/auth/status").json()["google_ready"] is True


def test_continue_with_google_signs_up_someone_new(client, google):
    _kira_admin(ADMIN["email"])
    client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    with TestClient(app) as browser:
        start = browser.get("/api/auth/google/start?purpose=signup", follow_redirects=False)
        q = _state(start.headers["location"])
        assert start.headers["location"].startswith(google_auth.AUTH_URL) and q["client_id"] == CLIENT and q["scope"] == "openid email profile"
        back = browser.get(f"/api/auth/google/callback?state={q['state']}&code=kira-test-code", follow_redirects=False)
        assert back.status_code == 303 and back.headers["location"] == "/join/business"
        status = browser.get("/api/auth/status").json()
        assert status["identity"]["email"] == "kira-test-google@example.test" and status["identity"]["first_name"] == "Kira"
        # The state works once.
        again = browser.get(f"/api/auth/google/callback?state={q['state']}&code=kira-test-code", follow_redirects=False)
        assert again.headers["location"] == "/login?google=expired"


def test_continue_with_google_signs_in_a_member(client, google):
    _kira_admin(ADMIN["email"])
    client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    google["claims"]["email"] = ADMIN["email"]
    with TestClient(app) as browser:
        q = _state(browser.get("/api/auth/google/start", follow_redirects=False).headers["location"])
        back = browser.get(f"/api/auth/google/callback?state={q['state']}&code=c", follow_redirects=False)
        assert back.headers["location"] == f"/@{LEGAL_ENTITY}/home"
        assert browser.get("/api/auth/status").json()["user"]["email"] == ADMIN["email"]


def test_unverified_google_emails_are_refused(client, google):
    _kira_admin(ADMIN["email"])
    client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    google["claims"]["email_verified"] = False
    with TestClient(app) as browser:
        q = _state(browser.get("/api/auth/google/start", follow_redirects=False).headers["location"])
        back = browser.get(f"/api/auth/google/callback?state={q['state']}&code=c", follow_redirects=False)
        assert back.headers["location"] == "/login?google=unverified"
        assert browser.get("/api/auth/status").json()["identity"] is None


def test_gmail_sends_the_sign_in_links(client, google):
    org = _org(client)
    client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    google["claims"]["email"] = "kira-test-sender@example.test"
    start = client.get("/api/kira/email/gmail/connect", follow_redirects=False)
    q = _state(start.headers["location"])
    assert "gmail.send" in q["scope"] and q["access_type"] == "offline" and q["prompt"] == "consent"
    back = client.get(f"/api/auth/google/callback?state={q['state']}&code=c", follow_redirects=False)
    assert back.headers["location"] == "/kira/email?google=connected"
    assert google["vault"]["gmail_refresh_token"] == "kira-test-refresh"
    settings = client.get("/api/kira/email").json()
    assert settings["sending"] == "gmail" and settings["google"]["gmail_sender"] == "kira-test-sender@example.test"
    # A sign-in link now goes out through the Gmail API, from the connected account.
    with TestClient(app) as browser:
        r = browser.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"})
        assert r.json()["sent"] is True
    body, headers = google["send"][-1]
    assert headers["Authorization"] == "Bearer kira-test-access"
    raw = base64.urlsafe_b64decode(body["raw"]).decode()
    assert "To: admin@example.test" in raw and "From: Kira <kira-test-sender@example.test>" in raw and "Welcome Back to Kira" in raw
    # Disconnecting goes back to the outbox.
    assert client.delete("/api/kira/email/gmail").json()["sending"] == ""


def test_only_admins_see_email_settings(client, member, google):
    org = _org(client)
    assert member.get("/api/kira/email").status_code in (403, 404)


def test_onboarding_and_notifications_mailboxes(client, google):
    """Two senders, as Kira has onboarding@kira.local: sign-in links and invitations always go from the onboarding
    mailbox; a notification goes from the notifications mailbox (or onboarding while that isn't connected)."""
    from backend.app import mailer, platform

    org = _org(client)
    client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "kira-test-secret"})
    for mailbox, address in (("onboarding", "kira-test-onboarding@example.test"), ("notifications", "kira-test-notifications@example.test")):
        google["claims"]["email"] = address
        start = client.get(f"/api/kira/email/gmail/connect?mailbox={mailbox}&hint={address}", follow_redirects=False)
        q = _state(start.headers["location"])
        assert q["login_hint"] == address
        assert client.get(f"/api/auth/google/callback?state={q['state']}&code=c", follow_redirects=False).status_code == 303
    senders = client.get("/api/kira/email").json()["google"]["gmail_senders"]
    assert senders == {"onboarding": "kira-test-onboarding@example.test", "notifications": "kira-test-notifications@example.test"}
    with TestClient(app) as browser:
        assert browser.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"}).json()["sent"] is True
    raw = base64.urlsafe_b64decode(google["send"][-1][0]["raw"]).decode()
    assert "From: Kira <kira-test-onboarding@example.test>" in raw
    with platform.PlatformSessionLocal() as pdb:
        assert mailer.send(pdb, "admin@example.test", "Kira test notification", "<p>x</p>", "x", mailbox="notifications").sent
        pdb.commit()
    raw = base64.urlsafe_b64decode(google["send"][-1][0]["raw"]).decode()
    assert "From: Kira <kira-test-notifications@example.test>" in raw
    # Without a notifications mailbox, a notification goes from the onboarding one.
    client.delete("/api/kira/email/gmail?mailbox=notifications")
    with platform.PlatformSessionLocal() as pdb:
        assert mailer.send(pdb, "admin@example.test", "Kira test notification", "<p>x</p>", "x", mailbox="notifications").sent
        pdb.commit()
    raw = base64.urlsafe_b64decode(google["send"][-1][0]["raw"]).decode()
    assert "From: Kira <kira-test-onboarding@example.test>" in raw
    assert client.get("/api/kira/email/gmail/connect?mailbox=other", follow_redirects=False).status_code == 422


def test_email_settings_are_hidden_from_organization_admins(client, google):
    """Kira's email settings are Kira's, not an organization's: an organization admin who isn't a Kira admin is told
    there's nothing there, and can't connect a mailbox."""
    _kira_admin(ADMIN["email"], False)
    assert client.get("/api/kira/email").status_code == 404
    assert client.put("/api/kira/email/google", json={"client_id": CLIENT, "client_secret": "s"}).status_code == 404
    assert client.get("/api/kira/email/gmail/connect", follow_redirects=False).status_code == 404
    assert client.post("/api/kira/email/test", json={}).status_code == 404
    _kira_admin(ADMIN["email"])
    assert client.get("/api/kira/email").status_code == 200
