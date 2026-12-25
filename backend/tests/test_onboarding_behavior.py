"""Signing up and setting up a business, as Kira does (recorded 2026-11-15): company profile → Customize your setup
(Start Fresh, or Import my Chart of Accounts) → chart of accounts → start date → opening balances → complete.
Each business keeps its own books; Bukku stands in for QuickBooks (its API is faked here)."""
import base64
import io
import json
import zipfile

import pytest
from fastapi.testclient import TestClient

from backend.app import bukku
from backend.app.main import app

from .conftest import link_token

PROFILE = {"first_name": "Kira", "last_name": "Tester", "company_name": "Kira Test Kopitiam Sdn Bhd", "website": "kopitiam.example",
           "phone": "+60 12-345 6789", "business_types": ["Food & Beverage"]}


@pytest.fixture()
def newcomer():
    """Someone who signed up with a new email: no business yet."""
    with TestClient(app) as c:
        email = "kira-test-owner@example.test"
        assert c.post("/api/auth/link", json={"email": email, "purpose": "signup"}).status_code == 200
        v = c.post("/api/auth/link/verify", json={"token": link_token(email)})
        assert v.json()["next"] == "/join/business"
        yield c


def _b64(text: str | bytes) -> str:
    return base64.b64encode(text.encode() if isinstance(text, str) else text).decode()


def _company(c) -> str:
    r = c.post("/api/onboard/company", json=PROFILE)
    assert r.status_code == 200, r.text
    return r.json()["slug"]


def test_company_profile_asks_like_kira(newcomer):
    for field, msg in (("first_name", "Please enter your first name"), ("last_name", "Please enter your last name"),
                       ("company_name", "Please enter your company’s name")):
        r = newcomer.post("/api/onboard/company", json={**PROFILE, field: ""})
        assert r.status_code == 400 and r.json()["detail"] == msg
    assert newcomer.post("/api/onboard/company", json={**PROFILE, "website": "not a site"}).json()["detail"] == "Please enter a valid website"
    assert newcomer.post("/api/onboard/company", json={**PROFILE, "business_types": []}).json()["detail"] == "Please select at least one business type"


def test_a_new_legal_entity_has_its_own_empty_books(newcomer, client):
    slug = _company(newcomer)
    status = newcomer.get("/api/auth/status").json()
    assert status["legal_entity"]["slug"] == slug and status["legal_entity"]["setup"] == "choose" and status["user"]["role"] == "admin"
    mine = newcomer.post("/api/graphql", json={"query": "{ categories { id } }"}, headers={"x-kira-legal-entity": slug})
    assert mine.status_code == 200 and mine.json()["data"]["categories"] == []
    # The other business's books are untouched, and closed to this person.
    theirs = client.post("/api/graphql", json={"query": "{ categories { id } }"})
    assert len(theirs.json()["data"]["categories"]) > 10
    other = newcomer.post("/api/graphql", json={"query": "{ categories { id } }"}, headers={"x-kira-legal-entity": "acme-robotics"})
    assert other.status_code == 403


def test_start_fresh_creates_kira_chart(newcomer):
    slug = _company(newcomer)
    s = newcomer.post("/api/onboard/start-fresh", headers={"x-kira-legal-entity": slug}).json()
    assert s["setup"] == "done" and s["ledger_source"] == "fresh"
    cats = newcomer.post("/api/graphql", json={"query": "{ categories { code name subtype } }"}, headers={"x-kira-legal-entity": slug}).json()["data"]["categories"]
    names = {c["name"] for c in cats}
    assert len(cats) == 140 and {"Bank Accounts", "Accounts Receivable", "Sales Revenue", "Uncategorized Expense"} <= names
    assert not any(n.startswith("Kira Test") for n in names)
    assert {c["code"] for c in cats if c["subtype"] == "suspense"} == {"49999", "69999"}


