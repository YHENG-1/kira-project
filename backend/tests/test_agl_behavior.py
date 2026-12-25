"""Kira's categorizer on a business started fresh on Kira' default chart, fed the same bank lines that were sent to
Kira' Developer Sandbox through the Connect API on 2026-11-27 (no category hint, AI preferred). Expected categories
and parties are what Kira booked."""
from datetime import date

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from backend.app.ai import categorizer
from backend.app.coa_import import apply_fresh
from backend.app.db import Base, LegalEntitySession
from backend.app.models import Account, Bill, Party

KIRA = [
    ("MARRIOTT SF MARQUIS SAN FRANCISCO CA", -612.40, "Lodging", "Marriott"),
    ("UBER *TRIP HELP.UBER.COM CA", -23.18, "Ground Transportation", "Uber"),
    ("DELTA AIR LINES ATLANTA GA", -458.20, "Airfare", "Delta Air Lines"),
    ("AMAZON WEB SERVICES AWS.AMAZON.CO WA", -1240.55, "Business Applications & Software", "Amazon Web Services"),
    ("GOOGLE *WORKSPACE G.CO/HELPPAY", -72.00, "Business Applications & Software", "Google Workspace"),
    ("STARBUCKS STORE 12345 SEATTLE WA", -8.45, "Meals", "Starbucks"),
    ("DOORDASH*CHIPOTLE SAN FRANCISCO CA", -42.10, "Meals", "Chipotle"),
    ("LINKEDIN ADS 8889311 CA", -500.00, "Advertising", "LinkedIn"),
    ("STAPLES 00123 BOSTON MA", -86.30, "Office Supplies", "Staples"),
    ("COMCAST BUSINESS 800-391-3000", -189.99, "Utilities", "Comcast"),
    ("ADP PAYROLL FEES ADP - FEES", -145.00, "Payroll Processing Fees", "ADP"),
    ("GUSTO NET PAY 1234567", -12480.00, "Salaries", "Gusto"),
    ("IRS USATAXPYMT 270612345678", -3200.00, "Taxes", "Internal Revenue Service"),
    ("STATE FARM INSURANCE PREMIUM", -310.00, "Insurance", "State Farm"),
    ("WEWORK MEMBERSHIP FEE", -1450.00, "Rent", "WeWork"),
    ("GRAB* A-5XYZ123 KUALA LUMPUR", -18.50, "Ground Transportation", "Grab"),
    ("SHOPEE MALAYSIA PETALING JAYA", -64.90, "Office Supplies", "Shopee"),
    ("TNB ELECTRICITY BILL PAYMENT", -420.00, "Utilities", "TNB"),
    ("TOUCH N GO EWALLET RELOAD", -100.00, "Office Supplies", "Touch 'n Go"),
    ("MAXIS BROADBAND FIBRE", -139.00, "Utilities", "Maxis"),
    ("PETRONAS SHAH ALAM", -95.00, "Ground Transportation", "Petronas"),
    ("STRIPE TRANSFER ST-Q7W8E9", 3911.25, "Sales Revenue", "Stripe"),
    # Kira saw "INCOMING WIRE GLOBEX CORPORATION INV 2077"; Globex is a customer in the test demo books, so a name
    # they don't hold keeps this the unknown-company case.
    ("INCOMING WIRE NORTHWIND TRADERS INV 2077", 8200.00, "Sales Revenue", "Northwind Traders"),
    ("INTEREST PAYMENT", 9.87, "Interest & Dividends", None),
    ("AMAZON.COM REFUND", 31.45, "Refunds and Discounts", "Amazon"),
    ("TRANSFER TO SAVINGS ACCT 4567", -5000.00, "Uncategorized Assets", None),
    ("ONLINE TRANSFER FROM CHK 9876", 1500.00, "Uncategorized Assets", None),
    ("AMEX EPAYMENT ACH PMT", -2340.00, "Uncategorized Liabilities", "American Express"),
    ("MONTHLY SERVICE FEE", -15.00, "Bank Fees", None),
    ("ATM WITHDRAWAL 1234 MAIN ST", -200.00, "Office Supplies", None),
    ("VENMO PAYMENT JOHN SMITH", -150.00, "Consultants and Contractors", "John Smith"),
    ("ACH DEBIT GREENSCAPE LANDSCAPING", -2800.00, "Repairs and Maintenance", "GreenScape Landscaping"),
    # Round 3 (another 56 lines the same day). Not copied from Kira: TM UNIFI (Kira read it as Ubiquiti Networks ->
    # software; it is Malaysia's broadband), GUIDELINE 401K (Kira: Short-term Debt), KAISER (the sandbox chart has no
    # Health Insurance, so Kira used Employee Benefits; Kira' default chart has it).
    ("HUBSPOT INC 888-482-7768 MA", -800.00, "Business Applications & Software", "HubSpot"),
    ("MAILCHIMP *MONTHLY ATLANTA GA", -299.00, "Business Applications & Software", "Mailchimp"),
    ("FACEBK *ADS 650-543-4800 CA", -640.00, "Advertising", "Meta Ads"),
    ("EVENTBRITE/SAASTR ANNUAL SAN FRANCISCO", -1199.00, "Conference and Trade Shows", "Eventbrite"),
    ("HILTON GARDEN INN AUSTIN TX", -244.18, "Lodging", "Hilton"),
    ("SP+ PARKING 1234 SAN FRANCISCO CA", -28.00, "Ground Transportation", "SP+ Parking"),
    ("UBER *EATS PENDING SAN FRANCISCO CA", -36.80, "Meals", "Uber Eats"),
    ("OLIVE GARDEN 0123 DALLAS TX", -96.40, "Meals", "Olive Garden"),
    ("KIRA TEST MARIGOLD BISTRO", -54.10, "Meals", "Kira Test Marigold Bistro"),
    ("COSTCO WHSE #0123 SAN JOSE CA", -312.66, "Office Supplies", "Costco"),
    ("THE HOME DEPOT #6543 OAKLAND CA", -158.22, "Office Supplies", "Home Depot"),
    ("BEST BUY 00012345 SEATTLE WA", -1299.99, "Computers Expense", "Best Buy"),
    ("FEDEX 123456789 MEMPHIS TN", -64.18, "Office Supplies", "Fedex"),
    ("PILOT.COM BOOKKEEPING", -599.00, "Tax & Accounting", "Pilot"),
    ("GUSTO TAX 9876543", -4120.55, "Employer Payroll Taxes", "Gusto Taxes"),
    ("KWSP CARUMAN MAJIKAN", -2600.00, "Retirement Contributions", "KWSP"),
    ("LHDN CUKAI PENDAPATAN", -3500.00, "Taxes", "LHDN"),
    ("CELCOMDIGI POSTPAID", -88.00, "Utilities", "CelcomDigi"),
    ("STRIPE BILLING FEE", -42.17, "Bank Fees", "Stripe"),
    ("BREX PAYMENT 0001", -8450.00, "Uncategorized Liabilities", "Brex"),
    ("CHECK 1047", -1250.00, "Other General Operations", None),
    ("SQUARE INC DEPOSIT 231127", 1834.22, "Transaction Revenue", "Square"),
    ("PAYPAL TRANSFER 1234567", 640.00, "Uncategorized Assets", None),
    ("UBER REFUND", 18.20, "Refunds and Discounts", "Uber"),
    ("LOAN PROCEEDS SBA 7A", 50000.00, "Long-term Debt", None),
    ("INCOMING WIRE SEQUOIA CAPITAL SAFE", 500000.00, "Convertible Notes - Principal", "Sequoia"),
    ("CASH DEPOSIT BRANCH 112", 900.00, "Shareholder Loans", None),
    ("MOBILE CHECK DEPOSIT", 2200.00, "Accounts Receivable", None),
]


