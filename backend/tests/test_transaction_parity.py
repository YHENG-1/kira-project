"""Side-by-side Kira parity regression tests for transaction lifecycle, checks, and P&L rollups."""
from datetime import date

from sqlalchemy import select

from backend.app import graphql_schema
from backend.app.db import SessionLocal
from backend.app.models import Party, PeriodLock, Transaction
from .gqlhelp import books, cats, gql


def _review_items(client):
    res = gql(client, '{ review_items(group: "Book") }')
    assert not res.errors, res.message
    return res.data["review_items"]


def test_unrecognized_expense_and_inflow_trigger_both_uncategorized_and_missing_party_checks(client):
    # Kira Test Cases 1 & 3: unrecognized manual transactions keep party unset (No Party)
    # and trigger BOTH uncategorized AND missing_vendor / missing_customer review items (+2 each).
    exp_res = books.create_transaction(
        client,
        json={"date": "2026-10-28", "raw_description": "KIRA-BENCH-01 Mystery Hardware Shop", "amount": -142.50},
    )
    assert exp_res.status_code == 200, exp_res.text
    exp = exp_res.json()
    assert exp["party"] is None
    assert exp["category"] is None
    assert exp["status"] == "needs_review"

    inc_res = books.create_transaction(
        client,
        json={"date": "2026-10-30", "raw_description": "KIRA-BENCH-03 ACME CLIENT RETAINER", "amount": 1500.0},
    )
    assert inc_res.status_code == 200, inc_res.text
    inc = inc_res.json()
    assert inc["party"] is None
    assert inc["category"] is None
    assert inc["status"] == "needs_review"

    with SessionLocal() as db:
        assert db.scalar(select(Party).where(Party.name == "Mystery Hardware Shop")) is None
        assert db.scalar(select(Party).where(Party.name == "Acme Client Retainer")) is None

    keys = {item["key"] for item in _review_items(client)}
    assert {f"uncategorized:t{exp['id']}", f"missing_vendor:t{exp['id']}"} <= keys
    assert {f"uncategorized:t{inc['id']}", f"missing_customer:t{inc['id']}"} <= keys

    # Kira Test Case 5: categorizing clears Uncategorized, while MissingVendor stays open until vendor is set.
    office = next(a for a in cats.accounts(client).json() if a["name"] == "Office Supplies")
    upd = books.update_transaction(client, exp["id"], json={"category_account_id": office["id"], "confirm": True})
    assert upd.status_code == 200, upd.text
    keys_after_cat = {item["key"] for item in _review_items(client)}
    assert f"uncategorized:t{exp['id']}" not in keys_after_cat
    assert f"missing_vendor:t{exp['id']}" in keys_after_cat

    # Setting a vendor clears MissingVendor, and clearing party_id/party_name re-opens it.
    books.update_transaction(client, exp["id"], json={"party_name": "Hardware Barn"})
    assert f"missing_vendor:t{exp['id']}" not in {item["key"] for item in _review_items(client)}
    books.update_transaction(client, exp["id"], json={"party_id": None})
    assert books.transaction(client, exp["id"]).json()["party"] is None
    assert f"missing_vendor:t{exp['id']}" in {item["key"] for item in _review_items(client)}


def test_known_merchant_still_auto_categorizes_without_entering_review_queue(client):
    # Kira Test Case 2: known SaaS vendor FIGMA resolves vendor + Software & SaaS and skips Book review queue.
    res = books.create_transaction(
        client,
        json={"date": "2026-10-29", "raw_description": "KIRA-BENCH-02 FIGMA PRO PLAN", "amount": -299.0},
    )
    assert res.status_code == 200, res.text
    txn = res.json()
    assert txn["party"]["name"] == "Figma"
    assert txn["category"]["code"] == "6200"
    assert txn["status"] == "categorized"

    keys = {item["key"] for item in _review_items(client)}
    assert f"uncategorized:t{txn['id']}" not in keys
    assert f"missing_vendor:t{txn['id']}" not in keys


def test_uncategorized_income_rolls_up_under_revenue_not_other_income_in_pnl(client):
    # On Kira, Uncategorized Income rolls into Revenue (40000 parent), not Other Income.
    before = books.pnl(client, "months=1&end=2026-10-31").json()["blocks"]
    rev_before = next(b for b in before if b["key"] == "revenue")["total"]
    other_before = next(b for b in before if b["key"] == "other")["total"]

    inc = books.create_transaction(
        client,
        json={"date": "2026-10-30", "raw_description": "KIRA-BENCH-03 ACME CLIENT RETAINER", "amount": 1500.0},
    ).json()
    assert inc["category"] is None

    after = books.pnl(client, "months=1&end=2026-10-31").json()["blocks"]
    rev_block = next(b for b in after if b["key"] == "revenue")
    other_block = next(b for b in after if b["key"] == "other")
    assert round(rev_block["total"] - rev_before, 2) == 1500.0
    assert round(other_block["total"] - other_before, 2) == 0.0
    assert any(r["code"] == "4999" and r["values"][0] == 1500.0 for r in rev_block["rows"])


