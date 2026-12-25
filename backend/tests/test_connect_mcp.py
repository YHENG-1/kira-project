"""End-to-end tests for Kira's Kira-compatible Connect API (/v1/*, /llms.txt) and Read+Write MCP Server (/mcp)."""
from __future__ import annotations

import base64
import json
from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app import periods
from backend.app.db import SessionLocal
from backend.app.main import app
from backend.app.models import Account, Company, Transaction

from .gqlhelp import gql

CREATE_SA = """
mutation($input: ServiceAccountInput!) {
  create_service_account(input: $input) {
    key
    account { id name scopes }
  }
}
"""
REVOKE_SA = "mutation($id: Int!) { revoke_service_account(id: $id) }"


def _make_sa(client, *scopes, name="Connect Test Agent"):
    res = gql(client, CREATE_SA, {"input": {"name": name, "scopes": list(scopes)}})
    assert not res.errors, res.errors
    return res.data["create_service_account"]


def _anon():
    return TestClient(app)


def _mcp_call(http: TestClient, token: str, method: str, params: dict | None = None, req_id: int = 1, session_id: str | None = None):
    headers = {"Authorization": f"Bearer {token}"}
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    payload = {"jsonrpc": "2.0", "method": method}
    if req_id is not None:
        payload["id"] = req_id
    if params is not None:
        payload["params"] = params
    return http.post("/mcp", json=payload, headers=headers)


def _mcp_tool(http: TestClient, token: str, name: str, arguments: dict | None = None, session_id: str | None = None):
    r = _mcp_call(http, token, "tools/call", {"name": name, "arguments": arguments or {}}, session_id=session_id)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    parsed = json.loads(res["content"][0]["text"])
    return res["isError"], parsed


def test_docs_openapi_and_mcp_discovery(client):
    with _anon() as http:
        spec = http.get("/v1/openapi.json")
        assert spec.status_code == 200
        body = spec.json()
        assert body["openapi"] == "3.1.0"
        assert "/oauth/token" in body["paths"]
        assert "/source/transactions" in body["paths"]
        assert "/ledger/transactions" in body["paths"]
        assert "oauth2" in body["components"]["securitySchemes"]

        llms = http.get("/llms.txt")
        assert llms.status_code == 200
        assert "text/markdown" in llms.headers["content-type"]
        assert "/v1/oauth/token" in llms.text
        assert "/v1/source/transactions" in llms.text
        assert "/mcp" in llms.text
        assert "ingest_source_transaction" in llms.text

        disc = http.get("/mcp")
        assert disc.status_code == 200
        d = disc.json()
        assert d["protocolVersion"] == "2025-03-26"
        assert d["transport"] == "streamable-http"
        assert len(d["tools"]) == 20
        assert "list_businesses" in d["tools"] and "update_transaction" in d["tools"]


def test_oauth_token_exchange_scope_narrowing_and_revocation(client):
    sa = _make_sa(client, "ledger_read", "source_sync", "ledger_write")
    secret = sa["key"]
    sa_id = sa["account"]["id"]

    with _anon() as http:
        # Form-encoded client_credentials exchange
        r_form = http.post(
            "/v1/oauth/token",
            data={"grant_type": "client_credentials", "client_secret": secret},
        )
        assert r_form.status_code == 200, r_form.text
        tok_full = r_form.json()
        assert tok_full["token_type"] == "Bearer"
        assert tok_full["access_token"].startswith("kira_at_")
        assert tok_full["expires_in"] == 3600
        assert set(tok_full["scope"].split()) == {"ledger:read", "source:sync", "ledger:write"}

        # JSON body exchange with narrowed scope (ledger:read only)
        r_narrow = http.post(
            "/v1/oauth/token",
            json={"grant_type": "client_credentials", "client_secret": secret, "scope": "ledger:read"},
        )
        assert r_narrow.status_code == 200
        tok_read = r_narrow.json()
        assert tok_read["scope"] == "ledger:read"

        # HTTP Basic Auth exchange (matching client_id succeeds, mismatched client_id fails)
        basic = base64.b64encode(f"sa_{sa_id}:{secret}".encode()).decode()
        r_basic = http.post(
            "/v1/oauth/token",
            data={"grant_type": "client_credentials"},
            headers={"Authorization": f"Basic {basic}"},
        )
        assert r_basic.status_code == 200, r_basic.text
        assert r_basic.json()["access_token"].startswith("kira_at_")
        bad_basic = base64.b64encode(f"wrong_client:{secret}".encode()).decode()
        assert http.post(
            "/v1/oauth/token",
            data={"grant_type": "client_credentials"},
            headers={"Authorization": f"Basic {bad_basic}"},
        ).status_code == 401

        # Narrow token can read but cannot write or sync
        assert http.get("/v1/businesses", headers={"Authorization": f"Bearer {tok_read['access_token']}"}).status_code == 200
        assert http.post(
            "/v1/source/transactions",
            json={"externalId": "denied_1", "date": "2026-11-20", "amountCents": -500, "description": "Test"},
            headers={"Authorization": f"Bearer {tok_read['access_token']}"},
        ).status_code == 403

        # Invalid grant_type & invalid secret
        assert http.post("/v1/oauth/token", json={"grant_type": "password", "client_secret": secret}).status_code == 400
        assert http.post("/v1/oauth/token", json={"grant_type": "client_credentials", "client_secret": "kira_sa_bogus"}).status_code == 401

        # Revoking the service account immediately invalidates both raw key and issued OAuth access tokens
        rev = gql(client, REVOKE_SA, {"id": sa_id})
        assert not rev.errors
        assert http.get("/v1/businesses", headers={"Authorization": f"Bearer {secret}"}).status_code == 401
        assert http.get("/v1/businesses", headers={"Authorization": f"Bearer {tok_full['access_token']}"}).status_code == 401


