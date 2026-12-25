"""Kira' Ledger menus (recorded 2026-11-15): Add Transaction ▾ Import Bank Transactions… / Import Journal Entries…,
and ⋮ Download CSV / Export CSV to Vault / Download Financial Package…"""
import base64
import csv
import io
import zipfile

from .gqlhelp import gql

IMPORT = "mutation($a: Int!, $f: String!, $b: String!) { import_bank_statement(account_id: $a, filename: $f, file_base64: $b) { imported skipped_locked document_id account_name } }"


def _bank_id(client):
    cats = gql(client, "{ categories { id name subtype } }").data["categories"]
    return next(a["id"] for a in cats if a["subtype"] == "bank")


def test_import_bank_csv(client):
    text = "Date,Description,Amount\n2026-11-02,Kira Test Import Coffee,-12.50\n2026-11-03,Kira Test Import Refund,30.00\n"
    r = gql(client, IMPORT, {"a": _bank_id(client), "f": "kira-test.csv", "b": base64.b64encode(text.encode()).decode()})
    assert not r.errors, r.message
    out = r.data["import_bank_statement"]
    assert out["imported"] == 2 and out["document_id"] > 0
    assert client.get(f"/api/vault/{out['document_id']}/file").status_code == 200


def test_import_bank_rejects_bad_files(client):
    bid = _bank_id(client)
    bad = gql(client, IMPORT, {"a": bid, "f": "notes.txt", "b": base64.b64encode(b"x").decode()})
    assert "PDF, JPG, PNG" in bad.message
    nodate = gql(client, IMPORT, {"a": bid, "f": "k.csv", "b": base64.b64encode(b"Date,Description,Amount\nsoon,Kira Test,5\n").decode()})
    assert "date couldn't be read" in nodate.message
    cats = gql(client, "{ categories { id subtype } }").data["categories"]
    not_bank = next(a["id"] for a in cats if a["subtype"] not in ("bank", "credit_card"))
    assert "bank account or credit card" in gql(client, IMPORT, {"a": not_bank, "f": "k.csv", "b": base64.b64encode(b"Date,Description,Amount\n").decode()}).message


def test_journal_import_previews_then_books(client):
    cats = gql(client, "{ categories { id code name type } }").data["categories"]
    exp = next(a for a in cats if a["type"] == "expense")
    liab = next(a for a in cats if a["type"] == "liability")
    text = ("Journal Number,Date,Category,Description,Party,Debit,Credit,Memo\n"
            f"KT-1,2026-11-20,{exp['name']},Kira test accrual,,100.00,,Kira test accrual\n"
            f"KT-1,2026-11-20,{liab['code']},Kira test accrual,,,100.00,Kira test accrual\n")
    prev = gql(client, "query($c: String!) { journal_import_preview(csv_text: $c) }", {"c": text}).data["journal_import_preview"]
    assert prev["ok"] and len(prev["entries"]) == 1 and prev["entries"][0]["debit"] == 100
    made = gql(client, "mutation($c: String!) { import_journal_entries(csv_text: $c) { created entry_ids } }", {"c": text})
    assert not made.errors, made.message
    assert made.data["import_journal_entries"]["created"] == 1

    unbalanced = text.replace(",,,100.00,", ",,,90.00,")
    prev = gql(client, "query($c: String!) { journal_import_preview(csv_text: $c) }", {"c": unbalanced}).data["journal_import_preview"]
    assert not prev["ok"] and "don't match" in prev["entries"][0]["errors"][0]
    bad = gql(client, "mutation($c: String!) { import_journal_entries(csv_text: $c) { created } }", {"c": unbalanced})
    assert bad.errors and "don't match" in bad.message
    unknown = text.replace(exp["name"], "Kira Test No Such Category")
    prev = gql(client, "query($c: String!) { journal_import_preview(csv_text: $c) }", {"c": unknown}).data["journal_import_preview"]
    assert "isn't in your Categories" in " ".join(prev["entries"][0]["errors"])


def test_download_csv_and_export_to_vault(client):
    r = client.get("/api/ledger/export.csv", params={"start": "2026-10-01", "end": "2026-12-31"})
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"] and "Q4 2026" in r.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][:3] == ["Date", "Transaction", "Reference"] and len(rows) > 1
    debit = sum(float(x[7] or 0) for x in rows[1:])
    credit = sum(float(x[8] or 0) for x in rows[1:])
    assert round(debit, 2) == round(credit, 2)
    v = gql(client, 'mutation { export_ledger_to_vault(start: "2026-10-01", end: "2026-12-31") { document_id filename } }')
    assert not v.errors, v.message
    assert v.data["export_ledger_to_vault"]["filename"] == "Ledger Q4 2026.csv"
    assert client.get(f"/api/vault/{v.data['export_ledger_to_vault']['document_id']}/file").status_code == 200


def test_financial_package_pdf_and_excel(client):
    parts = "general_ledger,trial_balance,profit_and_loss,balance_sheet,cash_flows,ar_aging,ap_aging"
    pdf = client.get("/api/ledger/financial-package", params={"start": "2026-10-01", "end": "2026-12-31", "format": "pdf", "parts": parts})
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF") and ".pdf" in pdf.headers["content-disposition"]
    xl = client.get("/api/ledger/financial-package", params={"start": "2026-10-01", "end": "2026-12-31", "format": "xlsx", "parts": parts})
    assert xl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(xl.content)) as z:
        names = z.namelist()
        assert "xl/workbook.xml" in names and sum(n.startswith("xl/worksheets/") for n in names) == 7
        assert "Trial Balance" in z.read("xl/workbook.xml").decode()
    none = client.get("/api/ledger/financial-package", params={"start": "2026-10-01", "end": "2026-12-31", "format": "pdf", "parts": ""})
    assert none.status_code == 400


def test_trial_balance_balances(client):
    from backend.app.db import SessionLocal
    from backend.app import ledger_export
    from datetime import date

    with SessionLocal() as db:
        tb = ledger_export.trial_balance(db, date(2026, 1, 1), date(2026, 12, 31))
        bs = ledger_export.balance_sheet(db, date(2026, 1, 1), date(2026, 12, 31))
    total = tb["rows"][-1]
    assert total[1] == "Total" and total[2] == total[3]
    assets = next(r[1] for r in bs["rows"] if r[0] == "Total Assets")
    le = next(r[1] for r in bs["rows"] if r[0] == "Total Liabilities & Equity")
    assert round(assets, 2) == round(le, 2)