def test_create_transaction_accepts_explicit_fields_and_validates_like_kira(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}
    dept = books.create_dimension(client, json={"kind": "department", "name": "Engineering"}).json()

    # Whitespace description is rejected cleanly.
    assert books.create_transaction(client, json={"date": "2026-10-28", "raw_description": "   ", "amount": -25}).status_code == 400
    # Locked month is rejected with 409.
    locked_res = books.create_transaction(client, json={"date": "2026-09-15", "raw_description": "KIRA-BENCH-04 Locked", "amount": -10})
    assert locked_res.status_code == 409 and "September 2026 is locked" in locked_res.json()["detail"]

    # Explicit category + optional party + dimension + reference via GraphQL create_transaction.
    created = gql(
        client,
        """mutation($input: TransactionInput!) {
          create_transaction(input: $input) {
            id status confidence reference department_id
            category { code }
            party { name }
          }
        }""",
        {
            "input": {
                "date": "2026-10-28",
                "raw_description": "Custom Cloud Note",
                "amount": -42.0,
                "source_account_code": "1000",
                "category_account_id": accounts["6400"]["id"],
                "department_id": dept["id"],
                "reference": "INV-BENCH-1",
            }
        },
    )
    assert not created.errors, created.message
    tx = created.data["create_transaction"]
    assert tx["category"]["code"] == "6400"
    assert tx["status"] == "confirmed"
    assert tx["confidence"] == 1.0
    assert tx["party"] is None
    assert tx["department_id"] == dept["id"]
    assert tx["reference"] == "INV-BENCH-1"

    # Explicit suspense category keeps status='needs_review' and flags Uncategorized in Checklist.
    suspense = books.create_transaction(
        client,
        json={
            "date": "2026-10-29",
            "raw_description": "Explicit Suspense Test",
            "amount": -50.0,
            "category_account_id": accounts["6999"]["id"],
        },
    )
    assert suspense.status_code == 200, suspense.text
    s_tx = suspense.json()
    assert s_tx["category"]["code"] == "6999" and s_tx["status"] == "needs_review"
    assert f"uncategorized:t{s_tx['id']}" in {item["key"] for item in _review_items(client)}


def test_correcting_unrecognized_transaction_propagates_to_matching_pending_item(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}
    first = books.create_transaction(
        client, json={"date": "2026-10-28", "raw_description": "KIRA-BENCH-PROP HARDWARE ONE 101", "amount": -35.0}
    ).json()
    second = books.create_transaction(
        client, json={"date": "2026-10-29", "raw_description": "KIRA-BENCH-PROP HARDWARE ONE 102", "amount": -45.0}
    ).json()
    assert first["party"] is None and second["party"] is None
    assert first["status"] == "needs_review" and second["status"] == "needs_review"

    upd = gql(
        client,
        """mutation($id: Int!, $c: Int!) {
          update_transaction(id: $id, input: {category_account_id: $c, confirm: true}) {
            propagated_count
            transaction { id status category { code } }
          }
        }""",
        {"id": first["id"], "c": accounts["6300"]["id"]},
    )
    assert not upd.errors, upd.message
    assert upd.data["update_transaction"]["propagated_count"] == 1
    second_after = books.transaction(client, second["id"]).json()
    assert second_after["category"]["code"] == "6300"
    assert second_after["status"] == "categorized"


def test_manual_pay_out_and_pay_in_trigger_review_checks(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}

    out_res = books.create_journal(
        client,
        json={
            "date": "2026-10-28",
            "memo": "Manual cloud test",
            "kind": "pay_out",
            "lines": [
                {"account_id": accounts["6999"]["id"], "debit": 120.0, "description": "Unclassified spend"},
                {"account_id": accounts["1000"]["id"], "credit": 120.0},
            ],
        },
    )
    assert out_res.status_code == 200, out_res.text
    out_id = out_res.json()["id"]

    in_res = books.create_journal(
        client,
        json={
            "date": "2026-10-29",
            "memo": "Manual deposit",
            "kind": "pay_in",
            "lines": [
                {"account_id": accounts["1000"]["id"], "debit": 250.0},
                {"account_id": accounts["4000"]["id"], "credit": 250.0, "description": "Platform payment"},
            ],
        },
    )
    assert in_res.status_code == 200, in_res.text
    in_id = in_res.json()["id"]

    keys = {item["key"] for item in _review_items(client)}
    assert {f"uncategorized:j{out_id}", f"missing_vendor:j{out_id}"} <= keys
    assert f"missing_customer:j{in_id}" in keys
    assert f"uncategorized:j{in_id}" not in keys

    en = gql(client, 'mutation { update_review_check(name: "missing_receipt", enabled: true) { enabled } }')
    assert not en.errors, en.message
    assert f"missing_receipt:j{out_id}" in {item["key"] for item in _review_items(client)}

    act = gql(client, f'{{ review_item_activity(key: "missing_vendor:j{out_id}") }}')
    assert not act.errors, act.message
    assert any(ev["kind"] == "created" for ev in act.data["review_item_activity"]["history"])

    je = books.journal_entry(client, out_id).json()
    expense_line = next(l for l in je["lines"] if l["debit"] > 0)
    assert books.update_journal_line(client, expense_line["id"], json={"party_name": "Cloud Host"}).status_code == 200
    assert f"missing_vendor:j{out_id}" not in {item["key"] for item in _review_items(client)}


