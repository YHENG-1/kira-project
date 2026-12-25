"""Settings: the company's details, fiscal year, number format, and where bills and invoices post."""
from .gqlhelp import cats, gql

FIELDS = (
    "entity { name website logo slug } fiscal_year_start negative_numbers bill_approver { id name email } "
    "invoice_profile { company_name email logo address_line_1 address_line_2 city state zip_code } "
    "invoice_ledger { receivable_id income_id cash_id connected } bill_ledger { payable_id expense_id cash_id connected }"
)
SAVE = f"mutation($input: SettingsInput!) {{ update_settings(input: $input) {{ {FIELDS} }} }}"
PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


def read(client):
    return gql(client, f"{{ settings {{ {FIELDS} }} }}").data["settings"]


def save(client, **changes):
    return gql(client, SAVE, {"input": changes})


def by_code(client):
    return {a["code"]: a for a in cats.accounts(client).json()}


def test_defaults_are_what_the_books_did_before_settings(client):
    s, accounts = read(client), by_code(client)
    assert s["fiscal_year_start"] == 1 and s["negative_numbers"] == "default"
    assert s["bill_approver"] is None and s["invoice_profile"] is None
    assert s["entity"]["name"] and s["entity"]["slug"] and s["entity"]["website"] == ""
    # The rows the books can post with; Kira' bills go to Uncategorized Expense until a category is chosen.
    assert {k: s["invoice_ledger"][k] for k in ("receivable_id", "income_id", "cash_id")} == {
        "receivable_id": accounts["1100"]["id"], "income_id": accounts["4100"]["id"], "cash_id": accounts["1000"]["id"]}
    assert {k: s["bill_ledger"][k] for k in ("payable_id", "expense_id", "cash_id")} == {
        "payable_id": accounts["2100"]["id"], "expense_id": accounts["6999"]["id"], "cash_id": accounts["1000"]["id"]}


def test_the_entity_can_be_renamed_and_the_name_shows_everywhere(client):
    s = save(client, entity={"name": "  Kira Test Co  ", "website": "https://kira.example", "logo": PIXEL}).data["update_settings"]
    # The slug is the business's address (/@slug), so renaming it doesn't move it — as on Kira.
    assert s["entity"] == {"name": "Kira Test Co", "website": "https://kira.example", "logo": PIXEL, "slug": "acme-robotics"}
    assert gql(client, "{ meta { company { name } } }").data["meta"]["company"]["name"] == "Kira Test Co"
    # Only what is given changes.
    assert save(client, entity={"website": ""}).data["update_settings"]["entity"]["name"] == "Kira Test Co"


def test_bad_settings_are_refused_with_a_reason(client):
    assert "name" in save(client, entity={"name": "  "}).message
    assert "https://" in save(client, entity={"website": "kira.example"}).message
    assert "image" in save(client, entity={"logo": "data:text/html;base64,PGI+"}).message.lower()
    assert save(client, fiscal_year_start=13).status == 400
    assert save(client, negative_numbers="red").status == 400
    assert "team" in save(client, bill_approver_id=9999).message
    assert read(client)["fiscal_year_start"] == 1


def test_only_an_admin_can_change_settings(client, member):
    assert read(member)["fiscal_year_start"] == 1
    refused = save(member, fiscal_year_start=4)
    assert refused.status == 403 and read(client)["fiscal_year_start"] == 1


def test_number_format_and_bill_approver_are_remembered(client, member):
    them = member.get("/api/auth/status").json()["user"]
    s = save(client, negative_numbers="parentheses", bill_approver_id=them["id"]).data["update_settings"]
    assert s["negative_numbers"] == "parentheses" and s["bill_approver"] == {"id": them["id"], "name": them["name"], "email": them["email"]}
    assert save(client, bill_approver_id=None).data["update_settings"]["bill_approver"] is None


def test_the_fiscal_year_decides_what_counts_as_this_years_earnings(client):
    def equity(month_count=1):
        sheet = gql(client, '{ balance_sheet(as_of: "2026-11-05", months: 1) { blocks { key rows { name values } totals } } }').data["balance_sheet"]
        block = next(b for b in sheet["blocks"] if b["key"] == "equity")
        rows = {r["name"]: r["values"][-1] for r in block["rows"]}
        return rows["Retained Earnings (prior years)"], rows["Net Income (year to date)"], block["totals"][-1]

    prior, this_year, total = equity()
    assert not save(client, fiscal_year_start=7).errors
    prior_july, this_year_july, total_july = equity()
    # A year starting in July: January to June moves from this year's earnings to retained earnings.
    assert total_july == total
    assert round(prior_july + this_year_july, 2) == round(prior + this_year, 2)
    assert prior_july != prior and this_year_july != this_year


