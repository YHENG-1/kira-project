"""Multi-model transaction categorization engine (Kira AGL Stage 1 & 2).

6-layer calibrated ensemble, from most specific to most general:
  1. rule     - rules learned from user corrections
  2. memory   - party + amount-bucket Bayesian history in *this* ledger
  3. vector   - hybrid persistent dense (neural or SVD) + sparse k-NN over booked transactions
  4. ml       - supervised scikit-learn LogisticRegression (text + amount + channel + cross-ledger)
  5. network  - 200+ merchant graph with subtype/name CoA fallback
  6. llm      - optional LLM reasoning over active Chart of Accounts + top-3 ML/vector candidates

When layers agree, confidence is boosted; when they disagree, a penalty routes uncertain items
below AUTO_THRESHOLD (0.80) into human review with top-3 calibrated category suggestions.
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import utcnow
from ..ledger import post_transaction
from ..models import Account, Bill, Dimension, Party, Rule, Transaction
from ..periods import locked_months, month_key
from . import knowledge, llm
from .ml_classifier import CLASSIFIER
from .normalize import detect_rail, fingerprint, party_name, resolve_party
from .vector import INDEX

AUTO_THRESHOLD = 0.80
# How close a past transaction's description must be before its category is suggested. Kira'
# sandbox (2026-11-12): after a correction, "KIRA TEST BRIARCLIFF ARTISAN KITE SUPPLY" (0.73 here)
# followed it, "Zephyrwood Artisan Kites - online order" (0.52 here) did not. The line sits between.
VECTOR_MIN_SIMILARITY = 0.6
ML_MIN_PROBABILITY = 0.65
# How sure the LLM must say it is before its pick is used; below this the line gets the fallback mapping and waits for
# review (on Kira' sandbox, unknown shops and ATM withdrawals ended up in the fallback, Office Supplies).
LLM_MIN_CONFIDENCE = 0.75
# The LLM only sees lines nothing else could place. Its house rules are how Kira' ledger booked such lines in the
# Developer Sandbox (2026-11-27), so Kira lands where Kira does instead of on the model's own accounting opinions.
LLM_SYSTEM = (
    "You are the bookkeeper of an Autonomous General Ledger, choosing the single best category for one bank line that "
    "no rule, history or known merchant could place. House rules:\n"
    "- Name a specific category only when the description makes clear what was bought or received "
    "(e.g. a bistro or cafe -> Meals, a paper or stationery shop -> Office Supplies).\n"
    "- When you can't tell what was bought (an unfamiliar shop or studio, a cash or ATM withdrawal), choose Office "
    "Supplies.\n"
    "- Money received from a company or person: Sales Revenue, unless the line says it is a loan, an investment or a "
    "refund, or there are open invoices to that party (then the receivable). An invoice number in the description alone "
    "doesn't make it a receivable.\n"
    "- Never choose an equity account (owner's draws or contributions) or a bank account for a purchase or a withdrawal.\n"
    "- Give your honest confidence; below 0.75 the line waits for a person."
)
PALETTE = [
    "#7597E8",  # 0
    "#FF9F5A",  # 1
    "#26CD73",  # 2
    "#FF4FA4",  # 3
    "#31D0E6",  # 4
    "#EC7474",  # 5
    "#5868F5",  # 6
    "#649863",  # 7
    "#BA5AB6",  # 8
    "#3C96FF",  # 9
    "#9F8050",  # 10
    "#594398",  # 11
    "#B53E3E",  # 12
    "#317533",  # 13
    "#C87343",  # 14
    "#3159A6",  # 15
    "#CE4C8A",  # 16
    "#79B355",  # 17
    "#845FB3",  # 18
    "#223F6A",  # 19
    "#E76548",  # 20
    "#11A242",  # 21
    "#AF5400",  # 22
    "#1018D6",  # 23
    "#655047",  # 24
    "#184B00",  # 25
]

# Maps merchant graph category_hint -> account name/subtype keywords when a business has custom CoA codes.
_HINT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "hosting": ("hosting", "infrastructure", "cloud", "server", "cogs"),
    "processing": ("processing", "merchant fee", "stripe", "payment fee"),
    "payroll": ("payroll", "salary", "salaries", "wages"),
    "benefits": ("benefit", "payroll tax", "health", "insurance"),
    "contractors": ("contractor", "freelance", "outsourc"),
    "office": ("rent", "office", "facilities", "utilities", "telecom"),
    "software": ("software", "saas", "subscription", "tools"),
    "marketing": ("marketing", "advertising", "ads", "growth"),
    "travel": ("travel", "flight", "lodging", "transport"),
    "meals": ("meal", "entertainment", "food", "dining"),
    "legal": ("legal", "professional", "accounting", "advisory"),
    "supplies": ("supplies", "office supplies", "shipping", "postage"),
    "equipment": ("equipment", "hardware", "computer"),
    "insurance": ("insurance",),
    "bank_fees": ("bank fee", "bank charge", "service charge"),
    "taxes": ("tax", "filing", "license"),
    "interest": ("interest",),
    "revenue": ("revenue", "sales", "subscription"),
}


def kira_avatar_color(name: str) -> str:
    if not name or not name.strip():
        return PALETTE[0]
    initial = name.strip()[0].upper()
    code = ord(initial) - 13
    idx = max(0, code) % len(PALETTE)
    return PALETTE[idx]


@dataclass
class Suggestion:
    account_id: int | None
    party: Party | None
    confidence: float
    source: str
    reason: str
    alternatives: list[dict] = field(default_factory=list)


def get_or_create_party(db: Session, name: str, kind: str) -> Party:
    p = db.scalar(select(Party).where(Party.name == name))
    if not p:
        p = Party(name=name, kind=kind, color=kira_avatar_color(name))
        db.add(p)
        db.flush()
    return p


def ensure_index(db: Session):
    entity_key = str(db.bind.url) if db.bind is not None else "default"
    version_row = db.execute(
        select(func.count(Transaction.id), func.max(Transaction.id), func.sum(Transaction.category_account_id)).where(
            Transaction.status == "confirmed"
        )
    ).one()
    version = (entity_key, tuple(version_row))
    if INDEX.version != version:
        rows = db.execute(
            select(Transaction.raw_description, Transaction.category_account_id, Transaction.amount_cents).where(
                Transaction.status == "confirmed", Transaction.category_account_id.is_not(None)
            )
        )
        INDEX.build(((r, a, 1 if amt > 0 else -1) for r, a, amt in rows), version, db=db)


def _acct_name(db, acct_id):
    a = db.get(Account, acct_id)
    return a.name if a else "?"


def _amount_bucket(amount_cents: int) -> int:
    """Coarse log-magnitude bucket separating small consumables (<$100), mid ($100-$1k), and capital/major (>=$1k)."""
    dollars_ = abs(amount_cents) / 100.0
    if dollars_ < 100:
        return 0
    if dollars_ < 1000:
        return 1
    return 2


# Which kinds of category a merchant-graph hit may land in. Spending goes to expense categories (a refund from a vendor
# reverses into the same ones); card payments, investors and interest/payouts have their own kinds. Without this a
# chart whose codes differ from Kira's demo chart matched words in the wrong kind of account (AWS -> Cost of Labor via
# "cogs", Google Workspace -> Subscription Revenue via "subscription").
_HINT_TYPES: dict[str, tuple[str, ...]] = {
    "credit_card": ("liability",),
    "equity": ("equity", "liability"),
    "interest": ("revenue",),
    "revenue": ("revenue", "asset"),
    "revenue_tx": ("revenue", "asset"),
    "equipment": ("expense", "asset"),
}


def _usable(acct: Account | None, types: tuple[str, ...]) -> bool:
    return bool(acct and acct.active and acct.type in types and acct.subtype != "suspense")


def _resolve_network_account(db: Session, node: knowledge.MerchantNode, raw: str = "", sign: int = -1) -> Account | None:
    types = _HINT_TYPES.get(node.category_hint, ("expense",) if sign < 0 else ("expense", "revenue"))
    if node.category_hint == "credit_card":  # the card being paid, by its brand, else the default card account
        brand = [w.lower() for w in re.findall(r"[A-Za-z]{3,}", node.canonical_name or "")]
        for c in db.scalars(select(Account).where(Account.active.is_(True), Account.type == "liability")).all():
            low = c.name.lower()
            if any(w in low for w in brand) or ("amex" in low and "american" in brand):
                return c
    # Kira's own chart: the merchant's account code.
    acct = db.scalar(select(Account).where(Account.code == node.account_code, Account.active.is_(True)))
    if _usable(acct, types):
        return acct
    # Kira' chart: Kira' category names for this kind of merchant. Money coming back from a merchant you buy from
    # is a refund (Kira: Amazon refund -> Refunds and Discounts) unless it's a payout (Shopify payout -> Sales Revenue).
    names = knowledge.kira_categories(node, raw)
    if sign > 0 and node.category_hint not in ("interest", "revenue", "revenue_tx", "equity"):
        names = ("Sales Revenue",) if _PAYOUT.search(raw) else ("Refunds and Discounts",)
        types = ("revenue",)
    if names:
        a = _named(db, *names)
        if a is not None and a.type in types:
            return a
    kws = _HINT_KEYWORDS.get(node.category_hint, ())
    if kws:
        for candidate in db.scalars(select(Account).where(Account.active.is_(True), Account.type.in_(types)).order_by(Account.code)).all():
            if candidate.subtype == "suspense":
                continue
            low = f"{candidate.name} {candidate.subtype} {candidate.detail}".lower()
            if any(k in low for k in kws):
                return candidate
    return None


def _name_key(name: str) -> str:
    return re.sub(r"\s+", " ", name.lower().replace(" and ", " & ")).strip()


def _named(db: Session, *names: str) -> Account | None:
    """The first active category with one of these names (Kira' chart names; "and" and "&" are the same, as Kira'
    sandbox says "Interest and Dividends" where its default chart says "Interest & Dividends")."""
    found = {_name_key(a.name): a for a in db.scalars(select(Account).where(Account.active.is_(True))).all()}
    for n in names:
        a = found.get(_name_key(n))
        if a is not None:
            return a
    return None


_PAYOUT = re.compile(r"PAYOUT|TRANSFER|SETTLEMENT|DEPOSIT", re.I)

# Bank movements with no merchant, and where Kira' global model booked them in the sandbox (2026-11-27). They stay
# below the auto-book line: someone confirms what the money was.
_MOVEMENTS: list[tuple[re.Pattern, int, tuple[str, ...], float, str]] = [
    (re.compile(r"LOAN (PROCEEDS|DISBURSEMENT|ADVANCE)|\bSBA\b.*LOAN|LOAN.*\bSBA\b", re.I), 1,
     ("Long-term Debt", "Short-term Debt"), 0.6, "Loan proceeds: money borrowed"),
    (re.compile(r"(MOBILE|REMOTE|ATM)? ?CHECK DEPOSIT|CHEQUE DEPOSIT|DEPOSITED CHECK", re.I), 1,
     ("Accounts Receivable - Gross", "Accounts Receivable"), 0.5, "A deposited check, usually a customer paying an invoice"),
    (re.compile(r"CASH DEPOSIT", re.I), 1, ("Shareholder Loans",), 0.5, "Cash put in, which Kira treats as an owner's loan until told otherwise"),
    (re.compile(r"^(CHECK|CHK|CHEQUE) ?#? ?\d+", re.I), -1, ("Other General Operations", "General Operations"), 0.5,
     "A check you wrote; the payee isn't on the bank line"),
]
# Words that make an unknown name a place to eat (Kira: MARIGOLD BISTRO -> Meals).
_EATERY = re.compile(r"\b(BISTRO|CAFE|CAFÉ|COFFEE|RESTAURANT|RESTORAN|GRILL|KITCHEN|PIZZA|PIZZERIA|SUSHI|BAKERY|DINER|"
                     r"TAQUERIA|BBQ|BRASSERIE|TRATTORIA|EATERY|NOODLE|RAMEN|BURGER|KOPITIAM|MAMAK|NASI|STEAKHOUSE|TAVERN)\b", re.I)


def _looks_named(name: str) -> bool:
    """Whether a cleaned descriptor names someone (a person or business), not a kind of movement."""
    words = re.findall(r"[A-Za-z]{2,}", name or "")
    return bool(words) and words[0].upper() not in _NOT_A_NAME and any(w.upper() not in _NOT_A_NAME for w in words)


_TRANSFER = re.compile(r"\b(TRANSFER|XFER|TRF|INTERNAL TRANSFER|ONLINE TRANSFER|BOOK TRANSFER)\b", re.I)
_CARD_PAYMENT = re.compile(r"CREDIT CARD (PAYMENT|PMT)|CARD ?PMT|EPAYMENT|AUTOPAY|CARDMEMBER SERV", re.I)
# Words that describe a movement, not who it was with: no party is made from them (Kira leaves these without one).
_NOT_A_NAME = {"ATM", "WITHDRAWAL", "DEPOSIT", "TRANSFER", "ONLINE", "MOBILE", "CHECK", "CHEQUE", "CASH", "FEE", "FEES",
               "INTEREST", "PAYMENT", "REFUND", "ADJUSTMENT", "DEBIT", "CREDIT", "POS", "PURCHASE", "MAIN", "ST",
               "BALANCE", "CHARGE", "REVERSAL", "DIVIDEND", "SAVINGS", "CHECKING", "CHK", "SAV", "ACCT", "FROM", "TO",
               "MONTHLY", "SERVICE", "WIRE", "INCOMING", "OUTGOING", "BRANCH", "LOAN", "PROCEEDS", "SBA"}


def _own_account(db: Session, raw: str, source_account_id: int) -> Account | None:
    """The business's own bank/card account a transfer names: by its code, the last digits of its number, or a
    distinctive word of its name ("TRANSFER TO TREASURY ACCT 1010" -> Mercury Treasury)."""
    text = raw.upper()
    nums = set(re.findall(r"\d{4,}", text))
    words = set(re.findall(r"[A-Z]{4,}", text)) - _NOT_A_NAME
    for a in db.scalars(select(Account).where(Account.active.is_(True), Account.type.in_(("asset", "liability")),
                                              Account.id != source_account_id)).all():
        if a.subtype not in ("bank", "credit_card", "cash") and a.detail not in ("bank_accounts", "credit_cards"):
            continue
        if a.code and a.code in nums or any(n[-4:] in a.name for n in nums):
            return a
        if words & (set(re.findall(r"[A-Z]{4,}", a.name.upper())) - {"BANK", "CARD", "ACCOUNT", "CHECKING", "SAVINGS"}):
            return a
    return None


def _llm_layer(db: Session, raw: str, amount_cents: int, party: str, top_hints: list[tuple[int, float, str]],
               party_row: Party | None = None):
    accts = db.scalars(select(Account).where(Account.subtype != "suspense", Account.active.is_(True))).all()
    chart = "\n".join(f"{a.code} {a.name} ({a.type}/{a.subtype})" for a in accts)
    hint_text = ""
    if top_hints:
        hint_text = "\nModel candidate priors:\n" + "\n".join(
            f"- {_acct_name(db, aid)} ({src}, score={sc:.2f})" for aid, sc, src in top_hints[:3]
        )
    # What the books know about this party, so money in is only called a receivable when there is one to settle.
    from ..models import Invoice

    open_inv = 0
    if party_row is not None:
        open_inv = db.scalar(select(func.count(Invoice.id)).where(Invoice.party_id == party_row.id,
                                                                  Invoice.status.in_(("approved", "sent")))) or 0
    context = f" Open invoices to this party: {open_inv}." if amount_cents > 0 else ""
    prompt = (
        f"Bank transaction: \"{raw}\" amount {amount_cents / 100:.2f} MYR "
        f"({'money in' if amount_cents > 0 else 'money out'}). Probable party: {party}.{context}{hint_text}\n"
        f"Chart of accounts:\n{chart}\n\n"
        'Reply JSON: {"account_code": str, "party_name": str, "confidence": 0-1, "reason": short str}'
    )
    out = llm.complete_json(prompt, LLM_SYSTEM)
    if not out:
        return None
    acct = db.scalar(select(Account).where(Account.code == str(out.get("account_code", "")), Account.active.is_(True)))
    if not acct:
        return None
    conf = min(0.88, float(out.get("confidence", 0.65) or 0.65))
    return conf, acct.id, "llm", f"LLM: {out.get('reason', '')}".strip()


def categorize(
    db: Session,
    raw: str,
    amount_cents: int,
    source_account_id: int,
    use_llm: bool = True,
    when: date | None = None,
    feed: bool = False,
) -> Suggestion:
    """`feed`: the record came from a bank feed, an import or the Connect API. Only those get Kira' fallback category
    and a party made from an unknown name; a transaction entered by hand stays uncategorized with No Party, as on Kira."""
    sign = 1 if amount_cents > 0 else -1
    node = knowledge.lookup_rich(raw)
    name, net_code, kind = party_name(raw)
    fp = fingerprint(raw)

    # Stage 2: ML Entity Resolution against existing Parties
    party, party_sim, party_method = resolve_party(db, raw, sign)
    if party is not None:
        name = party.name

    cands: list[tuple[float, int, str, str]] = []

    # 1. Learned user rules
    for rule in db.scalars(select(Rule).order_by(Rule.id.desc())):
        if (rule.pattern and rule.pattern in fp) or (party and rule.party_id == party.id):
            rule.hits += 1
            cands.append((0.99, rule.account_id, "rule", f"Matches a rule you taught: “{rule.pattern}” → {_acct_name(db, rule.account_id)}"))
            break

    # 2. Party + amount-bucket Bayesian memory
    if party:
        dir_filter = Transaction.amount_cents > 0 if sign > 0 else Transaction.amount_cents < 0
        past_rows = db.execute(
            select(Transaction.category_account_id, Transaction.amount_cents).where(
                Transaction.party_id == party.id,
                Transaction.status == "confirmed",
                Transaction.category_account_id.is_not(None),
                dir_filter,
            )
        ).all()
        if past_rows:
            cur_bucket = _amount_bucket(amount_cents)
            same_bucket = [cid for cid, a_c in past_rows if _amount_bucket(a_c) == cur_bucket]
            pool = same_bucket if len(same_bucket) >= 2 else [cid for cid, _ in past_rows]
            counts: dict[int, int] = {}
            for cid in pool:
                counts[cid] = counts.get(cid, 0) + 1
            total = len(pool)
            best, n = max(counts.items(), key=lambda kv: kv[1])
            share = n / total
            conf = 0.55 + 0.44 * share * min(1.0, total / 3)
            bucket_note = " (matching spend tier)" if pool is same_bucket and len(same_bucket) < len(past_rows) else ""
            cands.append((conf, best, "memory", f"{n} of {total} past {name} transactions{bucket_note} were booked to {_acct_name(db, best)}"))

    # 3. Hybrid dense + sparse vector k-NN
    ensure_index(db)
    v_top = INDEX.vote_topk(raw, sign, top_n=3)
    if v_top:
        acct, score, top = v_top[0]
        if score >= 0.3 and top >= VECTOR_MIN_SIMILARITY:
            cands.append((
                min(0.93, 0.3 + 0.65 * score),
                acct,
                "vector",
                f"Similar to previously booked transactions (similarity {top:.2f}, {INDEX.stats()['backend']}) in {_acct_name(db, acct)}",
            ))

    # 4. Supervised scikit-learn multi-feature classifier (text + amount + channel + cross-ledger)
    src_acct = db.get(Account, source_account_id)
    CLASSIFIER.ensure_trained(db)
    ml_top = CLASSIFIER.predict_topk(
        raw,
        amount_cents,
        is_card=bool(src_acct and src_acct.subtype == "credit_card"),
        when=when,
        top_n=3,
        min_class_samples=2,
    )
    if ml_top:
        ml_acct, ml_prob = ml_top[0]
        if ml_prob >= ML_MIN_PROBABILITY:
            cands.append((
                min(0.89, 0.45 + 0.48 * ml_prob),
                ml_acct,
                "ml",
                f"ML ensemble predicted {_acct_name(db, ml_acct)} ({ml_prob * 100:.0f}% probability)",
            ))

    # 5. Cross-company Merchant Graph (200+ merchants + custom CoA fallback)
    if node is not None:
        acct = _resolve_network_account(db, node, raw, sign)
        if acct:
            cands.append((0.88, acct.id, "network", f"Across the merchant graph, {name} is typically booked to {acct.name}"))
    elif net_code:
        acct = db.scalar(select(Account).where(Account.code == net_code, Account.active.is_(True)))
        if acct:
            cands.append((0.88, acct.id, "network", f"Across the network, {name} is typically booked to {acct.name}"))

    # The vendor's bills count as its history (Kira booked a bank payment to GreenScape with the category of
    # GreenScape's bills, Repairs and Maintenance, not to Accounts Payable).
    if party and sign < 0 and not any(c[2] in ("rule", "memory") for c in cands):
        bill_rows = [a for (a,) in db.execute(select(Bill.expense_account_id).where(
            Bill.party_id == party.id, Bill.status.in_(("open", "paid")), Bill.expense_account_id.is_not(None))).all()]
        if bill_rows:
            counts_b: dict[int, int] = {}
            for a in bill_rows:
                counts_b[a] = counts_b.get(a, 0) + 1
            best_b, n_b = max(counts_b.items(), key=lambda kv: kv[1])
            share_b = n_b / len(bill_rows)
            cands.append((0.55 + 0.44 * share_b * min(1.0, len(bill_rows) / 3), best_b, "memory",
                          f"{n_b} of {len(bill_rows)} bills from {party.name} were booked to {_acct_name(db, best_b)}"))

    # A line that says it's a transfer and names no known merchant is a transfer, whatever the learned classifier
    # guesses from other ledgers; only this company's own history (rule / memory / similar lines) outranks it.
    if node is None and _TRANSFER.search(raw) and not any(c[2] in ("rule", "memory", "vector") for c in cands):
        cands = [c for c in cands if c[2] != "ml"]
    if not cands and _TRANSFER.search(raw):
        own = _own_account(db, raw, source_account_id)
        if own is not None:
            cands.append((0.9, own.id, "transfer", f"A transfer between your own accounts ({own.name})"))
        else:  # Kira books an unmatched transfer to Uncategorized Assets for someone to place
            a = _named(db, "Uncategorized Assets")
            if a is not None:
                cands.append((0.6, a.id, "transfer", "Looks like a transfer to another account; which one isn't known yet"))
    if not cands and sign < 0 and _CARD_PAYMENT.search(raw):
        own = _own_account(db, raw, source_account_id)
        a = own if own is not None and own.type == "liability" else _named(db, "Uncategorized Liabilities")
        if a is not None:
            cands.append((0.85 if own is not None else 0.6, a.id, "transfer", f"A credit card payment ({a.name})"))

    if not cands:
        for rx, want_sign, names, conf, why in _MOVEMENTS:
            if want_sign == sign and rx.search(raw):
                a = _named(db, *names)
                if a is not None:
                    cands.append((conf, a.id, "movement", why))
                break

    rail = detect_rail(raw)
    if not cands and sign < 0 and rail in ("Venmo", "Zelle", "Cash App") and name:
        a = _named(db, "Consultants and Contractors", "Contractors")
        if a is not None:  # Kira: a person paid over Venmo -> Consultants and Contractors
            cands.append((0.8, a.id, "network", f"A payment to a person over {rail} is usually a contractor"))

    if not cands and feed and sign < 0 and _EATERY.search(raw):
        a = _named(db, "Meals")
        if a is not None:
            cands.append((0.6, a.id, "fallback", "The name reads like a place to eat"))
    # Deactivated categories keep their history but take no new transactions.
    off = set(db.scalars(select(Account.id).where(Account.active.is_(False))))
    cands = [c for c in cands if c[1] and c[1] != source_account_id and c[1] not in off]

    # A merchant the graph positively identifies (Marriott = travel) outranks the learned classifier when nothing this
    # company booked backs the classifier: on a vendor it has never seen, the classifier is generalising from a few
    # hundred rows and can be confidently wrong, the way Kira ranks its global model under the company's own history.
    net = next((c for c in cands if c[2] == "network"), None)
    if net:
        backed = {c[1] for c in cands if c[2] in ("rule", "memory", "vector")}
        cands = [
            (min(c[0], net[0] - 0.05), *c[1:]) if c[2] == "ml" and c[1] != net[1] and c[1] not in backed else c
            for c in cands
        ]

    # 6. LLM fallthrough (Kira' AILLMFallthrough, "Based on agent research"): asked only about a feed line that every
    # layer above left uncategorized, and only a confident answer is taken. A line entered by hand never goes to it.
    if use_llm and feed and not cands and llm.provider():
        l = _llm_layer(db, raw, amount_cents, name, [], party)
        if l and l[1] != source_account_id and l[1] not in off and l[0] >= LLM_MIN_CONFIDENCE:
            cands.append(l)

    # 7. Fallback mapping (Kira' AIFallbackMapping, "Ready to learn from adjustments you make"): spending -> Office
    # Supplies (unknown shops, ATM withdrawals); money in from someone named -> Sales Revenue (unknown company's wire).
    if not cands and feed:
        a = _named(db, "Office Supplies") if sign < 0 else (_named(db, "Sales Revenue") if party is not None or _looks_named(name) else None)
        if a is not None and a.id not in off:
            cands.append((0.5, a.id, "fallback", "Not recognised yet; Kira' default, ready to learn from your correction"))

    # Only create a Party automatically when a known merchant positively identified it;
    # leaving unknown counterparties unset lets Missing Vendor / Missing Customer review checks fire.
    if not party and name and (net_code is not None or kind is not None):
        party = get_or_create_party(db, name, kind or ("customer" if sign > 0 else "vendor"))
    elif (feed and not party and node is None and _looks_named(name) and not _TRANSFER.search(raw) and not _CARD_PAYMENT.search(raw)
          and not any(c[2] == "movement" for c in cands)):
        # Kira makes a party from a name it doesn't know ("VENMO PAYMENT JOHN SMITH" -> John Smith).
        party = get_or_create_party(db, name, "customer" if sign > 0 else "vendor")

    if not cands:
        return Suggestion(None, party, 0.0, "none", "No confident match — needs a human to classify", alternatives=[])

    # Combine evidence per account (Noisy-OR confidence boosting across agreeing models)
    by_acct: dict[int, list] = {}
    for c in cands:
        by_acct.setdefault(c[1], []).append(c)
    scored = []
    for acct_id, cs in by_acct.items():
        cs.sort(reverse=True)
        conf = cs[0][0]
        for extra in cs[1:]:
            conf = conf + (1 - conf) * 0.5 * extra[0]
        scored.append((min(conf, 0.99), acct_id, cs))
    scored.sort(key=lambda s: s[0], reverse=True)
    conf, acct_id, cs = scored[0]
    if len(scored) > 1:  # disagreement penalty
        conf -= 0.25 * scored[1][0] * (1 - conf + 0.2)

    # Build top-3 calibrated alternatives (ensemble + vector + ML candidates)
    alt_seen: set[int] = set()
    alternatives: list[dict] = []
    for sc, aid, acs in scored[:3]:
        if aid in alt_seen:
            continue
        alt_seen.add(aid)
        alternatives.append({
            "category_id": aid,
            "category": _acct_name(db, aid),
            "confidence": round(max(sc, 0.05), 2),
            "source": acs[0][2],
        })
    for aid, prob in ml_top:
        if len(alternatives) >= 3:
            break
        if aid not in alt_seen and aid != source_account_id and aid not in off and prob >= 0.15:
            alt_seen.add(aid)
            alternatives.append({"category_id": aid, "category": _acct_name(db, aid), "confidence": round(prob, 2), "source": "ml"})
    for aid, sc, _top in v_top:
        if len(alternatives) >= 3:
            break
        if aid not in alt_seen and aid != source_account_id and aid not in off and sc >= 0.2:
            alt_seen.add(aid)
            alternatives.append({"category_id": aid, "category": _acct_name(db, aid), "confidence": round(sc, 2), "source": "vector"})

    reason = " · ".join(c[3] for c in cs)
    if party_method == "fuzzy" and party is not None:
        reason = f"Resolved merchant → {party.name} ({party_sim:.0%}) · " + reason
    if len(scored) > 1:
        reason += f" (alternative: {_acct_name(db, scored[1][1])})"
    return Suggestion(acct_id, party, round(max(conf, 0.05), 3), cs[0][2], reason, alternatives=alternatives)


def predict_alternatives(db: Session, txn: Transaction, top_n: int = 3) -> list[dict]:
    """Return top-N AI category suggestions for a review item without mutating the database."""
    s = categorize(db, txn.raw_description, txn.amount_cents, txn.source_account_id, use_llm=False, when=txn.date)
    if s.alternatives:
        return s.alternatives[:top_n]
    if txn.category_account_id:
        return [{
            "category_id": txn.category_account_id,
            "category": _acct_name(db, txn.category_account_id),
            "confidence": round(txn.confidence or 0.0, 2),
            "source": txn.ai_source or "ai",
        }]
    return []


def pipeline_status(db: Session) -> dict:
    """Live diagnostic metrics for Kira's 6-stage AGL AI pipeline."""
    ensure_index(db)
    CLASSIFIER.ensure_trained(db)
    total_txns = db.scalar(select(func.count(Transaction.id))) or 0
    auto_booked = db.scalar(select(func.count(Transaction.id)).where(Transaction.status.in_(("categorized", "confirmed")))) or 0
    rules_cnt = db.scalar(select(func.count(Rule.id))) or 0
    return {
        "architecture": "Kira-compatible Autonomous General Ledger (AGL)",
        "llm_provider": llm.provider() or "local-ml-only",
        "llm_model": llm.model_name(),
        "auto_threshold": AUTO_THRESHOLD,
        "stages": {
            "categorization": {
                "layers": ["rule", "memory", "vector", "ml", "network", "llm"],
                "rules_learned": int(rules_cnt),
                "vector_index": INDEX.stats(),
                "ml_classifier": CLASSIFIER.stats(),
                "auto_categorization_rate": round((auto_booked / total_txns) * 100, 1) if total_txns else 0.0,
            },
            "entity_resolution": {
                "merchant_graph_size": len(knowledge.MERCHANT_GRAPH),
                "fuzzy_matching": True,
                "payment_rails_supported": 11,
            },
            "document_ai": {
                "local_positional_parser": True,
                "receipt_parser": True,
                "vision_ocr_ready": bool(llm.provider()),
                "math_verification": True,
            },
            "ask_kira": {
                "mode": "agentic-tool-calling" if llm.provider() else "deterministic-multi-tool-planner",
                "tools_count": 12,
                "approval_gated_actions": True,
            },
            "insights": {
                "detectors": ["robust_mad_zscore", "subscription_creep", "burn_runway_cliff", "category_driver_variance", "customer_churn", "new_vendor", "duplicate", "overdue_ar"],
                "narrative_llm_polish": bool(llm.provider()),
            },
            "review_checks": {
                "total_checks": 22,
                "nl_instruction_compiler": True,
                "dry_run_preview": True,
            },
        },
    }