def test_approve_needs_review_skips_locked_and_suspense_and_audit_log_identifies_bank_vs_manual(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}

    suspense_tx = books.create_transaction(
        client,
        json={"date": "2026-11-04", "raw_description": "KIRA-APPROVE-SUSPENSE", "amount": -65.0, "category_account_id": accounts["6999"]["id"]},
    ).json()
    with SessionLocal() as db:
        locked_tx = Transaction(
            date=date(2026, 10, 15),
            raw_description="KIRA-APPROVE-LOCKED",
            description="KIRA-APPROVE-LOCKED",
            amount_cents=-4500,
            source_account_id=accounts["1000"]["id"],
            category_account_id=accounts["6200"]["id"],
            status="needs_review",
        )
        ready_tx = Transaction(
            date=date(2026, 11, 5),
            raw_description="KIRA-APPROVE-READY",
            description="KIRA-APPROVE-READY",
            amount_cents=-5500,
            source_account_id=accounts["1000"]["id"],
            category_account_id=accounts["6200"]["id"],
            status="needs_review",
        )
        db.add_all([locked_tx, ready_tx])
        db.flush()
        db.add(PeriodLock(month="2026-10"))
        db.commit()
        locked_id = locked_tx.id
        ready_id = ready_tx.id

    manual_res = books.create_journal(
        client,
        json={
            "date": "2026-11-05",
            "memo": "Audit attribution check",
            "kind": "pay_out",
            "lines": [
                {"account_id": accounts["6200"]["id"], "debit": 15.0, "party_name": "Figma"},
                {"account_id": accounts["1000"]["id"], "credit": 15.0},
            ],
        },
    )
    assert manual_res.status_code == 200
    manual_id = manual_res.json()["id"]

    res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "AskAssistant",
            "query": "mutation AskAssistant { askAssistant { threadId } }",
            "variables": {
                "qaResponses": [
                    {
                        "questionId": "q-1",
                        "choiceId": "approve_needs_review",
                        "question": "Approve transactions?",
                        "answer": "Approve",
                    }
                ]
            },
        },
    )
    assert res.status_code == 200, res.text
    assert books.transaction(client, ready_id).json()["status"] == "confirmed"
    assert books.transaction(client, suspense_tx["id"]).json()["status"] == "needs_review"
    assert books.transaction(client, locked_id).json()["status"] == "needs_review"

    with SessionLocal() as db:
        events = graphql_schema.list_kira_audit_log(db)
    by_id = {e["id"]: e for e in events}
    manual_ev = by_id[f"audit-je-{manual_id}"]
    assert manual_ev["event"] == "Manual Entry Created"
    assert manual_ev["source"] == "User"
    bank_ev = next(e for e in events if e["event"] == "Transaction Posted")
    assert bank_ev["actor"] == "Kira AI" and bank_ev["source"] == "Kira AI"


def test_create_invoice_and_bill_validate_party_locks_and_active_category(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}

    assert books.create_invoice(client, json={"customer_name": "   ", "amount": 100.0, "issue_date": "2026-10-28"}).status_code == 400
    assert books.create_invoice(client, json={"customer_name": "Test Client", "amount": 100.0, "issue_date": "2026-09-15"}).status_code == 409

    assert books.create_bill(client, json={"vendor_name": "   ", "number": "B-1", "amount": 100.0, "bill_date": "2026-10-28"}).status_code == 400
    assert books.create_bill(client, json={"vendor_name": "Cloud Inc", "number": "B-2", "amount": 100.0, "bill_date": "2026-09-15"}).status_code == 409
    assert books.create_bill(client, json={"vendor_name": "Cloud Inc", "number": "B-3", "amount": 100.0, "expense_account_code": "999999", "bill_date": "2026-10-28"}).status_code == 404

    cats.update(client, accounts["6200"]["id"], json={"active": False})
    assert books.create_bill(client, json={"vendor_name": "Cloud Inc", "number": "B-4", "amount": 100.0, "expense_account_code": "6200", "bill_date": "2026-10-28"}).status_code == 400


def test_source_account_and_kira_category_mutations_enforce_integrity(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}

    assert books.create_transaction(client, json={"date": "2026-10-28", "raw_description": "Missing bank", "amount": -10, "source_account_code": "999999"}).status_code == 404
    assert books.create_transaction(client, json={"date": "2026-10-28", "raw_description": "Expense as bank", "amount": -10, "source_account_code": "6200"}).status_code == 400

    dup_name = client.post(
        "/api/kira-operations",
        json={"operationName": "CreateCategory", "variables": {"category": {"name": "Software & SaaS", "code": "6298", "type": "Expenses"}}},
    ).json()
    assert dup_name["errors"] and "already a category" in dup_name["errors"][0]["message"]

    dup_code = client.post(
        "/api/kira-operations",
        json={"operationName": "CreateCategory", "variables": {"category": {"name": "Unique SaaS", "code": "6200", "type": "Expenses"}}},
    ).json()
    assert dup_code["errors"] and "already used" in dup_code["errors"][0]["message"]

    deact = client.post(
        "/api/kira-operations",
        json={"operationName": "UpdateCategoryStatus", "variables": {"categoryId": str(accounts["1000"]["id"]), "categoryState": "CategoryInactive"}},
    ).json()
    assert deact["errors"] and "rely on it" in deact["errors"][0]["message"]


