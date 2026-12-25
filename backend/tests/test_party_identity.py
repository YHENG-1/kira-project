"""A customer's or vendor's Identity card, edited on its own page as in Kira (pencil "Edit Customer Identity"):
Type (Business / Individual), Name, Email, Legal Name, Description, Website and Account Number, saved with Save."""
from .gqlhelp import gql

PROFILE = "query($id: Int!) { party_profile(id: $id) { id name kind party_type email legal_name description website account_number } }"
UPDATE = (
    "mutation($id: Int!, $i: PartyProfileInput!) { update_party(id: $id, input: $i) "
    "{ id name party_type email legal_name description website account_number } }"
)


def first_customer(client):
    parties = gql(client, '{ parties(kind: "customer") { id name } }').data["parties"]
    assert parties
    return parties[0]


def test_identity_starts_as_a_business_with_empty_details(client):
    p = first_customer(client)
    got = gql(client, PROFILE, {"id": p["id"]}).data["party_profile"]
    assert got["name"] == p["name"] and got["kind"] == "customer"
    assert got["party_type"] == "business"
    assert got["legal_name"] == got["description"] == got["website"] == got["account_number"] == ""


def test_saving_the_identity_changes_only_what_was_sent(client):
    p = first_customer(client)
    res = gql(
        client,
        UPDATE,
        {"id": p["id"], "i": {"name": "Kira Test Renamed Co", "party_type": "individual", "email": " ap@example.test ", "website": "example.test"}},
    )
    assert not res.errors, res.message
    saved = res.data["update_party"]
    assert saved["name"] == "Kira Test Renamed Co" and saved["party_type"] == "individual"
    assert saved["email"] == "ap@example.test" and saved["website"] == "example.test"
    assert saved["legal_name"] == ""
    # Read back, and the transactions follow the new name.
    assert gql(client, PROFILE, {"id": p["id"]}).data["party_profile"]["name"] == "Kira Test Renamed Co"
    names = {x["id"]: x["name"] for x in gql(client, '{ parties(kind: "customer") { id name } }').data["parties"]}
    assert names[p["id"]] == "Kira Test Renamed Co"


def test_name_is_required_and_unique(client):
    parties = gql(client, '{ parties(kind: "customer") { id name } }').data["parties"]
    a, b = parties[0], parties[1]
    assert gql(client, UPDATE, {"id": a["id"], "i": {"name": "  "}}).errors
    clash = gql(client, UPDATE, {"id": a["id"], "i": {"name": b["name"].upper()}})
    assert clash.errors and "already" in clash.message
    assert gql(client, UPDATE, {"id": a["id"], "i": {"party_type": "robot"}}).errors
    # Saving its own name again is fine.
    assert not gql(client, UPDATE, {"id": a["id"], "i": {"name": a["name"]}}).errors


def test_unknown_party_is_not_found(client):
    assert gql(client, PROFILE, {"id": 999999}).errors
    assert gql(client, UPDATE, {"id": 999999, "i": {"name": "Kira Test"}}).errors