def test_the_invoice_profile_needs_a_name_and_an_email(client):
    assert "company name" in save(client, invoice_profile={"company_name": "", "email": "a@b.co"}).message
    assert "email" in save(client, invoice_profile={"company_name": "Kira Test Co", "email": "nope"}).message
    profile = {"company_name": "Kira Test Co", "email": "billing@kira.example", "address_line_1": "1 Test Street", "city": "Testville", "state": "CA", "zip_code": "94000"}
    saved = save(client, invoice_profile=profile).data["update_settings"]["invoice_profile"]
    assert saved == {**profile, "logo": "", "address_line_2": ""}


def test_invoices_and_bills_post_to_the_categories_chosen(client):
    accounts = by_code(client)
    other_income = next(a for a in accounts.values() if a["type"] == "revenue" and a["code"] != "4100")
    other_expense = next(a for a in accounts.values() if a["type"] == "expense" and a["code"] != "6500")
    treasury = next(a for a in accounts.values() if a["subtype"] == "bank" and a["code"] != "1000")

    # An expense category can't stand in for income.
    refused = save(client, invoice_ledger={"income_id": other_expense["id"]})
    assert refused.status == 400 and "revenue" in refused.message

    s = save(client, invoice_ledger={"income_id": other_income["id"], "cash_id": treasury["id"]}, bill_ledger={"expense_id": other_expense["id"]}).data["update_settings"]
    assert s["invoice_ledger"]["income_id"] == other_income["id"] and s["invoice_ledger"]["receivable_id"] == accounts["1100"]["id"]

    def newest_entry(memo_has):
        entries = gql(client, "{ journal(limit: 5) { id memo lines { account_id debit credit } } }").data["journal"]
        entry = next(e for e in entries if memo_has in e["memo"])
        return {l["account_id"]: (l["debit"], l["credit"]) for l in entry["lines"]}

    made = gql(client, 'mutation { create_invoice(input: {customer_name: "Kira Test Customer", amount: 120}) { id } }')
    assert not made.errors, made.message
    assert newest_entry("Kira Test Customer") == {accounts["1100"]["id"]: (120, 0), other_income["id"]: (0, 120)}

    # A bill with no category given lands in the default expense category chosen in Settings.
    made = gql(client, 'mutation { create_bill(input: {vendor_name: "Kira Test Vendor", number: "KT-1", amount: 80}) { id } }')
    assert not made.errors, made.message
    assert newest_entry("Kira Test Vendor") == {other_expense["id"]: (80, 0), accounts["2100"]["id"]: (0, 80)}


# ---------------------------------------------------------------- Kira' Settings rows (recorded 2026-11-15)
KIRA = (
    "invoice_ledger { clearing_id receivable_id income_id discounts_id fees_id cash_id connected } "
    "bill_ledger { payable_id expense_id fees_id clearing_id cash_id connected } invoice_number_start business_verified "
    "bill_payments_enabled online_payments_enabled"
)


def test_kira_rows_and_partial_connection(client):
    s = gql(client, f"{{ settings {{ {KIRA} }} }}").data["settings"]
    # The demo chart has no clearing or sales-discount categories, so Kira would show Partially Connected.
    assert s["invoice_ledger"]["clearing_id"] is None and s["invoice_ledger"]["connected"] is False
    assert s["invoice_number_start"] == "INV-1001"
    assert s["business_verified"] is False and s["bill_payments_enabled"] is False and s["online_payments_enabled"] is False
    accounts = by_code(client)
    done = gql(client, f"mutation($input: SettingsInput!) {{ update_settings(input: $input) {{ {KIRA} }} }}",
               {"input": {"invoice_ledger": {"clearing_id": accounts["1010"]["id"], "discounts_id": accounts["4000"]["id"]}}}).data["update_settings"]
    assert done["invoice_ledger"]["clearing_id"] == accounts["1010"]["id"]


def test_auto_number_invoices(client):
    bad = gql(client, "mutation { update_settings(input: {invoice_number_start: \"INV-\"}) { invoice_number_start } }")
    assert "at least 1 number" in bad.message
    short = gql(client, "mutation { update_settings(input: {invoice_number_start: \"A1\"}) { invoice_number_start } }")
    assert "3-24 characters" in short.message
    ok = gql(client, "mutation { update_settings(input: {invoice_number_start: \"KT-0500\"}) { invoice_number_start } }")
    assert ok.data["update_settings"]["invoice_number_start"] == "KT-0500"
    from backend.app import settings as s
    from backend.app.db import SessionLocal

    with SessionLocal() as db:
        assert s.next_invoice_number(db, ["INV-1003", "KT-0500", "KT-0507", "other"]) == "KT-0508"
        assert s.next_invoice_number(db, ["INV-1003"]) == "KT-0500"