def test_split_transaction_posts_balanced_journal_updates_pnl_and_validates(client):
    accounts = {a["code"]: a for a in cats.accounts(client).json()}
    dept_a = books.create_dimension(client, json={"kind": "department", "name": "EngineeringSplit"}).json()
    dept_b = books.create_dimension(client, json={"kind": "department", "name": "SalesSplit"}).json()

    created = books.create_transaction(
        client,
        json={"date": "2026-10-28", "raw_description": "SPLIT TARGET VENDOR", "amount": -120.0},
    )
    assert created.status_code == 200, created.text
    tid = created.json()["id"]

    # Bad split: fewer than 2 lines or mismatched sum are refused.
    bad_count = gql(
        client,
        """mutation($id: Int!, $s: [TransactionSplitLineInput!]!) {
          split_transaction(id: $id, splits: $s) { transaction { id } }
        }""",
        {"id": tid, "s": [{"category_account_id": accounts["6200"]["id"], "amount": 120.0}]},
    )
    assert bad_count.errors

    bad_sum = gql(
        client,
        """mutation($id: Int!, $s: [TransactionSplitLineInput!]!) {
          split_transaction(id: $id, splits: $s) { transaction { id } }
        }""",
        {
            "id": tid,
            "s": [
                {"category_account_id": accounts["6200"]["id"], "amount": 50.0},
                {"category_account_id": accounts["6300"]["id"], "amount": 50.0},
            ],
        },
    )
    assert bad_sum.errors

    # Valid split across two expense categories and two departments.
    ok = gql(
        client,
        """mutation($id: Int!, $s: [TransactionSplitLineInput!]!) {
          split_transaction(id: $id, splits: $s) {
            transaction {
              id
              status
              flags
              splits { index amount amount_cents department_id category { code } }
              journal_entry { lines { account_code debit credit } }
            }
          }
        }""",
        {
            "id": tid,
            "s": [
                {"category_account_id": accounts["6200"]["id"], "amount": 75.0, "description": "Cloud part", "department_id": dept_a["id"]},
                {"category_account_id": accounts["6300"]["id"], "amount": 45.0, "description": "Travel part", "department_id": dept_b["id"]},
            ],
        },
    )
    assert not ok.errors, ok.message
    tx = ok.data["split_transaction"]["transaction"]
    assert tx["status"] == "confirmed"
    assert "split" in tx["flags"]
    assert len(tx["splits"]) == 2
    assert [sp["category"]["code"] for sp in tx["splits"]] == ["6200", "6300"]
    detail = books.transaction(client, tid).json()
    je_lines = detail["journal_entry"]["lines"]
    assert sum(l["debit"] for l in je_lines) == sum(l["credit"] for l in je_lines) == 120.0
    assert f"uncategorized:t{tid}" not in {item["key"] for item in _review_items(client)}

    # P&L by department attributes $75 to EngineeringSplit and $45 to SalesSplit.
    pnl_dept = gql(
        client,
        '{ profit_and_loss(months: 1, end: "2026-10-31", by: "department") { periods blocks { type key rows { code values } } } }',
    ).data["profit_and_loss"]
    col_a = pnl_dept["periods"].index("EngineeringSplit")
    col_b = pnl_dept["periods"].index("SalesSplit")
    rows = {r["code"]: r["values"] for b in pnl_dept["blocks"] if b["rows"] for r in b["rows"]}
    assert rows["6200"][col_a] == 75.0
    assert rows["6300"][col_b] == 45.0

    # Picking a single category clears split mode and resets splits.
    unsplit = gql(
        client,
        """mutation($id: Int!, $c: Int!) {
          update_transaction(id: $id, input: {category_account_id: $c, confirm: true}) {
            transaction { id flags splits { index } }
          }
        }""",
        {"id": tid, "c": accounts["6200"]["id"]},
    )
    assert not unsplit.errors, unsplit.message
    u_tx = unsplit.data["update_transaction"]["transaction"]
    assert u_tx["splits"] == []
    assert "split" not in u_tx["flags"]
    assert len(books.transaction(client, tid).json()["journal_entry"]["lines"]) == 2


def test_accounting_basis_cash_vs_accrual_on_pnl_and_balance_sheet(client):
    def block_total(report, key):
        for b in report["blocks"]:
            if b["key"] == key:
                vals = b.get("values")
                return vals[-1] if vals is not None else b["total"]
        raise AssertionError(key)

    def row_val(report, code):
        for b in report["blocks"]:
            for r in b.get("rows") or []:
                if r["code"] == code:
                    return r["values"][-1]
        return 0.0

    # Seeded demo data already has open invoices/bills; capture baseline deltas first.
    base_acc = gql(client, '{ profit_and_loss(months: 1, end: "2026-10-31", basis: "accrual") { blocks { key total values } } }').data["profit_and_loss"]
    base_cash = gql(client, '{ profit_and_loss(months: 1, end: "2026-10-31", basis: "cash") { blocks { key total values } } }').data["profit_and_loss"]
    base_rev_diff = round(block_total(base_acc, "revenue") - block_total(base_cash, "revenue"), 2)
    base_opex_diff = round(block_total(base_acc, "opex") - block_total(base_cash, "opex"), 2)
    base_2m_acc = gql(client, '{ profit_and_loss(months: 2, basis: "accrual") { blocks { key total } } }').data["profit_and_loss"]
    base_2m_cash = gql(client, '{ profit_and_loss(months: 2, basis: "cash") { blocks { key total } } }').data["profit_and_loss"]
    base_2m_rev_diff = round(block_total(base_2m_acc, "revenue") - block_total(base_2m_cash, "revenue"), 2)
    bs_base_acc = gql(client, '{ balance_sheet(months: 1, as_of: "2026-10-31", basis: "accrual") { blocks { key rows { code values } } } }').data["balance_sheet"]
    bs_base_cash = gql(client, '{ balance_sheet(months: 1, as_of: "2026-10-31", basis: "cash") { blocks { key rows { code values } } } }').data["balance_sheet"]
    base_ar_diff = round(row_val(bs_base_acc, "1100") - row_val(bs_base_cash, "1100"), 2)
    base_ap_diff = round(row_val(bs_base_acc, "2100") - row_val(bs_base_cash, "2100"), 2)

    # Issue a $900 invoice in Oct 2026 (unpaid -> recognized on Accrual, excluded on Cash).
    inv_res = books.create_invoice(
        client,
        json={"customer_name": "CashBasisClient", "amount": 900.0, "issue_date": "2026-10-15"},
    )
    assert inv_res.status_code == 200, inv_res.text
    inv_id = inv_res.json()["id"]

    # Create an unpaid $400 bill in Oct 2026 (open -> recognized on Accrual, excluded on Cash).
    bill_res = books.create_bill(
        client,
        json={"vendor_name": "CashBasisVendor", "number": "BILL-CASH-1", "amount": 400.0, "bill_date": "2026-10-16"},
    )
    assert bill_res.status_code == 200, bill_res.text

    pnl_acc = gql(
        client,
        '{ profit_and_loss(months: 1, end: "2026-10-31", basis: "accrual") { basis blocks { key total values rows { code values } } } }',
    ).data["profit_and_loss"]
    pnl_cash = gql(
        client,
        '{ profit_and_loss(months: 1, end: "2026-10-31", basis: "cash") { basis blocks { key total values rows { code values } } } }',
    ).data["profit_and_loss"]
    assert pnl_acc["basis"] == "accrual"
    assert pnl_cash["basis"] == "cash"
    assert round((block_total(pnl_acc, "revenue") - block_total(pnl_cash, "revenue")) - base_rev_diff, 2) == 900.0
    assert round((block_total(pnl_acc, "opex") - block_total(pnl_cash, "opex")) - base_opex_diff, 2) == 400.0

    bs_acc = gql(
        client,
        '{ balance_sheet(months: 1, as_of: "2026-10-31", basis: "accrual") { basis balanced blocks { key rows { code values } } } }',
    ).data["balance_sheet"]
    bs_cash = gql(
        client,
        '{ balance_sheet(months: 1, as_of: "2026-10-31", basis: "cash") { basis balanced blocks { key rows { code values } } } }',
    ).data["balance_sheet"]
    assert bs_acc["balanced"] is True
    assert bs_cash["balanced"] is True
    assert round((row_val(bs_acc, "1100") - row_val(bs_cash, "1100")) - base_ar_diff, 2) == 900.0
    assert round((row_val(bs_acc, "2100") - row_val(bs_cash, "2100")) - base_ap_diff, 2) == 400.0

    # Paying the invoice realizes the $900 revenue on paid_date under Cash basis (accrual keeps it on issue_date).
    paid = gql(client, "mutation($id: Int!) { pay_invoice(id: $id) { status } }", {"id": inv_id})
    assert not paid.errors, paid.message
    acc_2m = gql(client, '{ profit_and_loss(months: 2, basis: "accrual") { blocks { key total } } }').data["profit_and_loss"]
    cash_2m = gql(client, '{ profit_and_loss(months: 2, basis: "cash") { blocks { key total } } }').data["profit_and_loss"]
    assert round((block_total(acc_2m, "revenue") - block_total(cash_2m, "revenue")) - base_2m_rev_diff, 2) == 0.0

    bad_basis = gql(client, '{ profit_and_loss(months: 1, basis: "hybrid") { periods } }')
    assert bad_basis.errors