def detect_duplicate(db: Session, txn: Transaction) -> bool:
    """Another source's record of the same movement (see matching.py, measured on Kira). Two records
    from one feed are two payments, however alike, so they are never flagged."""
    from ..matching import same_movement

    return bool(same_movement(db, txn))


def apply(db: Session, txn: Transaction, s: Suggestion):
    txn.party_id = s.party.id if s.party else None
    txn.description = s.party.name if s.party else txn.raw_description
    txn.category_account_id = s.account_id
    txn.confidence = s.confidence
    txn.ai_source = s.source
    txn.ai_reason = s.reason
    txn.status = "categorized" if s.account_id and s.confidence >= AUTO_THRESHOLD else "needs_review"
    flags = set(f for f in txn.flags.split(",") if f)
    if detect_duplicate(db, txn):
        flags.add("duplicate")
        txn.status = "needs_review"
        txn.ai_reason += " · Possible duplicate: the same amount moved through the same account within 7 days, from another source"
    txn.flags = ",".join(sorted(flags))
    learn_dimensions(db, txn)
    post_transaction(db, txn)


def dimension_available(db: Session, d) -> bool:
    """Whether new transactions can be booked to a department / location: it and everything above it are active."""
    seen = set()
    while d is not None and d.id not in seen:
        if d.active is False:
            return False
        seen.add(d.id)
        d = db.get(Dimension, d.parent_id) if d.parent_id else None
    return True