def test_connect_api_ingest_idempotency_ai_pipeline_and_reports(client):
    sa = _make_sa(client, "ledger_read", "source_sync", "ledger_write")
    secret = sa["key"]

    with _anon() as http:
        tok = http.post("/v1/oauth/token", json={"grant_type": "client_credentials", "client_secret": secret}).json()["access_token"]
        hdr = {"Authorization": f"Bearer {tok}"}

        # Sources discovery & sync
        sources = http.get("/v1/connections/sources", headers=hdr)
        assert sources.status_code == 200
        src_list = sources.json()["sources"]
        assert len(src_list) >= 1
        src_id = src_list[0]["sourceId"]

        sync_res = http.post("/v1/connections/sources/sync", json={"sourceId": src_id}, headers=hdr)
        assert sync_res.status_code == 200 and sync_res.json()["status"] == "succeeded"

        # Ingest Kira minor-unit entries[] payload -> auto-categorized by Kira's AI pipeline
        with SessionLocal() as db:
            before_count = db.scalar(select(func.count(Transaction.id)))

        payload = {
            "externalId": "kira_ext_aws_001",
            "sourceId": src_id,
            "date": "2026-11-20",
            "description": "AMAZON WEB SERVICES US-EAST",
            "memo": "Cloud hosting November",
            "entries": [
                {"type": "Credit", "amount": 14500, "category": "Checking Account"},
                {"type": "Debit", "amount": 14500, "category": "Uncategorized"},
            ],
        }
        r1 = http.post("/v1/source/transactions", json=payload, headers=hdr)
        assert r1.status_code == 200, r1.text
        t1 = r1.json()
        assert t1["created"] is True and t1["updated"] is False
        assert t1["externalId"] == "kira_ext_aws_001"
        assert t1["amountCents"] == -14500
        assert t1["category"] is not None
        assert t1["status"] == "categorized"
        assert t1["confidence"] > 0
        assert t1["journalEntryId"] is not None

        # Idempotent re-post with same (sourceId, externalId) updates in place without duplicating
        payload_upd = {
            **payload,
            "memo": "Cloud hosting November (adjusted)",
            "entries": [
                {"type": "Credit", "amount": 15000, "category": "Checking Account"},
                {"type": "Debit", "amount": 15000, "category": "Uncategorized"},
            ],
        }
        r2 = http.post("/v1/source/transactions", json=payload_upd, headers=hdr)
        assert r2.status_code == 200, r2.text
        t2 = r2.json()
        assert t2["created"] is False and t2["updated"] is True
        assert t2["id"] == t1["id"]
        assert t2["amountCents"] == -15000
        assert t2["memo"] == "Cloud hosting November (adjusted)"

        with SessionLocal() as db:
            after_count = db.scalar(select(func.count(Transaction.id)))
            assert after_count == before_count + 1

        # Batch ingestion with an unknown merchant (lands in needs_review) + explicit category
        batch = http.post(
            "/v1/source/transactions",
            json={
                "transactions": [
                    {
                        "externalId": "kira_ext_unknown_002",
                        "sourceId": src_id,
                        "date": "2026-11-21",
                        "amountCents": -8900,
                        "description": "XQZ MYSTERY LABS 9981",
                    },
                    {
                        "externalId": "kira_ext_rev_003",
                        "sourceId": src_id,
                        "date": "2026-11-22",
                        "amountCents": 250000,
                        "description": "ACME ENTERPRISE SUBSCRIPTION",
                        "counterparty": {"name": "Acme Enterprise", "kind": "customer"},
                        "category": "4000",
                    },
                ]
            },
            headers=hdr,
        )
        assert batch.status_code == 200, batch.text
        b = batch.json()
        assert b["count"] == 2 and b["created"] == 2 and b["updated"] == 0
        unknown_txn = b["transactions"][0]
        assert unknown_txn["status"] == "needs_review"

        # PATCH transaction recategorizes + learns rule
        cats = http.get("/v1/ledger/categories", headers=hdr).json()["categories"]
        exp_cat = next(c for c in cats if c["type"] == "expense" and c["active"])
        patched = http.patch(
            f"/v1/ledger/transactions/{unknown_txn['id']}",
            json={"categoryId": exp_cat["id"], "partyName": "Mystery Labs", "memo": "Verified R&D"},
            headers=hdr,
        )
        assert patched.status_code == 200, patched.text
        pjson = patched.json()
        assert pjson["category"]["id"] == exp_cat["id"]
        assert pjson["status"] == "confirmed"
        assert pjson["party"]["name"] == "Mystery Labs"

        # Query transactions, parties, review checks, create category, and all 6 financial reports
        listed = http.get("/v1/ledger/transactions", params={"q": "Mystery Labs"}, headers=hdr)
        assert listed.status_code == 200 and listed.json()["count"] >= 1
        assert http.get("/v1/ledger/parties", headers=hdr).status_code == 200
        assert http.get("/v1/ledger/review-checks", headers=hdr).status_code == 200

        created_cat = http.post(
            "/v1/ledger/categories",
            json={"name": "AI Compute Credits", "type": "expense", "description": "GPU inference"},
            headers=hdr,
        )
        assert created_cat.status_code == 200, created_cat.text
        assert created_cat.json()["name"] == "AI Compute Credits"

        for rpt in ("dashboard", "pnl", "balance-sheet", "cash-flow", "ar-aging", "ap-aging"):
            rr = http.get(f"/v1/ledger/reports/{rpt}", headers=hdr)
            assert rr.status_code == 200, f"{rpt}: {rr.text}"
            assert rr.json()["report"] == rpt