def test_singular_reopen_review_item_and_party_graphql_mutations(client):
    exp = books.create_transaction(
        client, json={"date": "2026-10-28", "raw_description": "KIRA-REOPEN-SINGLE TEST", "amount": -25.0}
    ).json()
    key = f"uncategorized:t{exp['id']}"
    assert key in {item["key"] for item in _review_items(client)}

    dis = gql(client, "mutation($k: String!) { dismiss_review_item(key: $k) }", {"k": key})
    assert not dis.errors and dis.data["dismiss_review_item"] is True
    assert key not in {item["key"] for item in _review_items(client)}

    reopen = gql(client, "mutation($k: String!) { reopen_review_item(key: $k) }", {"k": key})
    assert not reopen.errors and reopen.data["reopen_review_item"] is True
    assert key in {item["key"] for item in _review_items(client)}

    p1 = client.post("/api/parties", json={"name": "MergePrimaryTest", "kind": "vendor"}).json()["id"]
    p2 = client.post("/api/parties", json={"name": "MergeSecondaryTest", "kind": "vendor"}).json()["id"]
    tx = books.create_transaction(
        client, json={"date": "2026-10-28", "raw_description": "TXN ON SECONDARY", "amount": -60.0, "party_id": p2}
    ).json()
    assert tx["party"]["id"] == p2

    merged = gql(
        client,
        "mutation($p: Int!, $s: [Int!]!) { merge_parties(primary_party_id: $p, secondary_party_ids: $s) { ok primary_party_id moved_transactions } }",
        {"p": p1, "s": [p2]},
    )
    assert not merged.errors, merged.message
    assert merged.data["merge_parties"]["ok"] is True
    assert merged.data["merge_parties"]["moved_transactions"] == 1
    assert books.transaction(client, tx["id"]).json()["party"]["id"] == p1

    w9 = gql(
        client,
        'mutation($id: Int!) { request_party_w9(party_id: $id, email: "ap@merge.test") { ok party_id w9_status } }',
        {"id": p1},
    )
    assert not w9.errors, w9.message
    assert w9.data["request_party_w9"]["w9_status"] == "awaiting_w9"


