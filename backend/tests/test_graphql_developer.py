"""Service accounts: keys that let a program call the API, limited to the scopes they were given."""
import base64
import hashlib

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.db import SessionLocal
from backend.app.main import app
from backend.app.models import ServiceAccount

from .gqlhelp import Result, gql

ACCOUNT = "id name description scopes key_hint created_by created_at last_used_at"
CREATE = f"mutation($input: ServiceAccountInput!) {{ create_service_account(input: $input) {{ key account {{ {ACCOUNT} }} }} }}"


def create(client, **input):
    return gql(client, CREATE, {"input": {"name": "Kira Test Integration", "scopes": ["ledger_read"], **input}})


def key_for(client, *scopes):
    return create(client, scopes=list(scopes)).data["create_service_account"]["key"]


def call(key, query, variables=None, path="/api/graphql"):
    """A request from a program: no browser session, only the key."""
    with TestClient(app) as program:
        return Result(program.post(path, json={"query": query, "variables": variables or {}}, headers={"Authorization": f"Bearer {key}"}))


def test_creating_one_shows_its_key_once_and_stores_only_a_hash(client):
    made = create(client, description="Nightly export", scopes=["vault_write", "ledger_read"]).data["create_service_account"]
    key, account = made["key"], made["account"]
    assert key.startswith("kira_sa_") and len(key) > 40
    assert account["name"] == "Kira Test Integration" and account["description"] == "Nightly export"
    assert account["scopes"] == ["ledger_read", "vault_write"] and account["created_by"] == "Test Admin" and account["last_used_at"] is None
    assert account["key_hint"] == key[:12] and key not in str(account)

    listed = gql(client, f"{{ service_accounts {{ {ACCOUNT} }} }}").data["service_accounts"]
    assert listed == [account]
    with SessionLocal() as db:
        row = db.scalar(select(ServiceAccount))
        assert row.key_hash == hashlib.sha256(key.encode()).hexdigest()
        assert key not in " ".join(str(getattr(row, c.name)) for c in ServiceAccount.__table__.columns)


def test_a_service_account_needs_a_name_and_a_known_scope(client):
    assert "name" in create(client, name="  ").message
    assert "at least one scope" in create(client, scopes=[]).message
    assert "Unknown scope" in create(client, scopes=["everything"]).message
    assert gql(client, "{ service_accounts { id } }").data["service_accounts"] == []
    scopes = gql(client, "{ service_account_scopes { key name description } }").data["service_account_scopes"]
    assert [s["key"] for s in scopes] == ["source_sync", "ledger_read", "ledger_write", "vault_write"]


def test_only_an_admin_can_see_create_or_revoke_them(client, member):
    made = create(client).data["create_service_account"]["account"]
    assert create(member).status == 403
    assert gql(member, "{ service_accounts { id } }").status == 403
    assert gql(member, "mutation($id: Int!) { revoke_service_account(id: $id) }", {"id": made["id"]}).status == 403
    assert len(gql(client, "{ service_accounts { id } }").data["service_accounts"]) == 1


def test_a_key_with_ledger_read_can_read_and_nothing_more(client):
    key = key_for(client, "ledger_read")
    read = call(key, "{ categories { id name } meta { company { name } } }")
    assert not read.errors and len(read.data["categories"]) > 5

    refused = call(key, 'mutation { create_transaction(input: {raw_description: "KIRA TEST", amount: -5, date: "2026-11-02"}) { id } }')
    assert refused.status == 403 and "isn't allowed to use create_transaction" in refused.message
    assert call(key, 'mutation { upload_to_vault(filename: "a.txt", file_base64: "aGk=") { id } }').status == 403
    # Using it is noted, so the Developer page can show a key is live.
    assert gql(client, "{ service_accounts { last_used_at } }").data["service_accounts"][0]["last_used_at"]


