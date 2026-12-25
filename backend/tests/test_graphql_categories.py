"""The GraphQL API itself: it is real GraphQL, it needs a signed-in user, and it reports refusals properly."""
from fastapi.testclient import TestClient

from backend.app.main import app

from .gqlhelp import CATEGORY_FIELDS, gql


def test_graphql_needs_a_signed_in_user(client):
    body = {"query": "{ categories { id } }"}
    assert client.post("/api/graphql", json=body).status_code == 200
    stranger = TestClient(app)  # same server, no session cookie
    assert stranger.post("/api/graphql", json=body).status_code == 401
    assert stranger.post("/api/kira-operations", json={"operationName": "ListCategories"}).status_code == 401
    # The old unprotected address is gone altogether.
    assert stranger.post("/graphql", json=body).status_code in (404, 405)


def test_only_the_fields_asked_for_come_back(client):
    data = gql(client, "{ categories { name code } }").data
    assert data["categories"] and all(set(c) == {"name", "code"} for c in data["categories"])


def test_the_schema_can_be_introspected_and_bad_queries_are_refused(client):
    types = gql(client, "{ __schema { queryType { name } types { name } } }").data["__schema"]
    assert types["queryType"]["name"] == "Query"
    assert {"Category", "CategoryInput", "CategoryActivity"} <= {t["name"] for t in types["types"]}
    bad = gql(client, "{ categories { no_such_field } }")
    assert bad.data is None and "no_such_field" in bad.message
    assert gql(client, "this is not graphql {{{").message


def test_refusals_keep_their_message_and_status(client):
    taken = gql(client, "mutation($i: CategoryInput!) { create_category(input: $i) { id } }", {"i": {"name": "Travel", "detail": "travel_entertainment"}})
    assert taken.status == 400 and "already a category called Travel" in taken.message
    missing = gql(client, "mutation { update_category(id: 99999, input: {name: \"X\"}) { id } }")
    assert missing.status == 404


def test_a_category_is_created_changed_and_read_back(client):
    made = gql(client, f"mutation($i: CategoryInput!) {{ create_category(input: $i) {{ {CATEGORY_FIELDS} }} }}", {"i": {"name": "Kira Test Offsite", "detail": "travel_entertainment"}}).data["create_category"]
    assert (made["type"], made["subtype"], made["detail"], made["active"]) == ("expense", "opex", "travel_entertainment", True)
    changed = gql(client, "mutation($id: Int!, $i: CategoryUpdateInput!) { update_category(id: $id, input: $i) { name description parent_id active } }", {"id": made["id"], "i": {"description": "Team trips", "active": False}}).data["update_category"]
    assert changed == {"name": "Kira Test Offsite", "description": "Team trips", "parent_id": None, "active": False}
    listed = gql(client, "{ categories { id active } }").data["categories"]
    assert {"id": made["id"], "active": False} in listed


def test_activity_comments_groups_and_monthly_figures(client):
    software = next(c for c in gql(client, "{ categories { id name } }").data["categories"] if c["name"] == "Software & SaaS")
    activity = gql(client, "query($id: Int!) { category_activity(account_id: $id) { total lines { date amount account_name counter_account_name } } }", {"id": software["id"]}).data["category_activity"]
    assert activity["lines"] and round(sum(l["amount"] for l in activity["lines"]), 2) == activity["total"]
    assert gql(client, "{ category_activity { total } }").status == 400
    drill = gql(client, "query($id: Int!) { account_activity(account_id: $id) { account { name } total lines { running } } }", {"id": software["id"]}).data["account_activity"]
    assert drill["account"]["name"] == "Software & SaaS" and drill["total"] == activity["total"]

    key = str(software["id"])
    posted = gql(client, "mutation($k: String!) { add_category_comment(key: $k, text: \"Kira test comment\") { id by text } }", {"k": key}).data["add_category_comment"]
    assert posted["text"] == "Kira test comment" and posted["by"] == "Test Admin"
    assert [c["text"] for c in gql(client, "query($k: String!) { category_comments(key: $k) { text } }", {"k": key}).data["category_comments"]] == ["Kira test comment"]
    assert gql(client, "mutation { add_category_comment(key: \"nope\", text: \"x\") { id } }").status == 404

    groups = gql(client, "{ category_groups { key name code } }").data["category_groups"]
    assert [g["key"] for g in groups][:2] == ["asset", "liability"]
    renumbered = gql(client, "mutation { update_category_group(key: \"opex\", input: {description: \"Kira test\"}) { key description } }").data["update_category_group"]
    assert renumbered == {"key": "opex", "description": "Kira test"}

    monthly = gql(client, "{ categories_monthly(months: 3) { keys series { account_id values } } }").data["categories_monthly"]
    assert len(monthly["keys"]) == 3 and all(len(s["values"]) == 3 for s in monthly["series"])
    assert len(gql(client, "{ category_subtypes { key } }").data["category_subtypes"]) == 61
    suggestion = gql(client, "{ category_suggestions { key name } }").data["category_suggestions"][0]
    activated = gql(client, "mutation($k: String!) { activate_category_suggestion(key: $k) { name active } }", {"k": suggestion["key"]}).data["activate_category_suggestion"]
    assert activated == {"name": suggestion["name"], "active": True}