def test_open_bill_and_invoice_full_lifecycle(client):
    from sqlalchemy.orm import selectinload

    from backend.app.models import JournalEntry

    # 1. Manual open bill -> detail -> edit -> accrual entry updated -> custom pay_bill -> delete refusal
    created_b = gql(
        client,
        """mutation {
          create_bill(input: { vendor_name: "KiraLifecycleVendor", number: "BILL-LC-1", amount: 250.0, expense_account_code: "6500", memo: "Initial retainer" }) { id number }
        }""",
    )
    assert not created_b.errors, created_b.message
    bid = created_b.data["create_bill"]["id"]

    upd_b = gql(
        client,
        """mutation($id: Int!) {
          update_bill(id: $id, input: { amount: 310.5, memo: "Revised retainer", reference: "PO-99" }) {
            id status amount items_amount memo reference lines { description qty price account_id }
          }
        }""",
        {"id": bid},
    )
    assert not upd_b.errors, upd_b.message
    bd = upd_b.data["update_bill"]
    assert bd["status"] == "open" and bd["amount"] == 310.5 and bd["memo"] == "Revised retainer" and bd["reference"] == "PO-99"

    # Verify accrual JE reflects updated 310.50 amount
    with SessionLocal() as db:
        je_bill = db.scalar(
            select(JournalEntry).options(selectinload(JournalEntry.lines)).where(JournalEntry.source == "bill", JournalEntry.ref_id == bid)
        )
        assert je_bill is not None
        assert sum(l.debit_cents for l in je_bill.lines) == 31050
        assert sum(l.credit_cents for l in je_bill.lines) == 31050

    # Create a second open bill and delete it cleanly (removing its accrual JE too)
    b2 = gql(
        client,
        """mutation {
          create_bill(input: { vendor_name: "KiraLifecycleVendor", number: "BILL-LC-DEL", amount: 120.0, expense_account_code: "6500" }) { id }
        }""",
    ).data["create_bill"]["id"]
    with SessionLocal() as db:
        je_b2_id = db.scalar(select(JournalEntry.id).where(JournalEntry.source == "bill", JournalEntry.ref_id == b2))
        assert je_b2_id is not None
    del_b2 = gql(client, "mutation($id: Int!) { delete_bill(id: $id) }", {"id": b2})
    assert not del_b2.errors and del_b2.data["delete_bill"] is True
    with SessionLocal() as db:
        assert db.get(JournalEntry, je_b2_id) is None

    # Pay first open bill with custom date/reference
    bank_acct = next(a["id"] for a in cats.accounts(client).json() if a["subtype"] == "bank")
    paid_b = gql(
        client,
        'mutation($id: Int!, $src: Int!) { pay_bill(id: $id, paid_date: "2026-10-29", source_account_id: $src, reference: "ACH-771") { status transaction_id } }',
        {"id": bid, "src": bank_acct},
    )
    assert not paid_b.errors, paid_b.message
    assert paid_b.data["pay_bill"]["status"] == "paid"
    pay_txn = books.transaction(client, paid_b.data["pay_bill"]["transaction_id"]).json()
    assert pay_txn["date"] == "2026-10-29" and pay_txn["reference"] == "ACH-771"

    # Paid bill cannot be edited or deleted
    assert gql(client, 'mutation($id: Int!) { update_bill(id: $id, input: { memo: "nope" }) { id } }', {"id": bid}).status == 400
    assert gql(client, "mutation($id: Int!) { delete_bill(id: $id) }", {"id": bid}).status == 400

    # 2. Invoice -> update -> custom pay_invoice + delete unpaid invoice
    inv1 = gql(
        client,
        """mutation {
          create_invoice(input: { customer_name: "KiraLifecycleCust", amount: 500.0, issue_date: "2026-10-15", due_days: 15, memo: "Oct License" }) { id number }
        }""",
    )
    assert not inv1.errors, inv1.message
    iid1 = inv1.data["create_invoice"]["id"]

    upd_i = gql(
        client,
        """mutation($id: Int!) {
          update_invoice(id: $id, input: { amount: 650.0, memo: "Oct Enterprise License", due_date: "2026-11-10" }) {
            id amount memo due_date status journal_entry_id
          }
        }""",
        {"id": iid1},
    )
    assert not upd_i.errors, upd_i.message
    inv_obj = upd_i.data["update_invoice"]
    assert inv_obj["amount"] == 650.0 and inv_obj["memo"] == "Oct Enterprise License" and inv_obj["due_date"] == "2026-11-10"
    with SessionLocal() as db:
        je_inv = db.scalar(select(JournalEntry).options(selectinload(JournalEntry.lines)).where(JournalEntry.id == inv_obj["journal_entry_id"]))
        assert je_inv is not None and sum(l.debit_cents for l in je_inv.lines) == 65000

    paid_i = gql(
        client,
        'mutation($id: Int!, $src: Int!) { pay_invoice(id: $id, paid_date: "2026-10-30", source_account_id: $src, reference: "WIRE-882") { status transaction_id } }',
        {"id": iid1, "src": bank_acct},
    )
    assert not paid_i.errors and paid_i.data["pay_invoice"]["status"] == "paid"
    pay_inv_txn = books.transaction(client, paid_i.data["pay_invoice"]["transaction_id"]).json()
    assert pay_inv_txn["date"] == "2026-10-30" and pay_inv_txn["reference"] == "WIRE-882"
    assert gql(client, "mutation($id: Int!) { delete_invoice(id: $id) }", {"id": iid1}).status == 400

    inv2 = gql(client, 'mutation { create_invoice(input: { customer_name: "KiraLifecycleCust", amount: 110.0 }) { id } }').data["create_invoice"]["id"]
    je_i2_id = gql(client, "query($id: Int!) { invoice(id: $id) { journal_entry_id } }", {"id": inv2}).data["invoice"]["journal_entry_id"]
    del_i2 = gql(client, "mutation($id: Int!) { delete_invoice(id: $id) }", {"id": inv2})
    assert not del_i2.errors and del_i2.data["delete_invoice"] is True
    with SessionLocal() as db:
        assert db.get(JournalEntry, je_i2_id) is None


