"""Accounting firms and their clients the way Kira keeps them (captured live 2026-11-18): a firm's client is an
organization of its own; the firm reaches the client's books through an affiliation; the firm invites the client into
the client's organization; removing the affiliation archives the client's entity (the books are kept)."""
import os
import re

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app import db as books
from backend.app import platform
from backend.app.main import app

from .conftest import link_token


@pytest.fixture(autouse=True)
def _gmail(monkeypatch):
    from backend.app import google_auth, mailer

    monkeypatch.setattr(mailer, "transport", lambda db: "gmail")
    monkeypatch.setattr(google_auth, "send_with_gmail", lambda *a, **k: None)


def _browser() -> TestClient:
    c = TestClient(app)
    c.__enter__()
    return c


def _signed_in(email: str, purpose: str = "signup") -> TestClient:
    c = _browser()
    assert c.post("/api/auth/link", json={"email": email, "purpose": purpose}).status_code == 200
    assert c.post("/api/auth/link/verify", json={"token": link_token(email)}).status_code == 200
    return c


def _invite_token(email: str) -> tuple[str, platform.OutboxEmail]:
    with platform.PlatformSessionLocal() as pdb:
        rec = pdb.scalar(select(platform.OutboxEmail).where(platform.OutboxEmail.to == email).order_by(platform.OutboxEmail.id.desc()))
        pdb.expunge(rec)
    return re.search(r"/start/setup\?t=([A-Za-z0-9_\-]+)", rec.html).group(1), rec


@pytest.fixture()
def firm():
    """Kira Test Firm with one client, Kira Test Client, added by its admin."""
    c = _signed_in("kira-test-firm-admin@example.test", "signup_firm")
    made = c.post("/api/onboard/firm", json={"first_name": "Kira", "last_name": "Firm", "firm_name": "Kira Test Firm", "country": "Malaysia"})
    assert made.status_code == 200, made.text
    slug = made.json()["organization"]
    r = c.post("/api/onboard/company", json={"company_name": "Kira Test Client", "country": "Malaysia", "software": "kira", "firm": slug})
    assert r.status_code == 200, r.text
    yield c, slug, r.json()["slug"]
    c.__exit__(None, None, None)


def test_a_client_is_its_own_organization_reached_through_an_affiliation(firm):
    c, firm_slug, client = firm
    with platform.PlatformSessionLocal() as pdb:
        b = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client))
        org = pdb.get(platform.Organization, b.organization_id)
        assert org.kind == "operator" and org.slug != firm_slug  # not inside the firm
        aff = platform.firm_affiliation(pdb, b)
        assert aff is not None and pdb.get(platform.Organization, aff.firm_id).slug == firm_slug
        assert not pdb.scalars(select(platform.Employee).where(platform.Employee.organization_id == org.id)).all()  # nobody yet
        admin = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-firm-admin@example.test"))
        m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == admin.id, platform.Membership.legal_entity_id == b.id))
        assert m.affiliation_id == aff.id
        assert platform.books_role(pdb, admin.id, m, b) == "admin"
    listed = c.get(f"/api/org/{firm_slug}/clients").json()["clients"]
    assert [x["slug"] for x in listed] == [client] and listed[0]["affiliated"]
    detail = c.get(f"/api/org/{firm_slug}/clients/{client}").json()
    assert detail["client"]["name"] == "Kira Test Client" and detail["client"]["team"] == []
    assert [(p["email"], p["role"], p["locked"]) for p in detail["colleagues"]] == [("kira-test-firm-admin@example.test", "admin", True)]
    # The firm's admin opens the client's books.
    assert c.get("/api/auth/status", headers={"x-kira-legal-entity": client}).json()["legal_entity"]["slug"] == client


