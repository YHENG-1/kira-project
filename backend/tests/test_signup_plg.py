"""Signing up the way Kira' PLG app does it (PlgSignupApp, read 2026-11-15): choose your software → chart of
accounts (Auto Create or Manual Upload) → company profile → banks & cards → other financial systems → activate.
Firms sign up at /join/accountant, create the firm, and land on their client list. AutoCount's API is faked here."""
import base64

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app import autocount, bukku
from backend.app import db as books
from backend.app import platform
from backend.app.main import app
from backend.app.models import Account, JournalEntry

from .conftest import link_token

PROFILE = {"first_name": "Kira", "last_name": "Tester", "company_name": "Kira Test Kedai Sdn Bhd", "website": "kedai.example",
           "phone": "+60 12-345 6789", "business_types": ["Food & Beverage"], "country": "Malaysia"}


def _signed_up(email: str, purpose: str = "signup") -> tuple[TestClient, str]:
    c = TestClient(app)
    c.__enter__()
    assert c.post("/api/auth/link", json={"email": email, "purpose": purpose}).status_code == 200
    v = c.post("/api/auth/link/verify", json={"token": link_token(email)})
    assert v.status_code == 200, v.text
    return c, v.json()["next"]


@pytest.fixture()
def owner():
    c, nxt = _signed_up("kira-test-plg@example.test")
    assert nxt == "/join/business"
    yield c
    c.__exit__(None, None, None)


def _count(slug: str, model) -> int:
    with books.session_for(slug) as bdb:
        return bdb.scalar(select(func.count()).select_from(model)) or 0


def test_start_fresh_auto_create_makes_kiras_chart_and_walks_the_steps(owner):
    r = owner.post("/api/onboard/company", json={**PROFILE, "software": "kira", "chart_source": "gifted"})
    assert r.status_code == 200, r.text
    slug = r.json()["slug"]
    assert r.json()["onboard_step"] == "banks"
    h = {"x-kira-legal-entity": slug}
    assert _count(slug, Account) > 50
    status = owner.get("/api/auth/status").json()
    assert status["legal_entity"]["onboard_step"] == "banks" and status["legal_entity"]["setup"] == "importing"
    # Leaving and coming back resumes the step (Kira' checkpoint).
    with platform.PlatformSessionLocal() as pdb:
        from backend.app.auth import landing_path

        ident = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-plg@example.test"))
        assert landing_path(pdb, ident) == f"/join/business/@{slug}"
    conns = owner.get("/api/onboard/connections", headers=h).json()
    assert conns["banks"][0]["key"] == "rhb" and not conns["banks"][0]["connected"]
    assert conns["other"][0]["key"] == "autocount" and not conns["other"][0]["connected"]
    assert owner.post("/api/onboard/step", json={"step": "other"}, headers=h).json()["onboard_step"] == "other"
    assert owner.post("/api/onboard/step", json={"step": "chart_upload"}, headers=h).status_code == 400
    done = owner.post("/api/onboard/activate", headers=h).json()
    assert done["next"] == f"/@{slug}/home"
    status = owner.get("/api/auth/status").json()
    assert status["legal_entity"]["onboard_step"] == "" and status["legal_entity"]["setup"] == "done"
    assert owner.post("/api/onboard/activate", headers=h).status_code == 409


def test_company_info_needs_a_country_and_the_rest_like_kira(owner):
    assert owner.post("/api/onboard/company", json={**PROFILE, "software": "kira", "country": ""}).json()["detail"] == "Please fill out all required fields"
    assert owner.post("/api/onboard/company", json={**PROFILE, "software": "kira", "first_name": ""}).json()["detail"] == "Please enter your first name"
    assert owner.get("/api/onboard/countries").json()[0] == "Malaysia"


def test_manual_upload_waits_for_the_csv_then_moves_on(owner):
    slug = owner.post("/api/onboard/company", json={**PROFILE, "software": "kira", "chart_source": "manual"}).json()["slug"]
    h = {"x-kira-legal-entity": slug}
    assert _count(slug, Account) == 0
    assert owner.get("/api/auth/status").json()["legal_entity"]["onboard_step"] == "chart_upload"
    assert owner.post("/api/onboard/step", json={"step": "banks"}, headers=h).status_code == 409
    template = owner.get("/api/onboard/chart/template")
    assert template.status_code == 200 and template.text.startswith("Number,Name,Type,Detail Type,Description,Parent Number")
    csv = "Number,Name,Type\n1000,Kira Test Bank,Bank\n4000,Kira Test Sales,Income\n6000,Kira Test Rent,Expense\n"
    up = owner.post("/api/onboard/chart/upload", json={"filename": "chart.csv", "file_base64": base64.b64encode(csv.encode()).decode()}, headers=h)
    assert up.status_code == 200, up.text
    approved = owner.post("/api/onboard/chart/approve", json={"removed": []}, headers=h).json()
    assert approved["category_count"] >= 3 and approved["onboard_step"] == "banks"