def test_rules_crud_apply_and_vault_linking(client):
    import base64

    accts = cats.accounts(client).json()
    exp_a = next(a["id"] for a in accts if a["type"] == "expense" and a["active"] is not False and a["code"] != "6999")
    exp_b = next(a["id"] for a in accts if a["type"] == "expense" and a["active"] is not False and a["id"] != exp_a and a["code"] != "6999")

    # Lock the current month after creating an unconfirmed txn in it, and keep 2026-10 unlocked
    open_tx_res = books.create_transaction(
        client, json={"date": "2026-10-27", "raw_description": "XYZRULETEST CLOUD SERVICE", "amount": -77.0}
    )
    assert open_tx_res.status_code == 200, open_tx_res.text
    open_tx = open_tx_res.json()

    locked_tx_res = books.create_transaction(
        client, json={"date": "2026-11-05", "raw_description": "XYZRULETEST CLOUD SERVICE", "amount": -88.0}
    )
    assert locked_tx_res.status_code == 200, locked_tx_res.text
    locked_tx = locked_tx_res.json()
    with SessionLocal() as db:
        if not db.get(PeriodLock, "2026-11"):
            db.add(PeriodLock(month="2026-11"))
            db.commit()

    cr = gql(
        client,
        """mutation($pat: String!, $aid: Int!) {
          create_rule(input: { pattern: $pat, account_id: $aid, party_name: "XYZRuleVendor" }) { id pattern party account { id code } hits }
        }""",
        {"pat": "XYZRULETEST", "aid": exp_a},
    )
    assert not cr.errors, cr.message
    rid = cr.data["create_rule"]["id"]

    ur = gql(
        client,
        """mutation($id: Int!, $aid: Int!) {
          update_rule(id: $id, input: { account_id: $aid }) { id pattern account { id } }
        }""",
        {"id": rid, "aid": exp_b},
    )
    assert not ur.errors and ur.data["update_rule"]["account"]["id"] == exp_b

    ap = gql(client, "mutation($id: Int!) { apply_rule(id: $id) { applied skipped_locked } }", {"id": rid})
    assert not ap.errors, ap.message
    assert ap.data["apply_rule"]["applied"] == 1
    assert ap.data["apply_rule"]["skipped_locked"] == 1

    open_after = books.transaction(client, open_tx["id"]).json()
    assert open_after["category"]["id"] == exp_b
    locked_after = books.transaction(client, locked_tx["id"]).json()
    assert locked_after["category"] is None or locked_after["category"]["id"] != exp_b

    # Vault document update & linking to transaction + bill
    up = gql(
        client,
        'mutation($b: String!) { upload_to_vault(filename: "receipt-link-test.txt", file_base64: $b) { id filename status } }',
        {"b": base64.b64encode(b"receipt proof").decode()},
    )
    assert not up.errors, up.message
    did = up.data["upload_to_vault"]["id"]

    b_res = gql(
        client,
        'mutation { create_bill(input: { vendor_name: "XYZRuleVendor", number: "BILL-VLT-1", amount: 55.0, bill_date: "2026-10-27" }) { id number } }',
    )
    assert not b_res.errors, b_res.message
    b_open = b_res.data["create_bill"]

    renamed = gql(
        client,
        'mutation($id: Int!) { update_vault_document(id: $id, filename: "cloud-receipt.txt", note: "Oct cloud receipt") { id filename note } }',
        {"id": did},
    )
    assert not renamed.errors and renamed.data["update_vault_document"]["filename"] == "cloud-receipt.txt"

    linked = gql(
        client,
        """mutation($id: Int!, $tid: Int!, $bid: Int!) {
          link_vault_document(id: $id, transaction_id: $tid, bill_id: $bid) {
            id transaction_id transaction_description bill_id bill_number
          }
        }""",
        {"id": did, "tid": open_tx["id"], "bid": b_open["id"]},
    )
    assert not linked.errors, linked.message
    ld = linked.data["link_vault_document"]
    assert ld["transaction_id"] == open_tx["id"] and ld["bill_id"] == b_open["id"] and ld["bill_number"] == "BILL-VLT-1"

    unlinked = gql(
        client,
        """mutation($id: Int!) {
          link_vault_document(id: $id, unlink_transaction: true, unlink_bill: true) {
            id transaction_id bill_id
          }
        }""",
        {"id": did},
    )
    assert not unlinked.errors
    assert unlinked.data["link_vault_document"]["transaction_id"] is None
    assert unlinked.data["link_vault_document"]["bill_id"] is None

    # Clean up vault document (safe even if bill remained linked)
    assert gql(client, "mutation($id: Int!) { delete_vault_file(id: $id) }", {"id": did}).data["delete_vault_file"] == did