def test_inviting_the_client_puts_them_on_their_own_team_not_the_firms(firm):
    c, firm_slug, client = firm
    bad = c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json={"given_name": "Kira", "family_name": "", "email": "x@example.test"})
    assert bad.status_code == 422 and bad.json()["detail"] == "Please enter your client’s last name"
    me = c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json={"given_name": "K", "family_name": "F", "email": "kira-test-firm-admin@example.test"})
    assert me.status_code == 409 and me.json()["detail"] == "You cannot invite yourself to your client’s legal entity"
    msg = "Excited to share Kira Test Client’s finances on Kira! Stay up to date on your finances and monthly reports.\n\nBest,\nKira"
    r = c.post(f"/api/org/{firm_slug}/clients/{client}/invite",
               json={"given_name": "Kira", "family_name": "Client", "email": "kira-test-client-owner@example.test", "role": "client", "message": msg})
    assert r.status_code == 200, r.text
    assert [(p["email"], p["role"], p["status"]) for p in r.json()["client"]["team"]] == [("kira-test-client-owner@example.test", "client", "pending")]
    again = c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json={"given_name": "Kira", "family_name": "Client", "email": "kira-test-client-owner@example.test"})
    assert again.status_code == 409 and again.json()["detail"] == "This person has already been invited"
    token, mail = _invite_token("kira-test-client-owner@example.test")
    assert mail.subject == "Kira from Kira Test Firm has invited you to Kira Test Client on Kira"
    assert "Stay up to date on your finances and monthly reports.<br><br>Best,<br>Kira" in mail.html
    owner = _browser()
    ok = owner.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Client"})
    assert ok.status_code == 200, ok.text
    assert ok.json()["next"] == f"/@{client}/home"
    with platform.PlatformSessionLocal() as pdb:
        b = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client))
        person = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-client-owner@example.test"))
        emp = platform.employee_for(pdb, b.organization_id, person.id)
        assert emp.role == "admin"  # the client owns their organization
        firm_org = pdb.scalar(select(platform.Organization).where(platform.Organization.slug == firm_slug))
        assert platform.employee_for(pdb, firm_org.id, person.id) is None  # and isn't on the firm's team
        m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == person.id, platform.Membership.legal_entity_id == b.id))
        assert m.affiliation_id is None and m.role == "manager"
    # My Dashboard: the client sees their own business organization; the firm sees the firm.
    mine = owner.get("/api/auth/me/organizations").json()["organizations"]
    assert [(o["kind"], o["launch"]) for o in mine] == [("operator", f"/@{client}/home")]
    assert [o["launch"] for o in c.get("/api/auth/me/organizations").json()["organizations"]] == [f"/firm/@{firm_slug}"]
    owner.__exit__(None, None, None)


def _staff(c, firm_slug: str, email: str, role: str) -> TestClient:
    inv = c.post(f"/api/org/{firm_slug}/invitations", json={"email": email, "role": role})
    assert inv.status_code == 200, inv.text
    with platform.PlatformSessionLocal() as pdb:
        rec = pdb.scalar(select(platform.OutboxEmail).where(platform.OutboxEmail.to == email).order_by(platform.OutboxEmail.id.desc()))
        token = re.search(r"\?t=([A-Za-z0-9_\-]+)", rec.html).group(1)
    b = _browser()
    assert b.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Staff"}).status_code == 200
    return b


def _opens(b: TestClient, slug: str) -> str | None:
    """The books role the person gets on `slug`, or None when they can't open it."""
    s = b.get("/api/auth/status", headers={"x-kira-legal-entity": slug}).json()
    return s["user"]["role"] if s.get("legal_entity") and s["legal_entity"]["slug"] == slug else None