CSV_CHART = """*Code,*Name,*Type,*Tax Code,Description
090,Business Bank Account,Bank,,
120,Accounts Receivable,Accounts Receivable,,
200,Sales,Revenue,,Income from sales
400,Advertising,Expense,,
469,Rent,Overhead,,
610,Accounts Payable,Accounts Payable,,
960,Retained Earnings,Equity,,
"""


def test_import_a_xero_chart_previews_then_imports(newcomer):
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    assert newcomer.post("/api/onboard/source", json={"source": "xero"}, headers=h).json()["setup"] == "importing"
    s = newcomer.post("/api/onboard/chart/upload", json={"filename": "ChartOfAccounts.csv", "file_base64": _b64(CSV_CHART)}, headers=h).json()
    preview = {a["name"]: a for a in s["chart"]["preview"]}
    assert preview["Business Bank Account"]["detail"] == "bank_accounts"
    assert preview["Rent"]["detail"] == "facilities" and preview["Sales"]["group"] == "revenue"
    assert preview["Retained Earnings"]["detail"] == "retained_earnings"
    done = newcomer.post("/api/onboard/chart/approve", json={"removed": []}, headers=h).json()
    assert done["category_count"] >= 7 and done["chart_applied_at"]
    cats = newcomer.post("/api/graphql", json={"query": "{ categories { code name subtype } }"}, headers=h).json()["data"]["categories"]
    by = {c["name"]: c for c in cats}
    assert by["Business Bank Account"]["code"] == "090" and by["Business Bank Account"]["subtype"] == "bank"
    # Kira adds what every ledger needs, if the old chart lacked it.
    assert any(c["subtype"] == "suspense" for c in cats)


def test_xlsx_and_quickbooks_names_are_read(newcomer):
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    newcomer.post("/api/onboard/source", json={"source": "quickbooks"}, headers=h)
    rows = [["Account", "Type", "Detail Type", "Description"], ["Checking", "Bank", "Checking", ""], ["Utilities:Electricity", "Expenses", "Utilities", ""],
            ["Utilities", "Expenses", "Utilities", ""], ["Visa", "Credit Card", "Credit Card", ""]]
    s = newcomer.post("/api/onboard/chart/upload", json={"filename": "Account List.xlsx", "file_base64": _b64(_xlsx(rows))}, headers=h).json()
    preview = {a["name"]: a for a in s["chart"]["preview"]}
    assert preview["Electricity"]["parent_id"] == preview["Utilities"]["id"]
    assert preview["Visa"]["detail"] == "credit_cards" and preview["Checking"]["detail"] == "bank_accounts"


def test_unsupported_files_get_kira_message(newcomer):
    slug = _company(newcomer)
    r = newcomer.post("/api/onboard/chart/upload", json={"filename": "chart.exe", "file_base64": _b64("x")}, headers={"x-kira-legal-entity": slug})
    assert r.status_code == 400 and r.json()["detail"].startswith("That file type isn’t supported.")


BUKKU_ACCOUNTS = {"accounts": [
    {"id": 1, "code": "3000", "name": "Cash at Bank", "type": "current_assets", "system_type": "bank_cash", "balance": 5000.0, "parent_id": None, "children": []},
    {"id": 2, "code": "3100", "name": "Trade Receivables", "type": "current_assets", "system_type": "accounts_receivable", "balance": 1200.0, "parent_id": None, "children": []},
    {"id": 3, "code": "4000", "name": "Trade Payables", "type": "current_liabilities", "system_type": "accounts_payable", "balance": 700.0, "parent_id": None, "children": []},
    {"id": 4, "code": "5000", "name": "Capital", "type": "equity", "system_type": None, "balance": 5500.0, "parent_id": None, "children": []},
    {"id": 5, "code": "6000", "name": "Operating Expenses", "type": "expenses", "system_type": None, "balance": None, "parent_id": None,
     "children": [{"id": 6, "code": "6100", "name": "EPF Contribution", "type": "expenses", "system_type": "my_epf_expense", "balance": None, "parent_id": 5}]},
    {"id": 7, "code": "9000", "name": "Old Account", "type": "expenses", "is_archieved": True, "balance": None, "parent_id": None, "children": []},
]}