def learn_dimensions(db: Session, txn: Transaction) -> None:
    """Tags a new transaction with the party's usual department and location, but only when
    the party's recent tagged transactions all agree. Otherwise it stays untagged."""
    if not txn.party_id:
        return
    for field_name in ("department_id", "location_id"):
        if getattr(txn, field_name):
            continue
        column = getattr(Transaction, field_name)
        recent = db.scalars(
            select(column)
            .where(Transaction.party_id == txn.party_id, Transaction.id != txn.id, column.is_not(None))
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .limit(5)
        ).all()
        if len(recent) >= 2 and len(set(recent)) == 1:
            if dimension_available(db, db.get(Dimension, recent[0])):  # a deactivated one isn't booked to automatically
                setattr(txn, field_name, recent[0])


def ingest(
    db: Session,
    when: date,
    raw: str,
    amount_cents: int,
    source_account_id: int,
    memo: str = "",
    use_llm: bool = True,
    auto_match: bool = False,
    activity: list | None = None,
) -> Transaction:
    """Books a new record. With auto_match (records arriving from a feed or an import), another
    feed's record of the same movement absorbs it, as Kira merges sources; the kept transaction is
    returned. `activity` is its history from the start (e.g. that it was added by hand)."""
    txn = Transaction(date=when, raw_description=raw, amount_cents=amount_cents, source_account_id=source_account_id, memo=memo)
    if activity:
        txn.activity = json.dumps(activity)
    db.add(txn)
    db.flush()
    apply(db, txn, categorize(db, raw, amount_cents, source_account_id, use_llm, when=when, feed=auto_match))
    if auto_match:
        from ..ledger import feed_accounts
        from ..matching import merge, same_movement

        fed = [o for o in same_movement(db, txn) if feed_accounts(o) and month_key(o.date) not in locked_months(db)]
        if fed:
            keep = fed[0]
            events = json.loads(keep.activity or "[]")
            events.append({
                "kind": "matched",
                "by": "Kira",
                "at": utcnow().isoformat(),
                "text": f"Matched automatically with {txn.raw_description} on {txn.date.isoformat()} from another source.",
            })
            keep.activity = json.dumps(events)
            merge(db, keep, txn)
            return keep
    return txn


