import pytest
"""The organization pages work the way Kira' do (recorded 2026-11-15 at my.kira.local/organization/@slug)."""
import os

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app import db as books
from backend.app import platform
from backend.app.main import app
from backend.app.models import Account

from .conftest import ADMIN, LEGAL_ENTITY, sign_in


def _org(client) -> dict:
    status = client.get("/api/auth/status").json()
    assert status["organizations"], status
    slug = status["organizations"][0]["slug"]
    r = client.get(f"/api/org/{slug}")
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(autouse=True)
def _gmail(monkeypatch):
    """Invitations go out through the organization's Gmail; here a stand-in Gmail that always accepts (the message is
    still kept in the outbox table, where these tests read the link)."""
    from backend.app import google_auth, mailer

    monkeypatch.setattr(mailer, "transport", lambda db: "gmail")
    monkeypatch.setattr(google_auth, "send_with_gmail", lambda *a, **k: None)


def _invite_token(email: str) -> str:
    import re

    with platform.PlatformSessionLocal() as pdb:
        rec = pdb.scalar(select(platform.OutboxEmail).where(platform.OutboxEmail.to == email).order_by(platform.OutboxEmail.id.desc()))
    assert rec and "/start/setup?t=" in rec.html
    return re.search(r"\?t=([A-Za-z0-9_\-]+)", rec.html).group(1)


def _join(email: str, **invite) -> tuple[TestClient, dict]:
    """A new browser accepting the invitation emailed to `email`."""
    c = TestClient(app)
    c.__enter__()
    token = _invite_token(email)
    info = c.get(f"/api/auth/invite/{token}")
    assert info.status_code == 200 and info.json()["email"] == email
    r = c.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Test"})
    assert r.status_code == 200, r.text
    return c, r.json()


def test_every_legal_entity_has_an_organization_with_its_admin(client):
    data = _org(client)
    assert data["organization"]["name"] and data["me"]["role"] == "admin"
    assert [e["slug"] for e in data["entities"]] == [LEGAL_ENTITY]
    me = next(e for e in data["employees"] if e["you"])
    assert me["email"] == ADMIN["email"] and me["role"] == "admin" and me["default_entity_role"] == "manager"
    assert me["entities"] == [{"slug": LEGAL_ENTITY, "role": "manager"}]
    assert data["role_options"] == {"organization": ["admin", "readonly"], "entity": ["manager", "readonly", "noaccess"]}


def test_inviting_someone_emails_them_and_accepting_signs_them_in(client):
    org = _org(client)["organization"]["slug"]
    r = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-invite@example.test", "role": "readonly",
                                                         "default_entity_role": "manager", "entities": [{"entity": LEGAL_ENTITY, "role": "manager"}]})
    assert r.status_code == 200, r.text
    pending = next(e for e in r.json()["employees"] if e["email"] == "kira-test-invite@example.test")
    assert pending["status"] == "pending" and pending["entities"] == [{"slug": LEGAL_ENTITY, "role": "manager"}]
    dup = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-invite@example.test"})
    assert dup.status_code == 409 and dup.json()["detail"] == "kira-test-invite@example.test has already been invited to your team."
    c, out = _join("kira-test-invite@example.test")
    assert out["next"] == f"/@{LEGAL_ENTITY}/home"
    status = c.get("/api/auth/status").json()
    assert status["user"]["role"] == "member" and [b["slug"] for b in status["legal_entities"]] == [LEGAL_ENTITY]
    assert c.get("/api/budgets").status_code == 200
    # The link works once; afterwards it reads as used (Kira: "This invitation has already been used").
    token = _invite_token("kira-test-invite@example.test")
    again = c.post("/api/auth/invite/accept", json={"token": token})
    assert again.status_code == 409 and again.json()["code"] == "invite_accepted"
    assert TestClient(app).get(f"/api/auth/invite/{token}").json()["code"] == "invite_accepted"
    after = next(e for e in _org(client)["employees"] if e["email"] == "kira-test-invite@example.test")
    assert after["status"] == "active" and after["name"] == "Kira Test"