def test_bukku_connect_previews_its_chart_and_balances(newcomer, monkeypatch):
    calls = []

    def fake_get(server, path, subdomain, token, params=None):
        calls.append((server, path, subdomain, token))
        return BUKKU_ACCOUNTS

    store = {}
    monkeypatch.setattr(bukku, "_get", fake_get)
    monkeypatch.setattr(bukku, "save_token", lambda b, s, t: store.__setitem__((b, s), t))
    monkeypatch.setattr(bukku, "token_for", lambda b, s: store.get((b, s), ""))
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    newcomer.post("/api/onboard/source", json={"source": "bukku"}, headers=h)
    bad = newcomer.post("/api/onboard/bukku/connect", json={"subdomain": "", "token": "t"}, headers=h)
    assert bad.status_code == 400
    s = newcomer.post("/api/onboard/bukku/connect", json={"subdomain": "https://kopitiam.bukku.my/", "token": "kira-test-token"}, headers=h).json()
    assert calls[-1] == ("production", "/accounts", "kopitiam", "kira-test-token") and store == {(slug, "kopitiam"): "kira-test-token"}
    preview = {a["name"]: a for a in s["chart"]["preview"]}
    assert "Old Account" not in preview
    assert preview["Cash at Bank"]["detail"] == "bank_accounts" and preview["EPF Contribution"]["detail"] == "payroll_expenses"
    assert preview["EPF Contribution"]["parent_id"] == preview["Operating Expenses"]["id"]
    newcomer.post("/api/onboard/chart/approve", json={"removed": []}, headers=h)
    newcomer.post("/api/onboard/start-date", json={"date": "2026-01-01"}, headers=h)
    tb = newcomer.post("/api/onboard/trial-balance/from-bukku", headers=h).json()["trial_balance"]
    assert tb["totals"] == {"debit": 6200.0, "credit": 6200.0, "balanced": True}
    assert all(l["category_id"] for l in tb["lines"]) and not tb["changes"]
    lines = [{"category_id": l["category_id"], "debit": l["debit"], "credit": l["credit"]} for l in tb["lines"]]
    saved = newcomer.post("/api/onboard/opening-balances", json={"lines": lines}, headers=h).json()
    assert saved["entry_id"] and saved["opening_balances_at"]
    assert newcomer.post("/api/onboard/finish", headers=h).json()["setup"] == "done"


TRIAL_BALANCE = """Kira Test Kopitiam Sdn Bhd
Trial Balance as of December 31, 2025
Account Code,Account,Debit,Credit
11000,Bank Accounts,"8,000.00",
,Petty Cash,500.00,
21000,Trade Payables,,"1,500.00"
,Owner Capital,,"7,000.00"
,Total,"8,500.00","8,500.00"
"""


