"""ML Entity Resolution & Payment-Rail Descriptor Normalizer (Kira AGL Stage 2).

Transforms messy bank/card descriptors into clean canonical counterparties:
  "POS DEBIT SQ *BLUE BOTTLE 0231 OAKLAND CA" -> ("Blue Bottle Coffee", rail="Square", location="OAKLAND CA")
  "INCOMING WIRE GLOBEX CORPORATION REF 99812" -> ("Globex Corporation", rail="Wire", location="")
  "STRIPE* FIGMA DESIGN INC SAN FRANCISCO CA" -> resolves to existing Party("Figma") via entity resolution
"""
from __future__ import annotations

import math
import re
from collections import Counter
from difflib import SequenceMatcher

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Party
from . import knowledge

_RAIL_PATTERNS: list[tuple[re.Pattern, str]] = [
    (re.compile(r"^(SQ \*|SQUARE \*)", re.I), "Square"),
    (re.compile(r"^(TST\* ?)", re.I), "Toast"),
    (re.compile(r"^(SP \*|SHOPIFY \*)", re.I), "Shopify"),
    (re.compile(r"^(PAYPAL \*|PP\*)", re.I), "PayPal"),
    (re.compile(r"^(STRIPE\* ?)", re.I), "Stripe"),
    (re.compile(r"^(DD \*|DOORDASH\*)", re.I), "DoorDash"),
    (re.compile(r"^(INCOMING WIRE|OUTGOING WIRE|WIRE IN|WIRE OUT|FEDWIRE)", re.I), "Wire"),
    (re.compile(r"^(ACH DEBIT|ACH CREDIT|ACH\b)", re.I), "ACH"),
    (re.compile(r"^(ZELLE PAYMENT)", re.I), "Zelle"),
    (re.compile(r"^(VENMO\b)", re.I), "Venmo"),
    (re.compile(r"^(CASH APP\b|SQ \*CASH APP)", re.I), "Cash App"),
    (re.compile(r"^(FPX\b|DUITNOW\b|IBG\b)", re.I), "FPX/DuitNow"),
    (re.compile(r"^(POS DEBIT|POS PURCHASE|DEBIT CARD PURCHASE|CHECKCARD|PURCHASE AUTHORIZED|CARD \d+)", re.I), "Card"),
]

_PREFIXES = re.compile(
    r"^(POS DEBIT|POS PURCHASE|DEBIT CARD PURCHASE|CHECKCARD \d*|PURCHASE AUTHORIZED ON \S+|RECURRING PAYMENT|"
    r"ONLINE PAYMENT( TO)?|ACH DEBIT|ACH CREDIT|ACH|INCOMING WIRE( FROM)?|WIRE IN( FROM)?|WIRE OUT( TO)?|FEDWIRE|"
    r"OUTGOING WIRE( TO)?|ZELLE PAYMENT (TO|FROM)|VENMO( PAYMENT)?( TO)?|CASH APP\*?( PAYMENT)?( TO)?|PAYPAL \*|PP\*|SQ \*|SQUARE \*|TST\* ?|SP \*|DD \*|STRIPE\* ?|"
    r"DLO\*|BT\*|FPX (PAYMENT|TRANSFER)?|DUITNOW (QR|TRANSFER)?|CARD \d+)\s*",
    re.I,
)
_STATES = {
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA",
    "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK",
    "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
}
_NOISE = {
    "REF", "ID", "INC", "LLC", "CO", "CORP", "WEB", "PMT", "PAYMENT", "TRN", "TXN", "#", "US", "USA", "INV", "INVOICE",
    "HTTPS", "WWW", "COM", "NET", "ORG", "SDN", "BHD", "PTE", "LTD", "PLC", "GMBH", "ONLINE", "ORDER", "BILLING",
}
_KEEP_SUFFIX = {"INC", "LLC", "CORP", "CORPORATION", "LLP", "LABS", "HEALTH", "BHD"}


def detect_rail(raw: str) -> str:
    s = (raw or "").strip()
    for rx, label in _RAIL_PATTERNS:
        if rx.search(s):
            return label
    return "Bank"


def clean_tokens(raw: str) -> list[str]:
    s = (raw or "").upper().strip()
    for _ in range(4):
        new = _PREFIXES.sub("", s)
        if new == s:
            break
        s = new
    s = re.sub(r"[^A-Z0-9&.\s'-]", " ", s)
    toks = []
    for t in s.split():
        if re.search(r"\d", t):  # store numbers, refs, dates
            continue
        toks.append(t.strip(".-'"))
    while toks and toks[-1] in _STATES:
        toks.pop()
    return [t for t in toks if t]


def fingerprint(raw: str) -> str:
    """Stable, number-free key used for rules / vector features / entity resolution."""
    return " ".join(clean_tokens(raw))