def test_read_only_members_can_look_but_not_change(client):
    org = _org(client)["organization"]["slug"]
    client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-ro@example.test", "role": "readonly",
                                                     "default_entity_role": "readonly", "entities": [{"entity": LEGAL_ENTITY, "role": "readonly"}]})
    c, _ = _join("kira-test-ro@example.test")
    assert c.get("/api/auth/status").json()["user"]["role"] == "readonly"
    assert c.get("/api/budgets").status_code == 200
    r = c.post("/api/parties", json={"name": "Kira Test Vendor", "kind": "vendor"})
    assert r.status_code == 403 and r.json()["code"] == "read_only"
    g = c.post("/api/graphql", json={"query": "mutation { update_settings(input: {fiscal_year_start: 3}) { fiscal_year_start } }"})
    assert "read-only" in g.json()["errors"][0]["message"]
    q = c.post("/api/graphql", json={"query": "{ settings { fiscal_year_start } }"})
    assert "errors" not in q.json(), q.json()
    # Customers / Vendors Edit mode: Kira gives a Read Only role no View | Edit; the books refuse its edits too.
    for m in ("mutation { update_transaction(id: 1, input: {category_account_id: 1}) { transaction { id } } }",
              "mutation { update_transactions(updates: [{id: 1, category_account_id: 1}]) { updated } }"):
        e = c.post("/api/graphql", json={"query": m}).json()
        assert "read-only" in e["errors"][0]["message"], e
    # A Read Only organization role can't change the organization.
    assert c.patch(f"/api/org/{org}", json={"name": "Kira Test Org"}).status_code == 403


def test_roles_change_and_an_organization_keeps_an_admin(client):
    data = _org(client)
    org, me = data["organization"]["slug"], data["me"]["id"]
    assert client.patch(f"/api/org/{org}/employees/{me}", json={"role": "readonly"}).status_code == 409
    assert client.delete(f"/api/org/{org}/employees/{me}").status_code == 409
    r = client.patch(f"/api/org/{org}/employees/{me}", json={"default_entity_role": "readonly"})
    assert r.status_code == 200 and next(e for e in r.json()["employees"] if e["you"])["default_entity_role"] == "readonly"
    # You can't leave an entity with nobody in it.
    assert client.put(f"/api/org/{org}/employees/{me}/entities/{LEGAL_ENTITY}", json={"role": "noaccess"}).status_code == 409


def test_entity_access_and_removal(client):
    org = _org(client)["organization"]["slug"]
    client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-m@example.test", "role": "readonly", "default_entity_role": "manager"})
    c, _ = _join("kira-test-m@example.test")
    emp = next(e for e in _org(client)["employees"] if e["email"] == "kira-test-m@example.test")
    r = client.put(f"/api/org/{org}/employees/{emp['id']}/entities/{LEGAL_ENTITY}", json={"role": "readonly"})
    assert next(e for e in r.json()["employees"] if e["id"] == emp["id"])["entities"] == [{"slug": LEGAL_ENTITY, "role": "readonly"}]
    assert c.get("/api/auth/status").json()["user"]["role"] == "readonly"
    assert client.delete(f"/api/org/{org}/employees/{emp['id']}").status_code == 200
    assert c.get("/api/budgets").status_code in (403, 409)


def test_revoking_an_invitation_kills_its_link(client):
    org = _org(client)["organization"]["slug"]
    client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-revoke@example.test"})
    token = _invite_token("kira-test-revoke@example.test")
    emp = next(e for e in _org(client)["employees"] if e["email"] == "kira-test-revoke@example.test")
    assert client.post(f"/api/org/{org}/invitations/{emp['id']}/resend").status_code == 200
    assert _invite_token("kira-test-revoke@example.test") != token
    assert client.delete(f"/api/org/{org}/invitations/{emp['id']}").status_code == 200
    with TestClient(app) as c:
        assert c.get(f"/api/auth/invite/{_invite_token('kira-test-revoke@example.test')}").status_code == 404