def test_connect_and_mcp_enforce_locked_periods(client):
    sa = _make_sa(client, "ledger_read", "source_sync", "ledger_write")
    key = sa["key"]

    # Lock through 2026-09-30 so any Sept 2026 write must be refused cleanly
    with SessionLocal() as db:
        periods.set_books_locked_through(db, date(2026, 9, 30), by="Test Admin")
        locked_txn = db.scalar(select(Transaction).where(Transaction.date <= date(2026, 9, 30)).limit(1))
        locked_txn_id = locked_txn.id if locked_txn else None
        accts = db.scalars(select(Account).where(Account.active.is_(True)).limit(2)).all()
        a1, a2 = accts[0].id, accts[1].id
        db.commit()

    with _anon() as http:
        hdr = {"Authorization": f"Bearer {key}"}

        # Connect API: ingest into locked month -> 409 period_locked
        r_ing = http.post(
            "/v1/source/transactions",
            json={"externalId": "locked_ext_1", "date": "2026-09-15", "amountCents": -1200, "description": "AWS"},
            headers=hdr,
        )
        assert r_ing.status_code == 409
        assert r_ing.json()["error"] == "period_locked"

        # Connect API: PATCH existing locked transaction -> 409 period_locked
        if locked_txn_id:
            r_patch = http.patch(
                f"/v1/ledger/transactions/{locked_txn_id}",
                json={"memo": "Should fail"},
                headers=hdr,
            )
            assert r_patch.status_code == 409
            assert r_patch.json()["error"] == "period_locked"

        # MCP Server: write tools in locked period return isError=True with error=period_locked
        is_err, res_je = _mcp_tool(
            http,
            key,
            "create_journal_entry",
            {
                "date": "2026-09-10",
                "memo": "Backdated adjustment",
                "lines": [
                    {"account_id": a1, "debit": 50.0, "credit": 0},
                    {"account_id": a2, "debit": 0, "credit": 50.0},
                ],
            },
        )
        assert is_err is True and res_je["error"] == "period_locked"

        is_err2, res_ing = _mcp_tool(
            http,
            key,
            "ingest_source_transaction",
            {"externalId": "mcp_locked_1", "date": "2026-09-12", "amountCents": -3300, "description": "GITHUB"},
        )
        assert is_err2 is True and res_ing["error"] == "period_locked"

        is_err3, res_bill = _mcp_tool(
            http,
            key,
            "create_bill",
            {"vendor_name": "Locked Vendor", "number": "BILL-LOCK-1", "amount": 99.0, "bill_date": "2026-09-05"},
        )
        assert is_err3 is True and res_bill["error"] == "period_locked"

        # list_locked_periods accurately reports the lock date
        is_err4, lock_info = _mcp_tool(http, key, "list_locked_periods")
        assert is_err4 is False
        assert lock_info["books_locked_through"] == "2026-09-30"


