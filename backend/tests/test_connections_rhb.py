"""The RHB Bank connection, run end to end against a fake bank page on 127.0.0.1 (never RHB itself).

Credentials go to an in-memory stand-in for Windows Credential Manager, the route lives in a temporary folder,
and the browser runs hidden. Nothing here touches the real keyring, the real route or the real bank."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from sqlalchemy import select

from backend.app.banks import rhb, rhb_config
from backend.app.db import SessionLocal
from backend.app.models import Transaction

from .gqlhelp import gql

LOGIN = """<!doctype html><title>Kira Test Bank</title>
<form onsubmit="event.preventDefault(); location.href='/my/accounts'">
<input id="username" name="username" placeholder="Username"><input id="password" name="password" type="password">
<button id="login" type="submit">Login</button></form>"""
ACCOUNTS = """<!doctype html><title>Accounts</title><p>Secure Plus approved</p>
<a href="/my/savings">Kira Test Savings</a> <a href="#">Log Out</a>"""
SAVINGS = """<!doctype html><title>History</title><table>
<tr><th>Date</th><th>Description</th><th>Debit</th><th>Credit</th><th>Balance</th></tr>
<tr><td>03/11/2026</td><td>KIRA TEST COFFEE</td><td>12.50</td><td></td><td>987.50</td></tr>
<tr><td>04/11/2026</td><td>KIRA TEST SALARY</td><td></td><td>250.00</td><td>1,237.50</td></tr>
<tr><td>05/11/2026</td><td>KIRA TEST GROCER</td><td>40.00</td><td></td><td>1,197.50</td></tr>
</table><a href="#">Log Out</a>"""
PAGES = {"/my/login": LOGIN, "/my/accounts": ACCOUNTS, "/my/savings": SAVINGS}


class _Bank(BaseHTTPRequestHandler):
    def do_GET(self):
        body = PAGES.get(self.path.split("?")[0])
        self.send_response(200 if body else 404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write((body or "not found").encode())

    def log_message(self, *a):
        pass


class _Keyring:
    """In-memory stand-in for Windows Credential Manager."""

    def __init__(self):
        self.store = {}

    def set_password(self, service, key, value):
        self.store[(service, key)] = value

    def get_password(self, service, key):
        return self.store.get((service, key))

    def delete_password(self, service, key):
        self.store.pop((service, key), None)


@pytest.fixture()
def fake_bank(tmp_path, monkeypatch):
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Bank)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    ring = _Keyring()
    monkeypatch.setattr(rhb, "_keyring", lambda: ring)
    monkeypatch.setattr(rhb_config, "LOGIN_URL", base + "/my/login")
    monkeypatch.setattr(rhb_config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(rhb_config, "ROUTES_FILE", tmp_path / "rhb_routes.json")
    monkeypatch.setattr(rhb_config, "AGGREGATOR_ROUTES", tmp_path / "no-aggregator.json")
    monkeypatch.setattr(rhb_config, "HEADLESS", True)
    monkeypatch.setattr(rhb_config, "APPROVAL_WAIT_SECONDS", 20)
    monkeypatch.setattr(rhb_config, "TABLE_WAIT_SECONDS", 5)
    (tmp_path / "rhb_routes.json").write_text(json.dumps({
        "login": [{"kind": "field", "field": "username", "id": "username"}, {"kind": "field", "field": "password", "id": "password"},
                  {"kind": "click", "id": "login", "text": "Login"}],
        "accounts": [{"name": "Kira Test Savings", "type": "savings", "steps": [{"kind": "click", "text": "Kira Test Savings"}]}],
    }), encoding="utf-8")
    yield ring
    rhb.JOB.cancel()
    rhb.JOB.wait(20)
    server.shutdown()


CONNECT = """mutation($u: String!, $p: String!) { connect_bank(institution: "rhb", username: $u, password: $p) { id status username_hint } }"""
LIST = "{ bank_connections { id status message username_hint has_credentials last_imported accounts { name type account_name } activity { text } } }"
JOB = "{ connection_job { state phase message results { account captured new } } }"


def test_institutions_list_only_rhb(client):
    banks = gql(client, "{ institutions { key name domain message } }").data["institutions"]
    assert [b["name"] for b in banks] == ["RHB Bank"]


def test_connect_signs_in_reads_and_books_once(client, fake_bank):
    secret = "kira-test-" + "pw-7781"
    r = gql(client, CONNECT, {"u": "kira-test-user", "p": secret})
    assert not r.errors, r.message
    assert secret not in json.dumps(r.data)
    assert r.data["connect_bank"]["username_hint"] == "ki" + "*" * 12
    rhb.JOB.wait(90)
    job = gql(client, JOB).data["connection_job"]
    assert job["state"] == "done", job
    assert job["results"] == [{"account": "Kira Test Savings", "captured": 3, "new": 3}]
    conn = gql(client, LIST).data["bank_connections"][0]
    assert conn["status"] == "active" and conn["has_credentials"] and conn["last_imported"] == 3
    assert conn["accounts"] == [{"name": "Kira Test Savings", "type": "savings", "account_name": "RHB Kira Test Savings"}]
    assert secret not in json.dumps(conn)
    assert fake_bank.store[("kira-rhb", "password")] == secret
    with SessionLocal() as db:
        rows = db.scalars(select(Transaction).where(Transaction.raw_description.like("KIRA TEST%"))).all()
        mine = sorted((t.date.isoformat(), t.amount_cents, t.source_account.name) for t in rows)
    assert mine == [("2026-11-03", -1250, "RHB Kira Test Savings"), ("2026-11-04", 25000, "RHB Kira Test Savings"),
                    ("2026-11-05", -4000, "RHB Kira Test Savings")]

    # a second sync brings in nothing twice
    cid = conn["id"]
    assert not gql(client, "mutation($id: Int!) { sync_bank_connection(id: $id) { id } }", {"id": cid}).errors
    rhb.JOB.wait(90)
    assert gql(client, JOB).data["connection_job"]["results"][0]["new"] == 0

    # disconnecting removes the sign-in but keeps the books
    assert gql(client, "mutation($id: Int!) { disconnect_bank(id: $id) }", {"id": cid}).data["disconnect_bank"] is True
    assert fake_bank.store == {}
    assert gql(client, LIST).data["bank_connections"] == []


def test_members_cannot_connect(client, member, fake_bank):
    r = gql(member, CONNECT, {"u": "kira-test-user", "p": "kira-test-pw"})
    assert r.errors and "Only an admin" in r.message
    assert fake_bank.store == {}


def test_blank_sign_in_is_refused(client, fake_bank):
    r = gql(client, CONNECT, {"u": " ", "p": ""})
    assert r.errors and "User Name and Password" in r.message
