"""Expenses and Revenue Analysis: Kira' fixed templates, filled from the books (no AI), with the
marks Kira puts on its amounts and names.

Each case below repeats, on Kira's books, test transactions entered in Kira on 2026-11-12; the
expected sentences are the ones Kira wrote for them."""
import re
from datetime import date

import pytest
from sqlalchemy import select

from backend.app import insights
from backend.app.db import SessionLocal
from backend.app.ledger import post_entry
from backend.app.models import Account, Party

from .gqlhelp import gql


def plain(sentence: str) -> str:
    """The sentence as it reads on screen: marks taken off, names kept."""
    s = re.sub(r"<span[^>]*>([^<]*)</span>", r"\1", sentence)
    return re.sub(r"<(\w+)\|[^|>]+\|([^>]+)>", r"\2", s)


@pytest.fixture()
def books():
    db = SessionLocal()
    opex = db.scalars(select(Account).where(Account.type == "expense", Account.subtype == "opex", Account.parent_id.is_(None))).all()[:2]
    sales = db.scalars(select(Account).where(Account.type == "revenue", Account.subtype == "operating", Account.parent_id.is_(None))).all()[:2]
    bank = db.scalars(select(Account).where(Account.subtype == "bank")).first()
    acme = Party(name="Kira Test Acme Cloud", kind="vendor", color="#7597e8")
    db.add(acme)
    db.flush()
    yield db, opex, sales, bank, acme
    db.rollback()
    db.close()


def spend(db, day, account, bank, cents, party=None):
    """Money out to an expense category; negative cents are money back."""
    if cents >= 0:
        post_entry(db, day, "Kira test", "manual", [(account.id, cents, 0, party.id if party else None), (bank.id, 0, cents, None)])
    else:
        post_entry(db, day, "Kira test", "manual", [(bank.id, -cents, 0, None), (account.id, 0, -cents, party.id if party else None)])


def earn(db, day, account, bank, cents):
    post_entry(db, day, "Kira test", "manual", [(bank.id, cents, 0, None), (account.id, 0, cents, None)])


def say(db, kind, interval, day, today=date(2031, 12, 20)):
    return insights.analysis(db, kind, interval, day, today=today)


def test_nothing_in_either_period(books):
    db, *_ = books
    r = say(db, "expenses", "month", date(2031, 10, 1), today=date(2031, 11, 5))
    assert r["sentence"] == "You had no spend in October or the prior month."
    assert not r["in_flight"]
    assert say(db, "revenue", "quarter", date(2031, 8, 1))["sentence"] == "You had no revenue in Q3 or the prior quarter."
    assert say(db, "revenue", "year", date(2031, 8, 1))["sentence"] == "You had no revenue in 2031 or the prior year."


def test_one_change_that_is_the_whole_of_it_is_due_to(books):
    db, (a, _b), _sales, bank, acme = books
    spend(db, date(2031, 8, 15), a, bank, 10000, acme)
    r = say(db, "expenses", "month", date(2031, 8, 1))
    # Kira: "...compared to the prior month due to a $100.00 increase with Acme Cloud."
    assert plain(r["sentence"]) == "You spent $100.00 more on Operating Expenses in August compared to the prior month due to a $100.00 increase with Kira Test Acme Cloud."
    assert f"<Vendor|{acme.id}|Kira Test Acme Cloud>" in r["sentence"]
    assert r["hovers"][1]["kind"] == "party" and r["hovers"][1]["role"] == "Vendor"


@pytest.fixture()
def timeline(books):
    """Kira' test data: August, September and November 2026 (here 2031), A with a vendor in it."""
    db, (a, b), sales, bank, acme = books
    spend(db, date(2031, 8, 15), a, bank, 10000, acme)
    spend(db, date(2031, 8, 16), b, bank, 100000)
    spend(db, date(2031, 9, 15), a, bank, 30000, acme)
    spend(db, date(2031, 9, 16), a, bank, 5000)
    spend(db, date(2031, 9, 17), b, bank, 130000)
    spend(db, date(2031, 11, 10), a, bank, 50000, acme)
    spend(db, date(2031, 11, 10), a, bank, 2000)
    spend(db, date(2031, 11, 10), a, bank, 700)
    spend(db, date(2031, 11, 9), b, bank, -3500)
    return db, a, b, acme