def test_bukku_is_connected_first_and_its_chart_imported_with_the_cutover_date(owner, monkeypatch):
    accounts = {"accounts": [
        {"id": 1, "code": "3000", "name": "Cash at Bank", "type": "current_assets", "system_type": "bank_cash", "balance": 5000.0, "parent_id": None, "children": []},
        {"id": 2, "code": "6000", "name": "Operating Expenses", "type": "expenses", "system_type": None, "balance": None, "parent_id": None, "children": []},
    ]}
    store = {}
    monkeypatch.setattr(bukku, "_get", lambda server, path, sub, token, params=None: accounts)
    monkeypatch.setattr(bukku, "save_token", lambda b, s, t: store.__setitem__((b, s), t))
    check = owner.post("/api/onboard/bukku/check", json={"subdomain": "kedai", "token": "kira-test-token"})
    assert check.status_code == 200 and check.json()["accounts"] == 2
    bad = owner.post("/api/onboard/company", json={**PROFILE, "software": "bukku", "bukku_subdomain": "kedai", "bukku_token": "kira-test-token"})
    assert bad.json()["detail"] == "Choose the date Kira takes over your books."
    r = owner.post("/api/onboard/company", json={**PROFILE, "software": "bukku", "bukku_subdomain": "kedai", "bukku_token": "kira-test-token",
                                                  "cutover_date": "2026-01-01"})
    assert r.status_code == 200, r.text
    slug = r.json()["slug"]
    assert store == {(slug, "kedai"): "kira-test-token"} and r.json()["onboard_step"] == "banks"
    state = owner.get("/api/onboard/state", headers={"x-kira-legal-entity": slug}).json()
    assert state["ledger_source"] == "bukku" and state["books_start_at"] == "2026-01-01"
    with books.session_for(slug) as bdb:
        assert bdb.scalar(select(Account).where(Account.name == "Cash at Bank")).subtype == "bank"


def test_a_firm_signs_up_creates_the_firm_and_adds_a_client(monkeypatch):
    c, nxt = _signed_up("kira-test-firm@example.test", "signup_firm")
    assert nxt == "/join/accountant"
    assert c.post("/api/onboard/firm", json={"first_name": "Kira", "last_name": "Firm", "firm_name": "Kira Test Firm", "country": ""}).json()["detail"] == (
        "Please select the country that your firm operates in")
    made = c.post("/api/onboard/firm", json={"first_name": "Kira", "last_name": "Firm", "firm_name": "Kira Test Firm", "country": "Malaysia"})
    assert made.status_code == 200, made.text
    firm = made.json()["organization"]
    assert made.json()["next"].startswith(f"/firm/@{firm}/list/")
    status = c.get("/api/auth/status").json()
    assert status["organizations"][0]["kind"] == "accounting_firm" and status["legal_entities"] == []
    # Add a client: the client's profile is only its name and country.
    r = c.post("/api/onboard/company", json={"company_name": "Kira Test Client Sdn Bhd", "country": "Malaysia", "software": "kira", "firm": firm})
    assert r.status_code == 200, r.text
    slug = r.json()["slug"]
    h = {"x-kira-legal-entity": slug}
    assert c.post("/api/onboard/activate", headers=h).json() == {"next": "", "step": "invite"}
    bad = c.post("/api/onboard/client-contact", json={"first_name": "Ali", "last_name": "", "email": "x"}, headers=h)
    assert bad.json()["detail"] == "Please enter your client’s last name"
    done = c.post("/api/onboard/client-contact", json={"first_name": "Kira", "last_name": "Client", "email": "kira-test-client@example.test"}, headers=h)
    assert done.json()["next"].startswith(f"/firm/@{firm}/list/")
    clients = c.get(f"/api/org/{firm}/clients").json()
    assert [x["name"] for x in clients["clients"]] == ["Kira Test Client Sdn Bhd"]
    row = clients["clients"][0]
    assert row["email"] == "kira-test-client@example.test" and set(row["status"]) == {
        "setup", "comments", "proposals", "book", "schedule", "reconcile", "review", "report"}
    # Signing in again goes to the firm's list.
    with platform.PlatformSessionLocal() as pdb:
        from backend.app.auth import landing_path

        ident = pdb.scalar(select(platform.Identity).where(platform.Identity.email == "kira-test-firm@example.test"))
        assert landing_path(pdb, ident) == f"/firm/@{firm}"
    # Someone else can't add clients to that firm.
    other, _ = _signed_up("kira-test-stranger@example.test")
    assert other.post("/api/onboard/company", json={"company_name": "X", "country": "Malaysia", "software": "kira", "firm": firm}).status_code == 404
    c.__exit__(None, None, None)
    other.__exit__(None, None, None)