# Card descriptors end with where the card was used ("... SAN FRANCISCO CA"). Place names say nothing about what was
# bought, but in a small ledger they correlate with whatever happens to be billed from there (most SaaS bills say
# SAN FRANCISCO), so a learned model would book a San Francisco hotel as software. The ML layer reads descriptors
# without them.
_PLACES = sorted((tuple(p.split()) for p in (
    "SAN FRANCISCO", "SOUTH SAN FRANCISCO", "SF", "NEW YORK", "NYC", "NY", "BROOKLYN", "LOS ANGELES", "SAN JOSE",
    "SAN DIEGO", "OAKLAND", "PALO ALTO", "MOUNTAIN VIEW", "MENLO PARK", "SUNNYVALE", "REDWOOD CITY", "SANTA CLARA",
    "SEATTLE", "BELLEVUE", "PORTLAND", "AUSTIN", "DALLAS", "HOUSTON", "DENVER", "BOSTON", "CAMBRIDGE", "CHICAGO",
    "MIAMI", "ATLANTA", "PHILADELPHIA", "PHOENIX", "LAS VEGAS", "SALT LAKE CITY", "NASHVILLE",
    "KUALA LUMPUR", "KL", "PETALING JAYA", "PJ", "SHAH ALAM", "SUBANG JAYA", "CYBERJAYA", "PUTRAJAYA", "KLANG",
    "JOHOR BAHRU", "JB", "PENANG", "GEORGE TOWN", "IPOH", "MELAKA", "MALACCA", "KOTA KINABALU", "KUCHING", "SEREMBAN",
    "SINGAPORE", "SG", "LONDON", "DUBLIN", "TORONTO", "VANCOUVER", "SYDNEY", "MELBOURNE",
)), key=len, reverse=True)


def merchant_core(raw: str) -> str:
    """The fingerprint without place names (city, state), for the learned classifier."""
    toks = clean_tokens(raw)
    out: list[str] = []
    i = 0
    while i < len(toks):
        for p in _PLACES:
            if tuple(toks[i:i + len(p)]) == p:
                i += len(p)
                break
        else:
            out.append(toks[i])
            i += 1
    while out and out[-1] in _STATES:
        out.pop()
    return " ".join(out)


def _trigrams(text: str) -> Counter:
    s = f" {re.sub(r'[^a-z0-9 ]', '', text.lower()).strip()} "
    return Counter(s[i : i + 3] for i in range(max(0, len(s) - 2)))


def entity_similarity(a: str, b: str) -> float:
    """Blended soft-token Jaccard + char-trigram cosine + edit similarity in [0, 1]."""
    ta = [t for t in clean_tokens(a) if t not in _NOISE]
    tb = [t for t in clean_tokens(b) if t not in _NOISE]
    if not ta or not tb:
        return 0.0
    sa, sb = set(ta), set(tb)
    # Soft token match handles singular/plural & minor truncation (e.g. ROBOTIC vs ROBOTICS)
    matched = sum(1 for x in sa if x in sb or any(SequenceMatcher(None, x, y).ratio() >= 0.85 for y in sb))
    union = len(sa) + len(sb) - matched
    jacc = matched / union if union else 0.0
    ca, cb = _trigrams(" ".join(sorted(sa))), _trigrams(" ".join(sorted(sb)))
    dot = sum(v * cb.get(k, 0) for k, v in ca.items())
    na = math.sqrt(sum(v * v for v in ca.values())) or 1.0
    nb = math.sqrt(sum(v * v for v in cb.values())) or 1.0
    cos = dot / (na * nb)
    seq = SequenceMatcher(None, " ".join(sorted(sa)), " ".join(sorted(sb))).ratio()
    return 0.45 * jacc + 0.35 * cos + 0.20 * seq


def party_name(raw: str) -> tuple[str, str | None, str | None]:
    """Return (party_name, network_account_code|None, kind|None)."""
    node = knowledge.lookup_rich(raw)
    if node is not None:
        # The brand (or "" where Kira leaves the party empty: bank fees, interest).
        label = knowledge.party_label(node, raw)
        if label or node.category_hint in ("bank_fees", "interest"):
            return label, node.account_code, node.kind
    hit = (node.canonical_name, node.account_code, node.kind) if node is not None else None
    toks = clean_tokens(raw)
    core = merchant_core(raw).split() or toks
    if core and core[0] == "THE" and len(core) > 1:
        core = core[1:]
    words = [t for t in core if (t not in _NOISE or t in _KEEP_SUFFIX) and t not in ("DEPOSIT", "POSTPAID", "PREPAID")][:4]
    name = " ".join(w.capitalize() if len(w) > 3 or w not in _KEEP_SUFFIX else w for w in words) or raw.strip()[:40]
    name = re.sub(r"\bLlp\b", "LLP", name)
    if hit:
        return name, hit[1], hit[2]
    return name, None, None


def resolve_party(db: Session, raw: str, sign: int = -1, min_score: float = 0.84) -> tuple[Party | None, float, str]:
    """Resolve a noisy raw descriptor against existing ledger Parties using ML entity similarity.

    Returns `(party_or_none, score, method)` where method is 'exact' | 'graph' | 'fuzzy' | 'none'.
    """
    canon_name, _, _ = party_name(raw)
    exact = db.scalar(select(Party).where(Party.name == canon_name)) if canon_name else None
    if exact:
        return exact, 1.0, "exact"

    fp_raw = fingerprint(raw)
    if not fp_raw:
        return None, 0.0, "none"

    best_party: Party | None = None
    best_score = 0.0
    for p in db.scalars(select(Party)).all():
        if not p.name or len(p.name.strip()) < 3:
            continue
        p_fp = fingerprint(p.name)
        if p_fp and p_fp == fp_raw:
            return p, 0.99, "exact"
        score = max(entity_similarity(raw, p.name), entity_similarity(canon_name, p.name))
        # Prefer matching direction (vendor for outflows, customer for inflows) as mild tie-breaker
        if (sign < 0 and p.kind == "vendor") or (sign > 0 and p.kind == "customer"):
            score += 0.02
        if score > best_score:
            best_score = score
            best_party = p

    if best_party is not None and best_score >= min_score:
        return best_party, min(1.0, round(best_score, 3)), "fuzzy"
    return None, 0.0, "none"
