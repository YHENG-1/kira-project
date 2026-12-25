"""Generates ~13 months of realistic books for a demo Series-A startup.

Older transactions are booked as 'confirmed' history (the training data).
The most recent 3 weeks are pushed through the live AI categorizer so you can
see auto-booking, confidence scores and the human review queue in action.
"""
import random
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .ai.categorizer import get_or_create_party, ingest
from .ai.normalize import party_name
from .chart import CHART
from .ledger import post_entry, post_transaction
from .periods import lock_finished_months
from .reconcile import backfill_locked_months
from .models import Account, Bill, Company, Invoice, Transaction
from .reports import add_months, month_end

CUSTOMERS = [  # (wire name, monthly contract $, first month index, pays late from month idx)
    ("GLOBEX CORPORATION", 18000, 0, None),
    ("INITECH", 12500, 2, 9),
    ("UMBRELLA HEALTH", 24000, 4, None),
    ("HOOLI", 32000, 7, None),
    ("SOYLENT LABS", 9500, 9, None),
]


def seed(db: Session, today: date | None = None):
    rnd = random.Random(42)
    today = today or date.today()
    start = add_months(today.replace(day=1), -12)
    cutoff = today - timedelta(days=21)

    db.add(Company(name="Acme Robotics, Inc.", industry="B2B SaaS"))
    for code, name, t, st, desc in CHART:
        db.add(Account(code=code, name=name, type=t, subtype=st, description=desc, is_system=True))
    db.flush()
    A = {a.code: a.id for a in db.scalars(select(Account))}

    events: list[tuple] = []  # (date, raw, cents, source_code, truth_code)

    def ev(d, raw, amt, src="1000", truth=None):
        if d <= today:
            events.append((d, raw, int(round(amt * 100)), src, truth))

    def day(m: date, d: int) -> date:
        return m.replace(day=min(d, month_end(m).day))

    def ref():
        return rnd.randint(100000, 999999)

    # ---- capitalization
    post_entry(db, start, "Opening balance — founder capital", "opening", [(A["1000"], 60000000, 0, None), (A["3000"], 0, 60000000, None)])
    ev(start + timedelta(days=19), f"INCOMING WIRE SEQUOIA CAPITAL OPERATIONS LLC REF {ref()}", 8_000_000, truth="3100")
    ev(start + timedelta(days=24), "TRANSFER TO TREASURY ACCT 1010", -5_000_000, truth="1010")

    months = []
    cur = start
    while cur <= today:
        months.append(cur)
        cur = add_months(cur, 1)
    last_complete = len(months) - 2

    invoices, bills = [], []
    inv_no = 1001
    prev_head = 0
    for i, m in enumerate(months):
        g = i / 12
        head = 8 + int(i * 0.9)
        # payroll
        for d in (15, 31):
            ev(day(m, d), f"GUSTO NET PAY {ref()} ACME ROBOTICS", -head * rnd.uniform(4400, 4700), truth="6000")
            ev(day(m, d), f"GUSTO TAX {ref()} ACME ROBOTICS", -head * rnd.uniform(1900, 2100), truth="6010")
        ev(day(m, 1), "KAISER PERMANENTE PREMIUM ACH", -head * 620, truth="6010")
        # office
        ev(day(m, 1), f"WEWORK {ref()} NEW YORK NY", -(18500 if i < 7 else 26000), truth="6100")
        # infra (card)
        aws = 6500 * (1 + g * 1.1) * rnd.uniform(0.93, 1.07) * (1.65 if i == last_complete else 1)
        ev(day(m, 3), "AMAZON WEB SERVICES AWS.AMAZON.CO WA", -aws, "2000", "5000")
        ev(day(m, 5), "DATADOG INC NEW YORK NY", -1200 * (1 + g * 0.5), "2000", "5000")
        ev(day(m, 6), "VERCEL INC. COVINA CA", -400 if i < 6 else -620, "2000", "5000")
        # SaaS (card)
        ev(day(m, 2), "GOOGLE *GSUITE_ACMEROBO CC@GOOGLE.COM CA", -head * 14, "2000", "6200")
        ev(day(m, 8), "SLACK T0234XYZ DUBLIN", -head * 8.75, "2000", "6200")
        ev(day(m, 10), "GITHUB, INC. SAN FRANCISCO CA", -head * 21, "2000", "6200")
        ev(day(m, 12), "FIGMA MONTHLY SAN FRANCISCO CA", -360, "2000", "6200")
        ev(day(m, 11), "NOTION LABS, INC. NOTION.SO CA", -head * 10, "2000", "6200")
        ev(day(m, 9), "LINEAR ORBIT INC LINEAR.APP", -head * 8, "2000", "6200")
        ev(day(m, 4), "ZOOM.US 888-799-9666 CA", -149.90, "2000", "6200")
        ev(day(m, 14), "OPENAI *CHATGPT API SAN FRANCISCO", -800 * (1 + g * 2) * rnd.uniform(0.8, 1.2), "2000", "6200")
        # marketing
        ev(day(m, 7), "HUBSPOT INC 888-482-7768 MA", -1600, "2000", "6300")
        ev(day(m, 20), "GOOGLE *ADS4021938211 CC@GOOGLE.COM", -4000 * (1 + g) * rnd.uniform(0.85, 1.15), "2000", "6300")
        if rnd.random() < 0.6:
            ev(day(m, 22), "LINKEDIN *ADS 4920 LNKD.IN/BILL CA", -rnd.uniform(900, 2200), "2000", "6300")
        # T&E
        for _ in range(rnd.randint(5, 9)):
            ev(day(m, rnd.randint(1, 28)), f"UBER   *TRIP HELP.UBER.COM CA {ref()}", -rnd.uniform(18, 65), "2000", "6400")
        for _ in range(rnd.randint(3, 6)):
            ev(day(m, rnd.randint(1, 28)), f"DD *DOORDASH SWEETGREEN {ref()}", -rnd.uniform(45, 280), "2000", "6410")
        for _ in range(rnd.randint(4, 8)):
            ev(day(m, rnd.randint(1, 28)), "SQ *BLUE BOTTLE COFFEE 0231 NEW YORK NY", -rnd.uniform(6, 38), "2000", "6410")
        for _ in range(rnd.randint(0, 2)):
            ev(day(m, rnd.randint(1, 28)), f"DELTA AIR LINES {ref()} ATLANTA GA", -rnd.uniform(280, 720), "2000", "6400")
        if rnd.random() < 0.5:
            ev(day(m, rnd.randint(1, 28)), "MARRIOTT SF MARQUIS SAN FRANCISCO CA", -rnd.uniform(400, 1200), "2000", "6400")
        for _ in range(rnd.randint(1, 3)):
            ev(day(m, rnd.randint(1, 28)), f"AMZN MKTP US*{ref()} AMZN.COM/BILL WA", -rnd.uniform(40, 600), "2000", "6600")
        for _ in range(max(0, head - prev_head) if i else 0):
            ev(day(m, rnd.randint(1, 10)), "APPLE STORE R095 NEW YORK NY", -2499, "2000", "1500")
        prev_head = head
        # services / insurance / fees
        ev(day(m, 5), "ACH DEBIT PILOT.COM BOOKKEEPING", -1250, truth="6500")
        ev(day(m, 15), "VOUCH INSURANCE PREMIUM", -1180, "2000", "6700")
        if rnd.random() < 0.4:
            ev(day(m, rnd.randint(1, 28)), "OUTGOING WIRE FEE", -25, truth="6800")
        # revenue: self-serve via Stripe payouts
        mrr = 28000 * (1.075 ** i)
        for d in (4, 11, 18, 25):
            ev(day(m, d), f"STRIPE TRANSFER ST-{ref()}", mrr / 4 * rnd.uniform(0.92, 1.08), truth="4000")
        ev(day(m, 2), "STRIPE BILLING FEE", -mrr * 0.031, truth="5100")
        ev(month_end(m), "INTEREST EARNED TREASURY", 5_000_000 * 0.043 / 12 * rnd.uniform(0.97, 1.03), "1010", "4900")
        # enterprise invoices (AR) — paid by wire ~30 days later
        for name, amt, first, late_from in CUSTOMERS:
            if i < first:
                continue
            issue = day(m, 1)
            due = issue + timedelta(days=30)
            delay = rnd.randint(-3, 10) + (45 if late_from is not None and i >= late_from else 0)
            pay = due + timedelta(days=delay)
            invoices.append((f"INV-{inv_no}", name, issue, due, amt, pay))
            ev(pay, f"INCOMING WIRE {name} REF {ref()}", amt, truth="1100")
            inv_no += 1
        # legal bills (AP) quarterly
        if i % 3 == 0:
            bd = day(m, 8)
            amt = rnd.choice([8200, 11500, 14750])
            bills.append((f"COOLEY-{2400 + i}", bd, bd + timedelta(days=30), amt))
            ev(bd + timedelta(days=30), "ACH DEBIT COOLEY LLP", -amt, truth="2100")

    # ---- credit card autopay on the 28th
    card = sorted([e for e in events if e[3] == "2000"], key=lambda e: e[0])
    last_pay = start - timedelta(days=1)
    for m in months:
        pd_ = day(m, 28)
        if pd_ > today:
            break
        due = -sum(e[2] for e in card if last_pay < e[0] <= pd_ - timedelta(days=3))
        if due > 0:
            events.append((pd_, f"BREX PAYMENT AUTOPAY {ref()}", -due, "1000", "2000"))
        last_pay = pd_ - timedelta(days=3)

    # ---- novel / tricky recent items to exercise the review queue
    r = lambda d: today - timedelta(days=d)
    events += [
        (r(9), "SQ *JOES COFFEE BROOKLYN NY", -1850, "2000", None),
        (r(8), "PAYPAL *CONFHQ EVENTS 4029", -240000, "2000", None),
        (r(6), "ZELLE PAYMENT TO MARIA GARCIA", -350000, "1000", None),
        (r(5), "CHECK #1042", -120000, "1000", None),
        (r(4), "ANTHROPIC API ANTHROPIC.COM CA", -65000, "2000", None),
        (r(3), "INCOMING WIRE NAKATOMI TRADING CO REF 77120", 1500000, "1000", None),
        (r(2), "FIGMA MONTHLY SAN FRANCISCO CA", -36000, "2000", None),
        (r(1), "FIGMA MONTHLY SAN FRANCISCO CA", -36000, "2000", None),
    ]

    # ---- invoices & bills
    for num, name, issue, due, amt, pay in invoices:
        if issue > today:
            continue
        pname, _, _ = party_name(f"INCOMING WIRE {name} REF 1")
        party = get_or_create_party(db, pname, "customer")
        inv = Invoice(number=num, party_id=party.id, issue_date=issue, due_date=due, amount_cents=amt * 100, revenue_account_id=A["4100"],
                      status="paid" if pay <= today else "sent", paid_date=pay if pay <= today else None, memo="Monthly platform subscription")
        db.add(inv)
        db.flush()
        je = post_entry(db, issue, f"Invoice {num} — {pname}", "invoice", [(A["1100"], amt * 100, 0, party.id), (A["4100"], 0, amt * 100, party.id)], inv.id)
        inv.journal_entry_id = je.id
    for num, bd, due, amt in bills:
        party = get_or_create_party(db, "Cooley LLP", "vendor")
        paid = due <= today
        b = Bill(number=num, party_id=party.id, bill_date=bd, due_date=due, amount_cents=amt * 100, expense_account_id=A["6500"],
                 status="paid" if paid else "open", paid_date=due if paid else None, memo="Legal services")
        db.add(b)
        db.flush()
        je = post_entry(db, bd, f"Bill {num} — Cooley LLP", "bill", [(A["6500"], amt * 100, 0, party.id), (A["2100"], 0, amt * 100, party.id)], b.id)
        b.journal_entry_id = je.id

    # ---- transactions: history first, then live AI
    events.sort(key=lambda e: (e[0], e[1]))
    for d, raw, cents, src, truth in events:
        if d >= cutoff:
            continue
        name, _, kind = party_name(raw)
        kind = kind or ("investor" if truth == "3100" else "customer" if cents > 0 else "vendor")
        party = get_or_create_party(db, name, kind) if name else None  # bank fees and interest have no party (Kira)
        t = Transaction(date=d, raw_description=raw, description=name or raw, amount_cents=cents, source_account_id=A[src], party_id=party.id if party else None,
                        category_account_id=A[truth], status="confirmed", confidence=1.0, ai_source="history", ai_reason="Booked and reviewed in a prior close")
        db.add(t)
        db.flush()
        post_transaction(db, t)
    for d, raw, cents, src, truth in events:
        if d >= cutoff:
            ingest(db, d, raw, cents, A[src], use_llm=False)
    db.flush()
    lock_finished_months(db)
    db.flush()
    backfill_locked_months(db)
    db.commit()