def learn_from_correction(db: Session, txn: Transaction, account_id: int, previous_account_id: int | None) -> int:
    """Confirm a transaction, learn a rule if the AI was wrong, and propagate to similar pending items.
    Returns number of other transactions re-categorized."""
    confirm_category(db, txn, account_id, previous_account_id)
    return propagate_correction(db, txn)


def confirm_category(db: Session, txn: Transaction, account_id: int, previous_account_id: int | None, learned: set | None = None) -> None:
    """The part of a correction that is about this one transaction: it is filed, marked
    confirmed and reposted, and a rule is learned if the AI was wrong. When many are corrected
    together, `learned` is shared between them so the same rule is written once."""
    txn.category_account_id = account_id
    txn.status = "confirmed"
    txn.confidence = 1.0
    if previous_account_id != account_id:
        txn.ai_source = "manual"
        txn.ai_reason = "Categorized by you"
        pattern = " ".join(fingerprint(txn.raw_description).split()[:3])
        key = (pattern, txn.party_id, account_id)
        if pattern and (learned is None or key not in learned):
            db.add(Rule(pattern=pattern, party_id=txn.party_id, account_id=account_id))
            if learned is not None:
                learned.add(key)
    txn.flags = ",".join(f for f in txn.flags.split(",") if f and f != "duplicate")
    post_transaction(db, txn)
    db.flush()