def test_categories_largest_first_two_at_most(timeline):
    db, a, b, _acme = timeline
    assert plain(say(db, "expenses", "month", date(2031, 8, 1))["sentence"]) == (
        "You spent $1,100.00 more on Operating Expenses in August compared to the prior month. "
        f"Notable changes include a $1,000.00 increase in {b.name} and a $100.00 increase in {a.name}."
    )
    r = say(db, "expenses", "month", date(2031, 9, 1))
    # By amount, not by percentage: B +$300 (30%) before A +$250 (250%); the vendor (+$200) explains less.
    assert plain(r["sentence"]) == (
        "You spent 50% ($550.00) more on Operating Expenses in September compared to the prior month. "
        f"Notable changes include a $300.00 increase in {b.name} and a $250.00 increase in {a.name}."
    )
    assert [h["id"] for h in r["hovers"]] == ["opex", str(b.id), str(a.id)]


def test_nothing_spent_is_received_less(timeline):
    db, a, b, _acme = timeline
    r = say(db, "expenses", "month", date(2031, 10, 1))
    assert plain(r["sentence"]) == (
        "You received 100% ($1,650.00) less on Operating Expenses in October compared to the prior month. "
        f"Notable changes include a $1,300.00 decrease in {b.name} and a $350.00 decrease in {a.name}."
    )
    assert '<span class="percentage inbound"' in r["sentence"] and '<span class="dollar-value inbound"' in r["sentence"]


def test_less_while_still_spending_is_spent_less(timeline):
    db, _a, b, _acme = timeline
    r = say(db, "expenses", "quarter", date(2031, 11, 1))
    # A grew by $77 only: under $100, so not named.
    assert plain(r["sentence"]) == (
        "You spent 82% ($2,258.00) less on Operating Expenses in Q4 compared to the prior quarter. "
        f"Notable changes include a $2,335.00 decrease in {b.name}."
    )
    assert '<span class="percentage inbound"' in r["sentence"]


def test_a_vendor_that_explains_it_as_well_as_a_category(timeline):
    db, a, _b, acme = timeline
    r = say(db, "expenses", "month", date(2031, 11, 1), today=date(2031, 11, 20))
    assert r["in_flight"]
    # Kira, November: the vendor (+$500) over its category (+$527), both covering the +$492.
    assert plain(r["sentence"]) == (
        "You spent $492.00 more on Operating Expenses in November compared to the prior month. "
        "Notable changes include a $500.00 increase with Kira Test Acme Cloud."
    )
    # Kira, December: the same pair falling, and the category named.
    r = say(db, "expenses", "month", date(2031, 12, 1))
    assert plain(r["sentence"]) == (
        "You received 100% ($492.00) less on Operating Expenses in December compared to the prior month. "
        f"Notable changes include a $527.00 decrease in {a.name}."
    )


def test_ties_vendor_on_a_rise_in_a_month_or_quarter_else_category(books):
    # Kira: $200 to Acme Cloud in Kira Test Software in Mar 2025 (and Jun 2026), nothing else.
    db, (a, _b), _sales, bank, acme = books
    spend(db, date(2030, 3, 10), a, bank, 20000, acme)
    vendor = "due to a $200.00 increase with Kira Test Acme Cloud."
    assert plain(say(db, "expenses", "month", date(2030, 3, 1))["sentence"]) == (
        f"You spent $200.00 more on Operating Expenses in March compared to the prior month {vendor}"
    )
    assert plain(say(db, "expenses", "quarter", date(2030, 3, 1))["sentence"]).endswith(vendor)
    assert plain(say(db, "expenses", "month", date(2030, 4, 1))["sentence"]) == (
        "You received 100% ($200.00) less on Operating Expenses in April compared to the prior month "
        f"due to a $200.00 decrease in {a.name}."
    )
    assert plain(say(db, "expenses", "quarter", date(2030, 4, 1))["sentence"]).endswith(f"due to a $200.00 decrease in {a.name}.")
    assert plain(say(db, "expenses", "year", date(2030, 3, 1))["sentence"]) == (
        f"You spent $200.00 more on Operating Expenses in 2030 compared to the prior year due to a $200.00 increase in {a.name}."
    )