def test_firm_roles_and_client_roles_like_kira(firm):
    """Kira: firm Admin / Account Manager / Associate; per client Admin / Accountant / Associate / No Access.
    Firm admins are Admin on every client; others see only clients they've been given; whoever adds a client is its
    Admin; an Account Manager can't make firm admins; an Associate on a client can't comment."""
    c, firm_slug, client = firm
    assert c.post(f"/api/org/{firm_slug}/invitations", json={"email": "x@example.test", "role": "readonly"}).status_code == 422
    staff = _staff(c, firm_slug, "kira-test-firm-staff@example.test", "limited")
    assert _opens(staff, client) is None  # "Can view clients they've been given access to"
    colleagues = {p["email"]: p for p in c.get(f"/api/org/{firm_slug}/clients/{client}").json()["colleagues"]}
    sid = colleagues["kira-test-firm-staff@example.test"]["id"]
    assert colleagues["kira-test-firm-staff@example.test"]["role"] == "noaccess"
    assert colleagues["kira-test-firm-staff@example.test"]["firm_role"] == "limited"
    admin_id = colleagues["kira-test-firm-admin@example.test"]["id"]
    assert c.put(f"/api/org/{firm_slug}/clients/{client}/colleagues/{admin_id}", json={"role": "associate"}).status_code == 409
    for role, books_role in (("accountant", "member"), ("admin", "admin"), ("associate", "associate")):
        r = c.put(f"/api/org/{firm_slug}/clients/{client}/colleagues/{sid}", json={"role": role})
        assert r.status_code == 200, r.text
        assert _opens(staff, client) == books_role
    # Associate: "Accounting and Pay access. Cannot comment or share."
    q = {"query": "mutation($k: String!, $t: String!) { add_category_comment(key: $k, text: $t) { id } }", "variables": {"k": "x", "t": "Kira test"}}
    refused = staff.post("/api/graphql", json=q, headers={"x-kira-legal-entity": client}).json()
    assert refused["errors"][0]["message"] == "Your role on this client can’t comment or share."
    assert c.put(f"/api/org/{firm_slug}/clients/{client}/colleagues/{sid}", json={"role": "noaccess"}).status_code == 200
    assert _opens(staff, client) is None
    # An Associate can't add clients or colleagues.
    assert staff.post("/api/onboard/company", json={"company_name": "X", "country": "Malaysia", "software": "kira", "firm": firm_slug}).status_code == 403
    assert staff.post(f"/api/org/{firm_slug}/invitations", json={"email": "y@example.test", "role": "limited"}).status_code == 403
    # An Account Manager adds clients (and is their Admin) and colleagues, but no firm admins.
    manager = _staff(c, firm_slug, "kira-test-firm-manager@example.test", "accountmanager")
    assert manager.post(f"/api/org/{firm_slug}/invitations", json={"email": "z@example.test", "role": "admin"}).status_code == 403
    assert manager.post(f"/api/org/{firm_slug}/invitations", json={"email": "kira-test-firm-z@example.test", "role": "limited"}).status_code == 200
    made = manager.post("/api/onboard/company", json={"company_name": "Kira Test Client Two", "country": "Malaysia", "software": "kira", "firm": firm_slug})
    assert made.status_code == 200, made.text
    two = made.json()["slug"]
    assert _opens(manager, two) == "admin" and _opens(manager, client) is None
    assert _opens(c, two) == "admin"  # firm admins: admin on every client
    # Leaving the firm takes the firm's clients away.
    assert c.delete(f"/api/org/{firm_slug}/employees/{sid}").status_code == 200
    with platform.PlatformSessionLocal() as pdb:
        person = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-firm-staff@example.test"))
        assert platform.memberships(pdb, person.id) == []
    staff.__exit__(None, None, None)
    manager.__exit__(None, None, None)


def test_removing_the_affiliation_archives_the_client_and_keeps_its_books(firm):
    c, firm_slug, client = firm
    c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json={"given_name": "Kira", "family_name": "Client", "email": "kira-test-client-two@example.test"})
    token, _ = _invite_token("kira-test-client-two@example.test")
    owner = _browser()
    assert owner.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Client"}).status_code == 200
    renamed = c.patch(f"/api/org/{firm_slug}/clients/{client}", json={"name": "Kira Test Client Sdn Bhd"})
    assert renamed.status_code == 200 and renamed.json()["client"]["name"] == "Kira Test Client Sdn Bhd"
    from backend.app.models import Company

    with books.session_for(client) as bdb:
        assert bdb.scalar(select(Company)).name == "Kira Test Client Sdn Bhd"  # the books know the new name too
    with platform.PlatformSessionLocal() as pdb:  # Kira renames the entity only; the client organization keeps its name
        b = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client))
        assert pdb.get(platform.Organization, b.organization_id).name == "Kira Test Client"
    png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
    logo = c.post(f"/api/org/{firm_slug}/clients/{client}/logo", json={"icon": png})
    assert logo.status_code == 200, logo.text
    assert logo.json()["client"]["icon"].startswith("data:image/")
    bad = c.post(f"/api/org/{firm_slug}/clients/{client}/logo", json={"icon": "not-an-image"})
    assert bad.status_code == 422 and bad.json()["detail"] == "We couldn’t upload the logo. Please try again."
    no_reason = c.post(f"/api/org/{firm_slug}/clients/{client}/remove", json={"reason": "  "})
    assert no_reason.status_code == 422
    gone = c.post(f"/api/org/{firm_slug}/clients/{client}/remove", json={"reason": "Kira test: the engagement ended."})
    assert gone.status_code == 200
    assert c.get(f"/api/org/{firm_slug}/clients").json()["clients"] == []
    assert all(b["slug"] != client for b in c.get("/api/auth/status").json()["legal_entities"])
    assert all(b["slug"] != client for b in owner.get("/api/auth/status").json()["legal_entities"])  # the client too
    with platform.PlatformSessionLocal() as pdb:
        b = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client))
        assert b.archived_at is not None
        aff = pdb.scalar(select(platform.Affiliation).where(platform.Affiliation.legal_entity_id == b.id))
        assert aff.status == "removed" and aff.removed_reason == "Kira test: the engagement ended."
        assert os.path.exists(b.db_url[len("sqlite:///"):])  # the books are kept
    owner.__exit__(None, None, None)