def test_invoice_workflow_lines_discounts_and_void_parity(client):
    """Invoice draft -> approved -> sent -> paid, voiding, comments, multi-line & discount JE balance."""
    accts = cats.accounts(client).json()
    revs = [a["id"] for a in accts if a["type"] == "revenue" and a["active"] is not False]
    rev1 = revs[0]
    rev2 = revs[1] if len(revs) > 1 else rev1

    # 1. Create a Draft multi-line invoice with discount -> NO journal entry yet & NOT in AR aging
    created = gql(
        client,
        """mutation($r1: Int!, $r2: Int!) {
          create_invoice(input: {
            customer_name: "Pipeline Robotics Co",
            status: "draft",
            reference: "PO-7741",
            issue_date: "2026-10-20",
            due_date: "2026-11-19",
            memo: "Q4 subscription + integration",
            discount: 250.0,
            discount_label: "Launch Credit",
            lines: [
              { item: "Enterprise Robotics SaaS", description: "10 seats", qty: 2, unit_price: 1000, account_id: $r1 },
              { item: "Calibration", description: "Onsite", qty: 1, unit_price: 500, account_id: $r2 }
            ]
          }) { id number }
        }""",
        {"r1": rev1, "r2": rev2},
    )
    assert not created.errors, created.message
    inv_id = created.data["create_invoice"]["id"]

    inv = gql(
        client,
        """query($id: Int!) {
          invoice(id: $id) {
            id number customer status reference subtotal discount discount_label amount journal_entry_id
            lines { item qty unit_price amount account_id }
            activity { kind text by }
          }
        }""",
        {"id": inv_id},
    ).data["invoice"]
    assert inv["status"] == "draft"
    assert inv["journal_entry_id"] is None
    assert inv["subtotal"] == 2500.0
    assert inv["discount"] == 250.0
    assert inv["amount"] == 2250.0
    assert inv["reference"] == "PO-7741"
    assert len(inv["lines"]) == 2

    # 2. Comments work on drafts too
    commented = gql(
        client,
        'mutation($id: Int!) { comment_on_invoice(id: $id, text: "Check PO number before sending") { activity { kind text } } }',
        {"id": inv_id},
    )
    assert not commented.errors, commented.message
    assert any(ev["kind"] == "comment" and "Check PO" in ev["text"] for ev in commented.data["comment_on_invoice"]["activity"])

    # 3. Approve -> posts balanced JE immediately and adds open AR (matching live Kira)
    approved = gql(
        client,
        "mutation($id: Int!) { approve_invoice(id: $id) { status journal_entry_id journal_lines { account_name debit credit } } }",
        {"id": inv_id},
    )
    assert not approved.errors, approved.message
    assert approved.data["approve_invoice"]["status"] == "approved"
    je_id = approved.data["approve_invoice"]["journal_entry_id"]
    assert je_id is not None
    assert len(approved.data["approve_invoice"]["journal_lines"]) >= 2

    with SessionLocal() as db:
        from backend.app.models import JournalLine

        jlines = db.scalars(select(JournalLine).where(JournalLine.entry_id == je_id)).all()
        assert sum(l.debit_cents for l in jlines) == 225000
        assert sum(l.credit_cents for l in jlines) == 225000

    # 4. Send -> transitions to sent while reusing existing posted JE (no duplicate JE)
    sent = gql(client, "mutation($id: Int!) { send_invoice(id: $id) { status journal_entry_id } }", {"id": inv_id})
    assert not sent.errors, sent.message
    assert sent.data["send_invoice"]["status"] in ("sent", "overdue")
    assert sent.data["send_invoice"]["journal_entry_id"] == je_id

    # 5. Return to draft -> removes JE, then update line-level % discount cleanly
    reopened = gql(client, "mutation($id: Int!) { return_invoice_to_draft(id: $id) { status journal_entry_id } }", {"id": inv_id})
    assert not reopened.errors, reopened.message
    assert reopened.data["return_invoice_to_draft"]["status"] == "draft"
    assert reopened.data["return_invoice_to_draft"]["journal_entry_id"] is None

    # Line-level discount test + duplicate flow before paying
    up_line = gql(
        client,
        """mutation($id: Int!, $input: InvoiceUpdateInput!) {
          update_invoice(id: $id, input: $input) { subtotal discount amount lines { discount_type discount_value discount amount } }
        }""",
        {
            "id": inv_id,
            "input": {
                "discount": 0,
                "discount_label": "",
                "lines": [
                    {
                        "item": "Onboarding Package",
                        "description": "Discounted tier",
                        "qty": 2,
                        "unit_price": 500,
                        "discount_type": "percentage",
                        "discount_value": 10,
                        "discount_label": "10% Off",
                    }
                ],
            },
        },
    )
    assert not up_line.errors, up_line.message
    assert up_line.data["update_invoice"]["subtotal"] == 1000.0
    assert up_line.data["update_invoice"]["discount"] == 100.0
    assert up_line.data["update_invoice"]["amount"] == 900.0

    # Re-approve & send and pay with wire details
    assert not gql(client, "mutation($id: Int!) { send_invoice(id: $id) { status } }", {"id": inv_id}).errors
    paid = gql(
        client,
        'mutation($id: Int!) { pay_invoice(id: $id, paid_date: "2026-10-25", reference: "WIRE-KANBAN") { status transaction_id } }',
        {"id": inv_id},
    )
    assert not paid.errors, paid.message
    assert paid.data["pay_invoice"]["status"] == "paid"

    # Duplicate clones into fresh Draft
    cloned = gql(client, "mutation($id: Int!) { duplicate_invoice(id: $id) { id number status amount } }", {"id": inv_id})
    assert not cloned.errors, cloned.message
    assert cloned.data["duplicate_invoice"]["status"] == "draft"
    assert cloned.data["duplicate_invoice"]["amount"] == 900.0
    clone_id = cloned.data["duplicate_invoice"]["id"]
    assert gql(client, "mutation($id: Int!) { delete_invoice(id: $id) }", {"id": clone_id}).data["delete_invoice"] is True

    # Separate approved -> void with date & reason removes GL impact, and delete works on voided
    d2 = gql(
        client,
        'mutation { create_invoice(input: { customer_name: "Void Co", amount: 500, status: "approved", issue_date: "2026-10-22" }) { id } }',
    ).data["create_invoice"]["id"]
    v2 = gql(
        client,
        'mutation($id: Int!) { void_invoice(id: $id, void_date: "2026-10-24", void_reason: "Entered in error") { status void_date void_reason journal_entry_id } }',
        {"id": d2},
    )
    assert not v2.errors
    assert v2.data["void_invoice"]["status"] == "voided"
    assert v2.data["void_invoice"]["void_date"] == "2026-10-24"
    assert v2.data["void_invoice"]["void_reason"] == "Entered in error"
    assert v2.data["void_invoice"]["journal_entry_id"] is None
    assert gql(client, "mutation($id: Int!) { delete_invoice(id: $id) }", {"id": d2}).data["delete_invoice"] is True
