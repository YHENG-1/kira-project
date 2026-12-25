"""Banks & Cards' account ⋮ as Kira has it (recorded and clicked 2026-11-15): Download CSV gives
"<workspace>_<start>_<end>.csv" with Category # / Category Name / Split Category # / Split Category Name / Party Name /
Date / Debit / Credit / Memo / Department / Location, newest first; Export CSV to Vault saves the same file in the Vault."""
import csv
import io

from .gqlhelp import gql

COLUMNS = ["Category #", "Category Name", "Split Category #", "Split Category Name", "Party Name", "Date", "Debit", "Credit",
           "Memo", "Department", "Location"]


def _bank(client):
    cats = gql(client, "{ categories { id code name subtype } }").data["categories"]
    return next(a for a in cats if a["subtype"] == "bank")


def test_account_csv_has_kira_columns_and_only_that_account(client):
    bank = _bank(client)
    r = client.get("/api/ledger/export.csv", params={"start": "2000-01-01", "end": "2099-12-31", "account_id": bank["id"]})
    assert r.status_code == 200
    disp = r.headers["content-disposition"]
    assert "_2000-01-01_2099-12-31.csv" in disp and "attachment" in disp
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0] == COLUMNS
    body = rows[1:]
    assert body, "the seeded bank account has activity"
    assert all(x[0] == (bank["code"] or "") and x[1] == bank["name"] for x in body)
    assert all(bool(x[6]) != bool(x[7]) for x in body), "each line is a debit or a credit"
    dates = [x[5] for x in body]
    assert dates == sorted(dates, reverse=True), "newest first, as Kira orders it"
    assert all(x[3] for x in body), "every line names the other side"


def test_account_export_to_vault_and_unknown_account(client):
    bank = _bank(client)
    v = gql(client, "mutation($a: Int) { export_ledger_to_vault(start: \"2026-10-01\", end: \"2026-12-31\", account_id: $a) { document_id filename } }",
            {"a": bank["id"]})
    assert not v.errors, v.message
    out = v.data["export_ledger_to_vault"]
    assert out["filename"].endswith("_2026-10-01_2026-12-31.csv")
    f = client.get(f"/api/vault/{out['document_id']}/file")
    assert f.status_code == 200 and f.content.decode("utf-8-sig").splitlines()[0].startswith("Category #,Category Name")

    missing = client.get("/api/ledger/export.csv", params={"start": "2026-10-01", "end": "2026-12-31", "account_id": 999999})
    assert missing.status_code == 404
    bad = gql(client, "mutation { export_ledger_to_vault(start: \"2026-10-01\", end: \"2026-12-31\", account_id: 999999) { document_id } }")
    assert bad.errors and "doesn't exist" in bad.message