def test_adding_an_entity_gives_the_team_their_default_roles(client):
    org = _org(client)["organization"]["slug"]
    client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-d@example.test", "role": "readonly", "default_entity_role": "readonly"})
    c, _ = _join("kira-test-d@example.test")
    r = client.post(f"/api/org/{org}/entities", json={"name": "Kira Test Entity", "country": "Malaysia"})
    assert r.status_code == 200, r.text
    slug = r.json()["created"]
    entity = next(e for e in r.json()["entities"] if e["slug"] == slug)
    assert entity["setup"] == "choose" and entity["members"] == 2
    d = next(e for e in r.json()["employees"] if e["email"] == "kira-test-d@example.test")
    assert {"slug": slug, "role": "readonly"} in d["entities"]
    with books.session_for(slug) as bdb:
        from backend.app.models import Company

        assert bdb.scalar(select(Company)).currency == "MYR"
    assert slug in [b["slug"] for b in c.get("/api/auth/status").json()["legal_entities"]]


def test_start_over_empties_the_books_and_keeps_a_copy(client):
    org = _org(client)["organization"]["slug"]
    slug = client.post(f"/api/org/{org}/entities", json={"name": "Kira Test Reset"}).json()["created"]
    with books.session_for(slug) as bdb:
        bdb.add(Account(code="9999", name="Kira Test Account", type="asset"))
        bdb.commit()
    assert client.post(f"/api/org/{org}/entities/{slug}/reset", json={"reason": ""}).status_code == 422
    r = client.post(f"/api/org/{org}/entities/{slug}/reset", json={"reason": "Kira Test start over"})
    assert r.status_code == 200, r.text
    assert r.json()["backup"].startswith(f"{slug}.before-start-over-")
    assert os.path.exists(os.path.join(books.LEGAL_ENTITY_DIR, r.json()["backup"]))
    with books.session_for(slug) as bdb:
        assert bdb.scalar(select(func.count()).select_from(Account)) == 0
    assert next(e for e in r.json()["entities"] if e["slug"] == slug)["setup"] == "choose"


def test_organization_profile_updates(client):
    org = _org(client)["organization"]["slug"]
    assert client.patch(f"/api/org/{org}", json={"name": ""}).status_code == 422
    assert client.patch(f"/api/org/{org}", json={"website": "not a url"}).status_code == 422
    r = client.patch(f"/api/org/{org}", json={"name": "Kira Test Org", "website": "https://kira.example"})
    assert r.json()["organization"]["name"] == "Kira Test Org"


def test_signing_up_makes_an_organization_named_after_the_legal_entity(anonymous):
    r = anonymous.post("/api/auth/link", json={"email": "kira-test-new@example.test", "purpose": "signup"})
    assert r.status_code == 200
    from backend.app.onboarding import BUSINESS_TYPES

    from .conftest import link_token

    anonymous.post("/api/auth/link/verify", json={"token": link_token("kira-test-new@example.test")})
    made = anonymous.post("/api/onboard/company", json={"first_name": "Kira", "last_name": "Test", "company_name": "Kira Test Books", "business_types": [BUSINESS_TYPES[0]]})
    assert made.status_code == 200, made.text
    status = anonymous.get("/api/auth/status").json()
    assert status["organizations"] == [{"slug": status["legal_entities"][0]["slug"], "name": "Kira Test Books", "kind": "operator", "role": "admin", "icon": ""}]