def test_mcp_full_protocol_scopes_read_write_and_resources(client):
    read_key = _make_sa(client, "ledger_read", name="ReadOnly Agent")["key"]
    full_key = _make_sa(client, "ledger_read", "source_sync", "ledger_write", name="Full Bookkeeper Agent")["key"]

    with _anon() as http:
        # Unauthenticated MCP request rejected
        unauth = http.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        assert unauth.status_code == 401

        # Initialize + notifications/initialized + ping
        init = _mcp_call(http, full_key, "initialize", {"protocolVersion": "2025-03-26", "clientInfo": {"name": "pytest"}})
        assert init.status_code == 200
        sid = init.headers.get("mcp-session-id")
        assert sid
        assert init.json()["result"]["protocolVersion"] == "2025-03-26"

        notif = _mcp_call(http, full_key, "notifications/initialized", req_id=None, session_id=sid)
        assert notif.status_code == 202

        ping = _mcp_call(http, full_key, "ping", session_id=sid)
        assert ping.status_code == 200 and ping.json()["result"] == {}

        # Scope-filtered tools/list: read_key gets 13 read tools; full_key gets all 20 tools
        r_tools = _mcp_call(http, read_key, "tools/list").json()["result"]["tools"]
        f_tools = _mcp_call(http, full_key, "tools/list", session_id=sid).json()["result"]["tools"]
        r_names = {t["name"] for t in r_tools}
        f_names = {t["name"] for t in f_tools}
        assert len(r_names) == 13
        assert len(f_names) == 20
        assert "update_transaction" not in r_names and "ingest_source_transaction" not in r_names
        assert "update_transaction" in f_names and "create_journal_entry" in f_names

        # Read-only key calling write tool returns PermissionError
        is_err, denied = _mcp_tool(http, read_key, "create_category", {"name": "Forbidden", "type": "expense"})
        assert is_err is True and denied["error"] == "PermissionError"

        # Read tools end-to-end
        is_err, biz = _mcp_tool(http, full_key, "list_businesses", session_id=sid)
        assert not is_err and len(biz["businesses"]) == 1
        slug = biz["businesses"][0]["slug"]

        is_err, sel = _mcp_tool(http, full_key, "select_business", {"business": slug}, session_id=sid)
        assert not is_err and sel["selected"] == slug

        is_err, users = _mcp_tool(http, full_key, "list_business_users", session_id=sid)
        assert not is_err and len(users["users"]) >= 1

        is_err, cats = _mcp_tool(http, full_key, "list_categories", {"type": "expense"}, session_id=sid)
        assert not is_err and cats["count"] >= 1
        exp_id = cats["categories"][0]["id"]

        is_err, bank_cats = _mcp_tool(http, full_key, "list_categories", {"type": "asset"}, session_id=sid)
        assert not is_err and bank_cats["count"] >= 1
        asset_id = bank_cats["categories"][0]["id"]

        is_err, pnl = _mcp_tool(http, full_key, "get_financial_report", {"report": "pnl", "months": 3}, session_id=sid)
        assert not is_err and "periods" in pnl and "blocks" in pnl

        is_err, ask = _mcp_tool(http, full_key, "ask_kira", {"question": "What is our cash balance?"}, session_id=sid)
        assert not is_err and "answer" in ask

        # Source Sync MCP tool (idempotent)
        is_err, ing1 = _mcp_tool(
            http,
            full_key,
            "ingest_source_transaction",
            {
                "externalId": "mcp_ext_figma_1",
                "date": "2026-11-24",
                "amountCents": -4500,
                "description": "FIGMA INC SAN FRANCISCO",
            },
            session_id=sid,
        )
        assert not is_err and ing1["created"] is True
        is_err, ing2 = _mcp_tool(
            http,
            full_key,
            "ingest_source_transaction",
            {
                "externalId": "mcp_ext_figma_1",
                "date": "2026-11-24",
                "amountCents": -4500,
                "description": "FIGMA INC SAN FRANCISCO",
                "memo": "Design seats",
            },
            session_id=sid,
        )
        assert not is_err and ing2["updated"] is True and ing2["id"] == ing1["id"]

        # get_transaction & query_transactions
        is_err, detail = _mcp_tool(http, full_key, "get_transaction", {"transaction_id": ing1["id"]}, session_id=sid)
        assert not is_err and detail["id"] == ing1["id"]

        is_err, qres = _mcp_tool(http, full_key, "query_transactions", {"query": "FIGMA"}, session_id=sid)
        assert not is_err and any(t["id"] == ing1["id"] for t in qres["transactions"])

        # Write MCP tools: update_transaction, create_journal_entry, create_category, update_category, create_bill, create_invoice
        is_err, upd = _mcp_tool(
            http,
            full_key,
            "update_transaction",
            {"transaction_id": ing1["id"], "category_id": exp_id, "memo": "Confirmed by MCP"},
            session_id=sid,
        )
        assert not is_err and upd["status"] == "confirmed" and upd["category"]["id"] == exp_id

        is_err, je = _mcp_tool(
            http,
            full_key,
            "create_journal_entry",
            {
                "date": "2026-11-25",
                "memo": "Accrual entry via MCP",
                "lines": [
                    {"account_id": exp_id, "debit": 125.0, "credit": 0},
                    {"account_id": asset_id, "debit": 0, "credit": 125.0},
                ],
            },
            session_id=sid,
        )
        assert not is_err and je["id"]

        # Unbalanced JE refused cleanly
        is_err, bad_je = _mcp_tool(
            http,
            full_key,
            "create_journal_entry",
            {
                "date": "2026-11-25",
                "memo": "Unbalanced",
                "lines": [
                    {"account_id": exp_id, "debit": 100.0, "credit": 0},
                    {"account_id": asset_id, "debit": 0, "credit": 50.0},
                ],
            },
            session_id=sid,
        )
        assert is_err is True

        is_err, new_cat = _mcp_tool(
            http, full_key, "create_category", {"name": "MCP Test Category", "type": "expense"}, session_id=sid
        )
        assert not is_err and new_cat["name"] == "MCP Test Category"

        is_err, ren_cat = _mcp_tool(
            http,
            full_key,
            "update_category",
            {"category_id": new_cat["id"], "name": "MCP Renamed Category"},
            session_id=sid,
        )
        assert not is_err and ren_cat["name"] == "MCP Renamed Category"

        is_err, bill = _mcp_tool(
            http,
            full_key,
            "create_bill",
            {"vendor_name": "MCP Vendor Co", "number": "MCP-BILL-01", "amount": 320.0, "bill_date": "2026-11-25"},
            session_id=sid,
        )
        assert not is_err and bill["id"]

        is_err, inv = _mcp_tool(
            http,
            full_key,
            "create_invoice",
            {"customer_name": "MCP Customer LLC", "amount": 1500.0, "status": "draft", "issue_date": "2026-11-25"},
            session_id=sid,
        )
        assert not is_err and inv["id"]

        is_err, bills = _mcp_tool(http, full_key, "list_bills", session_id=sid)
        assert not is_err and bills["count"] >= 1
        is_err, invs = _mcp_tool(http, full_key, "list_invoices", session_id=sid)
        assert not is_err and invs["count"] >= 1

        # MCP resources/list and resources/read
        rlist = _mcp_call(http, full_key, "resources/list", session_id=sid).json()["result"]["resources"]
        assert len(rlist) == 4
        for uri in ("kira://llms.txt", "kira://business/summary", "kira://business/categories", "kira://business/locked-periods"):
            rread = _mcp_call(http, full_key, "resources/read", {"uri": uri}, session_id=sid)
            assert rread.status_code == 200
            contents = rread.json()["result"]["contents"]
            assert len(contents) == 1 and contents[0]["uri"] == uri and len(contents[0]["text"]) > 10