def propagate_correction(db: Session, txn: Transaction) -> int:
    """What a correction teaches, applied to matching transactions still waiting for
    review. Returns how many of them were re-categorized."""
    changed = 0
    if txn.party_id:
        pending = db.scalars(
            select(Transaction).where(
                Transaction.party_id == txn.party_id, Transaction.status != "confirmed", Transaction.id != txn.id
            )
        ).all()
    else:
        pattern = " ".join(fingerprint(txn.raw_description).split()[:3])
        if not pattern:
            return 0
        dir_filter = Transaction.amount_cents > 0 if txn.amount_cents > 0 else Transaction.amount_cents < 0
        candidates = db.scalars(
            select(Transaction).where(
                Transaction.party_id.is_(None),
                Transaction.status != "confirmed",
                Transaction.id != txn.id,
                dir_filter,
            )
        ).all()
        pending = [p for p in candidates if pattern in fingerprint(p.raw_description)]
    locked = locked_months(db)
    for p in pending:
        # What one correction teaches must not rewrite a locked month.
        if month_key(p.date) in locked:
            continue
        s = categorize(db, p.raw_description, p.amount_cents, p.source_account_id, use_llm=False, when=p.date)
        if s.account_id != p.category_account_id or p.status == "needs_review":
            apply(db, p, s)
            changed += 1
    return changed