@pytest.fixture()
def more_books(books):
    """Two more top-level categories, one with a category nested under it (Kira: General
    Operations > Kira Test Fees, and Kira Test Travel)."""
    db, (a, b), sales, bank, acme = books
    ops = Account(code="69990", name="Kira Test General Operations", type="expense", subtype="opex")
    travel = Account(code="69980", name="Kira Test Travel", type="expense", subtype="opex")
    db.add_all([ops, travel])
    db.flush()
    fees = Account(code="69991", name="Kira Test Fees", type="expense", subtype="opex", parent_id=ops.id)
    vendor_b = Party(name="Kira Test Vendor B", kind="vendor", color="#e8758f")
    db.add_all([fees, vendor_b])
    db.flush()
    return db, a, b, ops, fees, travel, sales, bank, acme, vendor_b


def test_every_change_of_100_or_more_is_listed(more_books):
    db, a, b, _ops, fees, travel, _sales, bank, _acme, _vb = more_books
    # Kira, Dec 2025: four changes, "a, b, c and d".
    spend(db, date(2030, 12, 10), a, bank, 40000)
    spend(db, date(2030, 12, 11), b, bank, 30000)
    spend(db, date(2030, 12, 12), fees, bank, 20000)
    spend(db, date(2030, 12, 13), travel, bank, 10000)
    assert plain(say(db, "expenses", "month", date(2030, 12, 1))["sentence"]) == (
        "You spent $1,000.00 more on Operating Expenses in December compared to the prior month. "
        f"Notable changes include a $400.00 increase in {a.name}, a $300.00 increase in {b.name}, "
        f"a $200.00 increase in {fees.name} and a $100.00 increase in {travel.name}."
    )


def test_changes_under_100_are_not_named(more_books):
    db, a, b, _ops, fees, _travel, _sales, bank, _acme, _vb = more_books
    # Kira, Aug 2024: $99 and $80 left out; Sep 2025: $50, $60, $75 left out.
    spend(db, date(2030, 8, 10), a, bank, 100000)
    spend(db, date(2030, 8, 11), b, bank, 9900)
    spend(db, date(2030, 8, 12), fees, bank, 8000)
    assert plain(say(db, "expenses", "month", date(2030, 8, 1))["sentence"]) == (
        f"You spent $1,179.00 more on Operating Expenses in August compared to the prior month. Notable changes include a $1,000.00 increase in {a.name}."
    )


def test_with_nothing_to_name_the_short_sentences(more_books):
    db, a, *_rest = more_books
    bank = more_books[7]
    # Kira, Jun/Jul 2024: one $50 payment.
    spend(db, date(2030, 6, 10), a, bank, 5000)
    assert plain(say(db, "expenses", "month", date(2030, 6, 1))["sentence"]) == "You spent $50.00 on Operating Expenses in June after no spend the prior month."
    r = say(db, "expenses", "month", date(2030, 7, 1))
    assert plain(r["sentence"]) == "You had no spend in July compared to $50.00 the prior month."
    assert '<span class="dollar-value outbound"' in r["sentence"]