def test_add_entity_puts_a_subsidiary_in_the_clients_organization(firm):
    c, firm_slug, client = firm
    r = c.post(f"/api/org/{firm_slug}/clients/{client}/entities", json={"name": "Kira Test Client Two"})
    assert r.status_code == 200, r.text
    sub = r.json()["slug"]
    with platform.PlatformSessionLocal() as pdb:
        a = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client))
        b = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == sub))
        assert b.organization_id == a.organization_id  # the same client organization
        aff = platform.firm_affiliation(pdb, b)
        assert aff is not None and aff.client_org_id == a.organization_id
        admin = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-firm-admin@example.test"))
        m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == admin.id, platform.Membership.legal_entity_id == b.id))
        assert m.affiliation_id == aff.id
    assert {x["slug"] for x in c.get(f"/api/org/{firm_slug}/clients").json()["clients"]} == {client, sub}


def test_invite_colleague_with_client_roles_like_kira(firm):
    """Kira: Invite Colleague → Firm Role → Assign Clients (a role per client) → "<Name> was given <Role> access to <Firm>";
    the colleague's page lists their clients' roles."""
    c, firm_slug, client = firm
    r = c.post(f"/api/org/{firm_slug}/invitations", json={"email": "kira-test-colleague@example.test", "role": "limited",
                                                          "given_name": "Kira", "family_name": "Colleague",
                                                          "clients": [{"entity": client, "role": "accountant"}]})
    assert r.status_code == 200, r.text
    assert r.json()["message"] == "Kira Colleague was given Associate access to Kira Test Firm"
    cid = r.json()["invited"]
    page = c.get(f"/api/org/{firm_slug}/colleagues/{cid}").json()
    assert page["colleague"]["firm_role"] == "limited" and page["colleague"]["status"] == "pending"
    assert [(x["slug"], x["role"], x["locked"]) for x in page["clients"]] == [(client, "accountant", False)]
    token, _ = _invite_token("kira-test-colleague@example.test")
    who = _browser()
    assert who.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Colleague"}).status_code == 200
    assert _opens(who, client) == "member"  # Accountant
    me = c.get(f"/api/org/{firm_slug}").json()["employees"]
    admin_id = next(p["id"] for p in me if p["you"])
    mine = c.get(f"/api/org/{firm_slug}/colleagues/{admin_id}").json()
    assert [(x["role"], x["locked"]) for x in mine["clients"]] == [("admin", True)]
    bad = c.post(f"/api/org/{firm_slug}/invitations", json={"email": "x2@example.test", "role": "limited", "clients": [{"entity": "nope", "role": "admin"}]})
    assert bad.status_code == 422
    who.__exit__(None, None, None)


def test_colleague_with_client_access_gets_kira_you_are_invited_email(firm):
    """Kira: a colleague given access to a client gets "You're invited — <Inviter> added you to a client on Kira:
    <Client>" with View <Client>; the logo and the inviter's initials travel inside the email (cid: images)."""
    from backend.app import mailer

    c, firm_slug, client = firm
    assert c.post(f"/api/org/{firm_slug}/invitations", json={"email": "kira-test-colleague2@example.test", "role": "limited",
                                                             "clients": [{"entity": client, "role": "associate"}]}).status_code == 200
    _, mail = _invite_token("kira-test-colleague2@example.test")
    with platform.PlatformSessionLocal() as pdb:
        name = pdb.scalar(select(platform.LegalEntity.name).where(platform.LegalEntity.slug == client))
    assert mail.subject.endswith(f"invited you to {name}")
    for words in ("You&#39;re invited", "added you to a client on Kira:", f"View {name}", "cid:kira-logo", "cid:kira-initial-"):
        assert words in mail.html
    msg = mailer.build_message(mail.subject, "Kira <kira-test@example.test>", mail.to, mail.text, mail.html)
    images = [p for p in msg.walk() if p.get_content_type() == "image/png"]
    assert {p["Content-ID"] for p in images} == {"<kira-logo>", f"<{re.search(r'cid:(kira-initial-[A-Z0-9])', mail.html).group(1)}>"}
    assert "cid:" not in mailer.inline_images(mail.html) and "data:image/png;base64," in mailer.inline_images(mail.html)