@pytest.fixture()
def fresh_books(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'fresh.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine, class_=LegalEntitySession)()
    apply_fresh(db)
    bank = Account(code="10100", name="Kira Test Bank", type="asset", subtype="bank")
    db.add(bank)
    db.flush()
    # GreenScape's bills were booked to Repairs and Maintenance in the sandbox; Kira followed them.
    vendor = Party(name="GreenScape Landscaping", kind="vendor")
    db.add(vendor)
    db.flush()
    repairs = db.scalar(select(Account).where(Account.name == "Repairs and Maintenance"))
    for i in (1, 2):
        db.add(Bill(number=f"GS-{i}", party_id=vendor.id, bill_date=date(2026, i, 1), due_date=date(2026, i, 15),
                    amount_cents=280000, expense_account_id=repairs.id, status="paid"))
    db.flush()
    yield db, bank
    db.rollback()
    db.close()
    engine.dispose()


@pytest.mark.parametrize("raw,amount,category,party", KIRA, ids=[d[0][:24] for d in KIRA])
def test_feed_line_is_booked_like_kira(fresh_books, raw, amount, category, party):
    db, bank = fresh_books
    s = categorizer.categorize(db, raw, round(amount * 100), bank.id, use_llm=False, when=date(2026, 11, 27), feed=True)
    assert s.account_id is not None, s.reason
    assert db.get(Account, s.account_id).name == category, s.reason
    assert (s.party.name if s.party else None) == party


def test_a_line_entered_by_hand_stays_uncategorized_with_no_party(fresh_books):
    db, bank = fresh_books
    s = categorizer.categorize(db, "KIRA TEST QUILLMERE CERAMICS STUDIO", -23000, bank.id, use_llm=False)
    assert s.account_id is None and s.party is None
    fed = categorizer.categorize(db, "KIRA TEST QUILLMERE CERAMICS STUDIO", -23000, bank.id, use_llm=False, feed=True)
    assert db.get(Account, fed.account_id).name == "Office Supplies" and fed.confidence < categorizer.AUTO_THRESHOLD


def test_llm_is_asked_only_about_feed_lines_nothing_else_placed(fresh_books, monkeypatch):
    """Kira' order: company / firm / global models, then the LLM fallthrough, then the fallback mapping."""
    db, bank = fresh_books
    asked: list[str] = []
    meals = db.scalar(select(Account).where(Account.name == "Meals"))
    answer = {"conf": 0.9}

    def fake_llm(db_, raw, amount, party, hints, party_row=None):
        asked.append(raw)
        return answer["conf"], meals.id, "llm", "LLM: test"

    monkeypatch.setattr(categorizer.llm, "provider", lambda: "gemini")
    monkeypatch.setattr(categorizer, "_llm_layer", fake_llm)

    known = categorizer.categorize(db, "STARBUCKS STORE 12345 SEATTLE WA", -845, bank.id, feed=True)
    assert known.source == "network" and asked == []  # a known merchant never reaches the LLM

    by_hand = categorizer.categorize(db, "KIRA TEST ZENITH LOOM WORKS", -4000, bank.id)
    assert by_hand.account_id is None and asked == []  # nor does a line entered by hand

    fed = categorizer.categorize(db, "KIRA TEST ZENITH LOOM WORKS", -4000, bank.id, feed=True)
    assert asked == ["KIRA TEST ZENITH LOOM WORKS"] and fed.source == "llm" and fed.account_id == meals.id

    answer["conf"] = 0.6  # not sure enough: the fallback mapping is used and the line waits for review
    unsure = categorizer.categorize(db, "KIRA TEST ZENITH LOOM WORKS", -4000, bank.id, feed=True)
    assert unsure.source == "fallback" and db.get(Account, unsure.account_id).name == "Office Supplies"
    assert unsure.confidence < categorizer.AUTO_THRESHOLD