def test_a_nested_category_on_a_rise_its_parent_on_a_fall(more_books):
    db, a, b, ops, fees, _travel, _sales, bank, _acme, _vb = more_books
    # Kira, Jan/Feb 2026: "Kira Test Fees" named on the rise, "General Operations" on the fall.
    spend(db, date(2030, 1, 10), a, bank, 50000)
    spend(db, date(2030, 1, 11), b, bank, 30000)
    spend(db, date(2030, 1, 12), fees, bank, 20000)
    assert plain(say(db, "expenses", "month", date(2030, 1, 1))["sentence"]).endswith(
        f"a $500.00 increase in {a.name}, a $300.00 increase in {b.name} and a $200.00 increase in {fees.name}."
    )
    r = say(db, "expenses", "month", date(2030, 2, 1))
    assert plain(r["sentence"]).endswith(f"a $500.00 decrease in {a.name}, a $300.00 decrease in {b.name} and a $200.00 decrease in {ops.name}.")
    parent = next(h for h in r["hovers"] if h["id"] == str(ops.id))
    assert parent["history"][-2]["amount"] == 200.0  # the parent's card adds up what sits under it


def test_an_unchanged_total_lists_both_ways(more_books):
    db, a, b, *_rest = more_books
    bank = more_books[7]
    # Kira, Mar/Apr 2026: $100 in one category, then $100 in another.
    spend(db, date(2030, 3, 10), a, bank, 10000)
    spend(db, date(2030, 4, 10), b, bank, 10000)
    r = say(db, "expenses", "month", date(2030, 4, 1))
    assert plain(r["sentence"]) == (
        "You spent $0.00 less on Operating Expenses in April compared to the prior month. "
        f"Notable changes include a $100.00 decrease in {a.name} and a $100.00 increase in {b.name}."
    )
    assert '<span class="dollar-value inbound" data-business-flow="Inbound" data-amount="0"' in r["sentence"]


def test_two_vendors(more_books):
    db, a, b, _ops, _fees, _travel, _sales, bank, acme, vendor_b = more_books
    # Kira, May 2025.
    spend(db, date(2030, 5, 10), a, bank, 10000, acme)
    spend(db, date(2030, 5, 11), b, bank, 20000, vendor_b)
    assert plain(say(db, "expenses", "month", date(2030, 5, 1))["sentence"]).endswith(
        "Notable changes include a $200.00 increase with Kira Test Vendor B and a $100.00 increase with Kira Test Acme Cloud."
    )
    # And the month after, the same pair falling: the categories.
    assert plain(say(db, "expenses", "month", date(2030, 6, 1))["sentence"]).endswith(
        f"Notable changes include a $200.00 decrease in {b.name} and a $100.00 decrease in {a.name}."
    )


def test_revenue_names_changes_of_100_or_more(books):
    db, _opex, (sales, subs), bank, _acme = books
    # Kira, Feb/Mar/Apr 2025.
    earn(db, date(2030, 2, 10), sales, bank, 30000)
    earn(db, date(2030, 2, 11), subs, bank, 20000)
    earn(db, date(2030, 3, 12), sales, bank, 10000)
    assert plain(say(db, "revenue", "month", date(2030, 2, 1))["sentence"]) == (
        "You earned $500.00 more from Revenue in February compared to the prior month. "
        f"Notable changes include a $300.00 increase in {sales.name} and a $200.00 increase in {subs.name}."
    )
    # Equal amounts the same way: Kira' order varied over six loads (Sales first five times).
    r = say(db, "revenue", "month", date(2030, 3, 1))
    first, second = sorted([sales.name, subs.name])
    assert plain(r["sentence"]) == (
        "You earned 80% ($400.00) less from Revenue in March compared to the prior month. "
        f"Notable changes include a $200.00 decrease in {first} and a $200.00 decrease in {second}."
    )
    assert '<span class="dollar-value outbound"' in r["sentence"]
    assert plain(say(db, "revenue", "month", date(2030, 4, 1))["sentence"]) == (
        f"You earned 100% ($100.00) less from Revenue in April compared to the prior month due to a $100.00 decrease in {sales.name}."
    )