def test_a_colleague_cannot_be_invited_as_the_client_even_before_joining(firm):
    """Kira' InviteClientModal: "You cannot invite your colleague as a client." for anyone on the firm's team who has
    joined or is still invited (Activated or Initialized); once the invite is revoked they can be invited."""
    c, firm_slug, client = firm
    r = c.post(f"/api/org/{firm_slug}/invitations", json={"email": "kira-test-pending-colleague@example.test", "role": "limited",
                                                          "given_name": "Kira", "family_name": "Pending", "clients": []})
    assert r.status_code == 200, r.text
    cid = r.json()["invited"]
    body = {"given_name": "Kira", "family_name": "Pending", "email": "Kira-Test-Pending-Colleague@example.test", "role": "client"}
    refused = c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json=body)
    assert refused.status_code == 409 and refused.json()["detail"] == "You cannot invite your colleague as a client."
    detail = c.get(f"/api/org/{firm_slug}/clients/{client}").json()  # what the dialog checks against as you type
    assert ("kira-test-pending-colleague@example.test", "pending") in [(p["email"], p["status"]) for p in detail["colleagues"]]
    assert detail["me"]["role"] == "admin"
    assert c.delete(f"/api/org/{firm_slug}/employees/{cid}").status_code == 200  # Revoke the colleague's invite
    assert c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json=body).status_code == 200


def test_view_all_clients_resend_and_revoke_a_client_invitation(firm):
    """Kira' Invite Client → View All Clients: ⋮ Resend Invitation (a fresh link; the old one stops working) and
    Revoke Invitation… → Revoke (the link stops working, the invitee leaves the client's team)."""
    c, firm_slug, client = firm
    r = c.post(f"/api/org/{firm_slug}/clients/{client}/invite",
               json={"given_name": "Kira", "family_name": "Invitee", "email": "kira-test-invitee@example.test", "role": "client"})
    assert r.status_code == 200, r.text
    pid = next(p["id"] for p in r.json()["client"]["team"] if p["email"] == "kira-test-invitee@example.test")
    first, _ = _invite_token("kira-test-invitee@example.test")
    again = c.post(f"/api/org/{firm_slug}/clients/{client}/invitations/{pid}/resend")
    assert again.status_code == 200, again.text
    second, mail = _invite_token("kira-test-invitee@example.test")
    assert second != first and "Stay up to date on your finances and monthly reports." in mail.text
    gone = c.delete(f"/api/org/{firm_slug}/clients/{client}/invitations/{pid}")
    assert gone.status_code == 200 and gone.json()["client"]["team"] == []
    late = _browser()
    assert late.post("/api/auth/invite/accept", json={"token": second, "first_name": "Kira", "last_name": "Invitee"}).status_code != 200
    assert c.delete(f"/api/org/{firm_slug}/clients/{client}/invitations/{pid}").status_code == 404
    late.__exit__(None, None, None)


def test_books_sidebar_knows_a_firm_session_like_kira(firm):
    """Kira' sidebar: someone who reaches the client's books through their firm (isAffiliatedSession) gets
    Invite Client when they may invite (Admin on the client); the client's own team gets Add Team Member."""
    c, firm_slug, client = firm
    mine = c.get("/api/auth/status", headers={"x-kira-legal-entity": client}).json()["legal_entity"]
    assert (mine["affiliated"], mine["can_invite_client"], mine["firm"]) == (True, True, firm_slug)
    manager = _staff(c, firm_slug, "kira-test-account-manager@example.test", "accountmanager")
    if _opens(manager, client):  # an Account Manager is not Admin on the client unless given it
        theirs = manager.get("/api/auth/status", headers={"x-kira-legal-entity": client}).json()["legal_entity"]
        assert theirs["affiliated"] and not theirs["can_invite_client"]
    manager.__exit__(None, None, None)
    r = c.post(f"/api/org/{firm_slug}/clients/{client}/invite",
               json={"given_name": "Kira", "family_name": "Owner", "email": "kira-test-sidebar-owner@example.test", "role": "client"})
    assert r.status_code == 200, r.text
    token, _ = _invite_token("kira-test-sidebar-owner@example.test")
    owner = _browser()
    assert owner.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Owner"}).status_code == 200
    own = owner.get("/api/auth/status", headers={"x-kira-legal-entity": client}).json()["legal_entity"]
    assert (own["affiliated"], own["can_invite_client"]) == (False, False)
    owner.__exit__(None, None, None)