def test_source_sync_and_vault_write_each_allow_only_their_own_changes(client):
    sync, vault = key_for(client, "source_sync"), key_for(client, "vault_write")
    add = 'mutation { create_transaction(input: {raw_description: "KIRA TEST SYNC", amount: -5, date: "2026-11-02"}) { id raw_description } }'
    upload = "mutation($f: String!) { upload_to_vault(filename: \"kira-test.txt\", file_base64: $f) { id filename uploaded_by } }"
    file = {"f": base64.b64encode(b"hello").decode()}

    made = call(sync, add)
    assert not made.errors and made.data["create_transaction"]["raw_description"] == "KIRA TEST SYNC"
    assert call(sync, upload, file).status == 403
    assert call(sync, "{ categories { id } }").status == 403  # no ledger_read

    stored = call(vault, upload, file)
    assert not stored.errors and stored.data["upload_to_vault"]["uploaded_by"] == "Kira Test Integration (service account)"
    assert call(vault, add).status == 403


def test_no_scope_reaches_admin_work_or_other_changes(client):
    key = key_for(client, "source_sync", "ledger_read", "vault_write")
    for change in (
        'mutation { create_service_account(input: {name: "x", scopes: ["ledger_read"]}) { key } }',
        "mutation { revoke_service_account(id: 1) }",
        'mutation { update_settings(input: {fiscal_year_start: 4}) { fiscal_year_start } }',
        'mutation { lock_periods(months: ["2026-01"]) { key } }',
        "mutation { delete_transaction(id: 1) }",
        'mutation { create_category(input: {name: "Kira Test", type: "expense", subtype: "operating"}) { id } }',
    ):
        assert call(key, change).status == 403, change
    # Even with ledger_read, the list of keys is for admins.
    assert call(key, "{ service_accounts { id } }").status == 403
    assert gql(client, "{ settings { fiscal_year_start } }").data["settings"]["fiscal_year_start"] == 1


def test_a_program_can_discover_the_api(client):
    key = key_for(client, "ledger_read")
    found = call(key, "{ __schema { queryType { name } } __typename }")
    assert not found.errors and found.data["__schema"]["queryType"]["name"] == "Query"


def test_a_key_is_only_accepted_on_the_graphql_endpoint(client):
    key = key_for(client, "source_sync", "ledger_read", "vault_write")
    headers = {"Authorization": f"Bearer {key}"}
    with TestClient(app) as program:
        assert program.get("/api/users", headers=headers).status_code == 401
        assert program.post("/api/users", json={"name": "x", "email": "x@example.test", "password": "long-enough-password", "role": "admin"}, headers=headers).status_code == 401
        assert program.post("/api/auth/logout", headers=headers).status_code == 401
        assert program.get("/api/vault/1/file", headers=headers).status_code == 401
        assert program.get("/api/graphql", headers=headers).status_code == 401  # the in-browser explorer is for people
        assert program.post("/api/kira-operations", json={"operationName": "ListCategories", "query": "{ x }"}, headers=headers).status_code == 401
        # Nor does it open the WebSocket.
        try:
            with program.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"], headers=headers) as ws:
                ws.send_json({"type": "connection_init"})
                ws.receive_json()
            opened = True
        except Exception:
            opened = False
        assert not opened


def test_wrong_and_revoked_keys_are_turned_away(client):
    key = key_for(client, "ledger_read")
    account = gql(client, "{ service_accounts { id } }").data["service_accounts"][0]
    assert call(key + "x", "{ categories { id } }").status == 401
    assert call("kira_sa_" + "a" * 43, "{ categories { id } }").status == 401
    assert call(key.removeprefix("kira_sa_"), "{ categories { id } }").status == 401
    assert call(key, "{ categories { id } }").status == 200

    assert gql(client, "mutation($id: Int!) { revoke_service_account(id: $id) }", {"id": account["id"]}).data["revoke_service_account"] == account["id"]
    assert call(key, "{ categories { id } }").status == 401
    assert gql(client, "{ service_accounts { id } }").data["service_accounts"] == []
    assert gql(client, "mutation($id: Int!) { revoke_service_account(id: $id) }", {"id": account["id"]}).status == 404


def test_a_key_does_not_weaken_a_signed_in_browser(client, member):
    """A session always wins: adding a key header to a member's browser gives it nothing extra."""
    key = key_for(client, "source_sync", "ledger_read", "vault_write")
    res = member.post("/api/graphql", json={"query": "{ service_accounts { id } }"}, headers={"Authorization": f"Bearer {key}"})
    assert Result(res).status == 403