# ---------------------------------------------------------------- AutoCount Cloud Accounting (faked)
class FakeAutoCount:
    def __init__(self):
        self.calls = []

    def __call__(self, method, book, path, key_id, api_key, *, params=None, body=None):
        self.calls.append((method, book, path, key_id, api_key))
        if api_key != "kira-test-api-key":
            raise autocount.AutoCountError("AutoCount didn't accept that Key ID and API Key. Copy both again from Settings → API Keys.")
        if path == "companyProfile":
            return {"companyName": "Kira Test Payroll Sdn Bhd"}
        if path == "account/listing":
            return {"data": [
                {"accNo": "310-1000", "description": "CASH AT BANK", "accType": "CA", "specialAccType": "SBK"},
                {"accNo": "900-0001", "description": "Kira Test Salaries", "accType": "EP"},
                {"accNo": "400-0001", "description": "Kira Test EPF Payable", "accType": "CL"},
            ], "totalCount": 3}
        if path == "journalEntry/listing":
            return {"data": [
                {"master": {"docKey": 283, "docNo": "JV-000001", "docDate": "2026-10-31T00:00:00", "description": "October payroll", "cancelled": False},
                 "details": [{"accNo": "900-0001", "dr": 5000.0, "cr": None}, {"accNo": "400-0001", "dr": None, "cr": 1100.0},
                             {"accNo": "310-1000", "dr": None, "cr": 3900.0}]},
                {"master": {"docKey": 284, "docNo": "JV-000002", "docDate": "2026-10-31", "cancelled": True}, "details": []},
            ], "totalCount": 2}
        raise AssertionError(path)


def test_autocount_connects_with_its_api_key_and_books_its_journals_once(client, monkeypatch):
    fake = FakeAutoCount()
    keys = {}
    monkeypatch.setattr(autocount, "_call", fake)
    monkeypatch.setattr(autocount, "_save_key", lambda b, k: keys.__setitem__(b, k))
    monkeypatch.setattr(autocount, "_key", lambda b: keys.get(b, ""))
    monkeypatch.setattr(autocount, "_forget_key", lambda b: keys.pop(b, None))
    assert client.get("/api/connections/autocount").json()["connected"] is False
    bad = client.post("/api/connections/autocount", json={"account_book_id": "1", "key_id": "k1", "api_key": "wrong"})
    assert bad.status_code == 400 and "API Key" in bad.json()["detail"] and keys == {}
    r = client.post("/api/connections/autocount", json={"account_book_id": "1", "key_id": "k1", "api_key": "kira-test-api-key"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["connected"] and out["company_name"] == "Kira Test Payroll Sdn Bhd" and "api_key" not in out
    assert out["sync"]["imported"] == 1 and out["sync"]["skipped"] == 1
    assert ("POST", "1", "journalEntry/listing", "k1", "kira-test-api-key") in fake.calls
    with books.session_for(books.DEFAULT_LEGAL_ENTITY) as bdb:
        je = bdb.scalar(select(JournalEntry).where(JournalEntry.source == "autocount"))
        assert je.reference == "JV-000001" and je.ref_id == 283
        assert sum(l.debit_cents for l in je.lines) == sum(l.credit_cents for l in je.lines) == 500000
        names = {l.account.name for l in je.lines}
        assert "Kira Test Salaries" in names and "Kira Test EPF Payable" in names
    again = client.post("/api/connections/autocount/sync", json={"since": "2026-01-01"}).json()
    assert again["sync"]["imported"] == 0
    assert client.delete("/api/connections/autocount").json()["connected"] is False and keys == {}
    with books.session_for(books.DEFAULT_LEGAL_ENTITY) as bdb:
        assert bdb.scalar(select(func.count()).select_from(JournalEntry).where(JournalEntry.source == "autocount")) == 1


def test_only_admins_connect_autocount(member):
    assert member.post("/api/connections/autocount", json={"account_book_id": "1", "key_id": "k", "api_key": "x"}).status_code == 403


def test_chart_csv_separators_and_encodings():
    """Excel saves a CSV with ";" between columns under some regional settings, and in Windows-1252 rather than UTF-8;
    both read the same as a plain comma CSV."""
    from backend.app import coa_import

    plain = "Number,Name,Type\n1000,Kira Test Bank,Bank\n4000,Kira Test Café Sales,Income\n"
    for label, data in {
        "comma": plain.encode("utf-8"),
        "semicolon": plain.replace(",", ";").encode("utf-8-sig"),
        "tab": plain.replace(",", "\t").encode("utf-8"),
        "windows-1252": plain.replace(",", ";").replace("\n", "\r\n").encode("cp1252"),
    }.items():
        accounts = coa_import.read_file("chart.csv", data)
        assert [(a.number, a.name) for a in accounts] == [("1000", "Kira Test Bank"), ("4000", "Kira Test Café Sales")], label
    # A comma inside a quoted name doesn't make it a comma file when the columns are ";".
    accounts = coa_import.read_file("chart.csv", b'Number;Name;Type\n6000;"Kira Test Rent, Office";Expense\n')
    assert [(a.number, a.name) for a in accounts] == [("6000", "Kira Test Rent, Office")]