def test_four_at_most_and_either_way(more_books):
    db, a, b, ops, fees, travel, _sales, bank, _acme, _vb = more_books
    pro = Account(code="69970", name="Kira Test Pro Fees", type="expense", subtype="opex")
    mkt = Account(code="69960", name="Kira Test Marketing", type="expense", subtype="opex")
    pay = Account(code="69950", name="Kira Test Payroll", type="expense", subtype="opex")
    db.add_all([pro, mkt, pay])
    db.flush()
    # Kira, Oct 2024: seven changes, four named.
    for acct, cents in [(a, 70000), (b, 60000), (fees, 50000), (travel, 40000), (pro, 30000), (mkt, 20000), (pay, 10000)]:
        spend(db, date(2029, 10, 10), acct, bank, cents)
    text = plain(say(db, "expenses", "month", date(2029, 10, 1))["sentence"])
    assert text.count(" increase in ") == 4 and text.endswith(f"and a $400.00 increase in {travel.name}.")
    assert pro.name not in text
    # As Kira did for 2025 vs 2024: the total rose, and falls of $100 or more are named too.
    spend(db, date(2029, 11, 10), a, bank, 600000)
    r = say(db, "expenses", "month", date(2029, 11, 1))
    assert plain(r["sentence"]) == (
        "You spent 114% ($3,200.00) more on Operating Expenses in November compared to the prior month. "
        f"Notable changes include a $5,300.00 increase in {a.name}, a $600.00 decrease in {b.name}, "
        f"a $500.00 decrease in {fees.name} and a $400.00 decrease in {travel.name}."
    )
    assert '<span class="dollar-value inbound" data-business-flow="Inbound" data-amount="600000000"' in r["sentence"]


def test_equal_amounts_the_way_of_the_total_first(more_books):
    db, a, b, _ops, _fees, travel, _sales, bank, _acme, _vb = more_books
    # Kira, Q4 2024 (six loads alike): +$300 in one category before -$300 in another while the
    # total rose.
    spend(db, date(2029, 9, 10), a, bank, 30000)
    spend(db, date(2029, 10, 10), b, bank, 30000)
    spend(db, date(2029, 10, 11), travel, bank, 50000)
    assert plain(say(db, "expenses", "month", date(2029, 10, 1))["sentence"]).endswith(
        f"Notable changes include a $500.00 increase in {travel.name}, a $300.00 increase in {b.name} and a $300.00 decrease in {a.name}."
    )


def test_the_same_as_the_prior_month(more_books):
    db, a, *_rest = more_books
    bank, sales = more_books[7], more_books[6][0]
    # Kira, Mar/Apr 2024 and Jun/Jul 2024.
    spend(db, date(2030, 3, 10), a, bank, 50000)
    spend(db, date(2030, 4, 10), a, bank, 50000)
    r = say(db, "expenses", "month", date(2030, 4, 1))
    assert plain(r["sentence"]) == "You spent $500.00 on Operating Expenses in April, the same as the prior month."
    assert '<span class="dollar-value outbound"' in r["sentence"]
    earn(db, date(2030, 6, 10), sales, bank, 30000)
    earn(db, date(2030, 7, 10), sales, bank, 30000)
    r = say(db, "revenue", "month", date(2030, 7, 1))
    assert plain(r["sentence"]) == "You earned $300.00 from Revenue in July, the same as the prior month."
    assert '<span class="dollar-value inbound"' in r["sentence"]