def test_invitation_chat_flow_like_kira(client):
    """Kira' /welcome?t= invitation: ReadInvitation, Sign in with Email (accept), confirm the name (UpdateUser);
    a used link offers "Create a New Link" (a sign-in link to the invited email); an unknown token can't be read."""
    org = _org(client)["organization"]["slug"]
    ok = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-chat@example.test", "role": "readonly", "default_entity_role": "readonly",
                                                         "entities": [{"entity": LEGAL_ENTITY, "role": "readonly"}]})
    assert ok.status_code == 200, ok.text
    token = _invite_token("kira-test-chat@example.test")
    anon = TestClient(app)
    info = anon.get(f"/api/auth/invite/{token}").json()
    assert info["email"] == "kira-test-chat@example.test" and info["organization"]
    assert anon.get("/api/auth/invite/not-a-real-token").status_code == 404
    assert anon.get("/api/auth/invite/not-a-real-token").json()["detail"] == "Sorry, we could not read your invitation."
    assert anon.post("/api/auth/invite/link", json={"token": token}).status_code == 404  # not used yet
    accepted = anon.post("/api/auth/invite/accept", json={"token": token})
    assert accepted.status_code == 200, accepted.text
    assert anon.patch("/api/auth/me/name", json={"first_name": "Kira", "last_name": ""}).status_code == 422
    named = anon.patch("/api/auth/me/name", json={"first_name": "Kira", "last_name": "Chat"})
    assert named.status_code == 200 and named.json()["identity"]["first_name"] == "Kira"
    member = next(e for e in _org(client)["employees"] if e["email"] == "kira-test-chat@example.test")
    assert member["status"] == "active" and member["name"] == "Kira Chat" and member["role"] == "readonly"
    link = TestClient(app).post("/api/auth/invite/link", json={"token": token})
    assert link.status_code == 200
    assert TestClient(app).patch("/api/auth/me/name", json={"first_name": "A", "last_name": "B"}).status_code == 401


def test_invite_email_failure_shows_the_reason(client, monkeypatch):
    """Kira: an invite exists only once it's sent. A failed send answers "Couldn't send invite. <why>" and leaves
    nothing behind; a failed resend answers "The invite was not resent. <why>" and the link already sent keeps working."""
    import smtplib

    from backend.app import mailer

    org = _org(client)["organization"]["slug"]
    ok = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-resend@example.test"})
    assert ok.status_code == 200, ok.text
    first_link = _invite_token("kira-test-resend@example.test")
    pending = next(e for e in ok.json()["employees"] if e["email"] == "kira-test-resend@example.test")

    monkeypatch.setattr(mailer, "transport", lambda db: "smtp")
    monkeypatch.setattr(mailer, "is_configured", lambda db: True)
    monkeypatch.setattr(mailer, "config", lambda db: {"host": "127.0.0.1", "port": 1, "user": "", "sender": "kira@example.test", "security": "none"})

    class Refusing:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def send_message(self, msg):
            raise smtplib.SMTPRecipientsRefused({msg["To"]: (550, b"5.1.1 The email account that you tried to reach does not exist.")})

    monkeypatch.setattr(smtplib, "SMTP", Refusing)
    r = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-nobody@example.test"})
    assert r.status_code == 502
    assert r.json()["detail"] == ("Couldn’t send invite. The mail server refused kira-test-nobody@example.test "
                                  "(550 5.1.1 The email account that you tried to reach does not exist.).")
    assert not any(e["email"] == "kira-test-nobody@example.test" for e in _org(client)["employees"])

    again = client.post(f"/api/org/{org}/invitations/{pending['id']}/resend")
    assert again.status_code == 502 and again.json()["detail"].startswith("The invite was not resent. The mail server refused")
    from fastapi.testclient import TestClient as _TC

    assert _TC(app).get(f"/api/auth/invite/{first_link}").status_code == 200  # the first link still works
    assert mailer.failure_text(ConnectionRefusedError("refused"), "x@example.test").startswith("Kira couldn't reach the mail server.")


def test_no_connected_gmail_means_no_invite(client, monkeypatch):
    """Kira always emails an invitation: without a connected Gmail, Send Invite says so and invites nobody."""
    from backend.app import mailer

    org = _org(client)["organization"]["slug"]
    monkeypatch.setattr(mailer, "transport", lambda db: "")
    r = client.post(f"/api/org/{org}/invitations", json={"email": "kira-test-nomail@example.test"})
    assert r.status_code == 503 and "Kira can’t send email right now" in r.json()["detail"]
    assert not any(e["email"] == "kira-test-nomail@example.test" for e in _org(client)["employees"])