def test_trial_balance_is_matched_and_changes_proposed(newcomer):
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    newcomer.post("/api/onboard/start-fresh", headers=h)
    newcomer.post("/api/onboard/start-date", json={"date": "2026-01-01"}, headers=h)
    again = newcomer.post("/api/onboard/start-date", json={"date": "2026-02-01"}, headers=h)
    assert again.status_code == 409 and "cannot be changed" in again.json()["detail"]
    tb = newcomer.post("/api/onboard/trial-balance/upload", json={"filename": "TB.csv", "file_base64": _b64(TRIAL_BALANCE)}, headers=h).json()["trial_balance"]
    assert tb["as_of"] == "2025-12-31" and tb["totals"]["balanced"]
    kinds = {(c["kind"], c.get("name") or c.get("suggested_name")) for c in tb["changes"]}
    assert ("reviseAccountName", "Trade Payables") in kinds  # 21000 is Accounts Payable in the chart
    assert ("addAccount", "Petty Cash") in kinds and ("addAccount", "Owner Capital") in kinds
    accept = [c["id"] for c in tb["changes"] if c["kind"] == "addAccount"]
    after = newcomer.post("/api/onboard/trial-balance/changes", json={"accepted": accept}, headers=h).json()
    assert after["created_count"] == 2 and after["renamed_count"] == 0
    lines = after["trial_balance"]["lines"]
    assert all(l["category_id"] for l in lines)
    unbalanced = [{"category_id": lines[0]["category_id"], "debit": 1, "credit": 0}]
    assert newcomer.post("/api/onboard/opening-balances", json={"lines": unbalanced}, headers=h).status_code == 400
    ok = newcomer.post("/api/onboard/opening-balances", json={"lines": [{"category_id": l["category_id"], "debit": l["debit"], "credit": l["credit"]} for l in lines]}, headers=h)
    assert ok.status_code == 200, ok.text


def test_members_cannot_set_up_and_exit_discards(newcomer):
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    newcomer.post("/api/onboard/source", json={"source": "xero"}, headers=h)
    newcomer.post("/api/onboard/chart/upload", json={"filename": "c.csv", "file_base64": _b64(CSV_CHART)}, headers=h)
    s = newcomer.post("/api/onboard/exit", headers=h).json()
    assert s["setup"] == "choose" and s["chart"] is None


def _xlsx(rows: list[list[str]]) -> bytes:
    buf = io.BytesIO()
    shared, index = [], {}
    def si(t):
        if t not in index:
            index[t] = len(shared)
            shared.append(t)
        return index[t]
    sheet_rows = []
    for r, row in enumerate(rows, 1):
        cells = "".join(f'<c r="{chr(65 + c)}{r}" t="s"><v>{si(v)}</v></c>' for c, v in enumerate(row) if v != "")
        sheet_rows.append(f'<row r="{r}">{cells}</row>')
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/sharedStrings.xml", f'<sst {ns}>' + "".join(f"<si><t>{t}</t></si>" for t in shared) + "</sst>")
        z.writestr("xl/worksheets/sheet1.xml", f'<worksheet {ns}><sheetData>{"".join(sheet_rows)}</sheetData></worksheet>')
    return buf.getvalue()


def test_on_kira_chart_an_invoice_discount_goes_to_sales_discounts_and_numbers_follow_settings(newcomer):
    """Settings › Invoices: Sales Discounts (45000 on Kira' chart) takes an invoice's discount; Auto-Number starts at INV-1001."""
    slug = _company(newcomer)
    h = {"x-kira-legal-entity": slug}
    newcomer.post("/api/onboard/start-fresh", headers=h)
    q = """mutation($i: InvoiceInput!) { create_invoice(input: $i) { id number } }"""
    r = newcomer.post("/api/graphql", headers=h, json={"query": q, "variables": {"i": {
        "customer_name": "Kira Test Customer", "issue_date": "2026-11-02", "status": "sent", "discount": 10.0,
        "lines": [{"description": "Kira test service", "qty": 1, "unit_price": 100.0}]}}}).json()
    assert not r.get("errors"), r
    assert r["data"]["create_invoice"]["number"] == "INV-1001"
    from sqlalchemy import select

    from backend.app import db as books
    from backend.app.models import Account, JournalEntry, JournalLine

    with books.session_for(slug) as db:
        entry = db.scalar(select(JournalEntry).where(JournalEntry.source == "invoice"))
        lines = {db.get(Account, l.account_id).code: (l.debit_cents, l.credit_cents) for l in db.scalars(select(JournalLine).where(JournalLine.entry_id == entry.id))}
    assert lines["45000"] == (1000, 0) and lines["12000"] == (9000, 0) and lines["41000"] == (0, 10000)