def test_unchanged_revenue_with_changes(books):
    db, _opex, (sales, subs), bank, _acme = books
    customer = Party(name="Kira Test Customer A", kind="customer", color="#5cbca1")
    db.add(customer)
    db.flush()
    # Kira, May/Jun 2024: $300 of Sales from a customer, then $300 of Subscriptions.
    post_entry(db, date(2030, 5, 10), "Kira test", "manual", [(bank.id, 30000, 0, None), (sales.id, 0, 30000, customer.id)])
    earn(db, date(2030, 6, 10), subs, bank, 30000)
    assert plain(say(db, "revenue", "month", date(2030, 5, 1))["sentence"]) == (
        "You earned $300.00 more from Revenue in May compared to the prior month due to a $300.00 increase with Kira Test Customer A."
    )
    assert f"<Customer|{customer.id}|Kira Test Customer A>" in say(db, "revenue", "month", date(2030, 5, 1))["sentence"]
    r = say(db, "revenue", "month", date(2030, 6, 1))
    # "$0.00 less" is marked as money in; on equal amounts money in (Subscriptions up) first.
    assert plain(r["sentence"]) == (
        "You earned $0.00 less from Revenue in June compared to the prior month. "
        f"Notable changes include a $300.00 increase in {subs.name} and a $300.00 decrease in {sales.name}."
    )
    assert '<span class="dollar-value inbound" data-business-flow="Inbound" data-amount="0"' in r["sentence"]


def test_a_refund_month(books):
    db, (a, b), _sales, bank, _acme = books
    # Kira, Feb/Mar 2024: a $200 refund, then $500 spent.
    spend(db, date(2030, 2, 10), b, bank, -20000)
    spend(db, date(2030, 3, 10), a, bank, 50000)
    assert plain(say(db, "expenses", "month", date(2030, 2, 1))["sentence"]) == (
        f"You received $200.00 less on Operating Expenses in February compared to the prior month due to a $200.00 decrease in {b.name}."
    )
    assert plain(say(db, "expenses", "month", date(2030, 3, 1))["sentence"]) == (
        "You spent 350% ($700.00) more on Operating Expenses in March compared to the prior month. "
        f"Notable changes include a $500.00 increase in {a.name} and a $200.00 increase in {b.name}."
    )


def test_revenue_has_its_own_sentences(books):
    db, _opex, (sales, subs), bank, _acme = books
    earn(db, date(2031, 10, 15), sales, bank, 900)
    earn(db, date(2031, 10, 16), subs, bank, 400)
    earn(db, date(2031, 11, 5), sales, bank, 600)
    r = say(db, "revenue", "month", date(2031, 10, 1))
    assert plain(r["sentence"]) == "You earned $13.00 from Revenue in October after no revenue the prior month."
    assert '<span class="dollar-value inbound"' in r["sentence"] and "<Category|revenue|Revenue>" in r["sentence"]
    r = say(db, "revenue", "month", date(2031, 11, 1))
    assert plain(r["sentence"]) == "You earned 54% ($7.00) less from Revenue in November compared to the prior month."
    assert '<span class="percentage outbound"' in r["sentence"]
    assert plain(say(db, "revenue", "month", date(2031, 12, 1))["sentence"]) == "You had no revenue in December compared to $6.00 the prior month."
    assert plain(say(db, "revenue", "quarter", date(2031, 11, 1))["sentence"]) == "You earned $19.00 from Revenue in Q4 after no revenue the prior quarter."
    # Kira, after $5 in September: rising from a month that had revenue, still no changes listed.
    earn(db, date(2031, 9, 10), sales, bank, 500)
    r = say(db, "revenue", "month", date(2031, 10, 1))
    assert plain(r["sentence"]) == "You earned 160% ($8.00) more from Revenue in October compared to the prior month."
    assert '<span class="percentage inbound"' in r["sentence"] and '<span class="dollar-value inbound"' in r["sentence"]


def test_over_graphql(client):
    q = "query($k: String!, $i: String!, $e: Date!) { dashboard_analysis(kind: $k, interval: $i, end: $e) { sentence in_flight hovers { kind id name history { key amount } } } }"
    res = gql(client, q, {"k": "expenses", "i": "month", "e": "2026-11-05"})
    assert not res.errors, res.message
    a = res.data["dashboard_analysis"]
    assert a["in_flight"] and a["hovers"][0]["id"] == "opex" and len(a["hovers"][0]["history"]) == 12
    assert gql(client, q, {"k": "profit", "i": "month", "e": "2026-11-05"}).status == 400
