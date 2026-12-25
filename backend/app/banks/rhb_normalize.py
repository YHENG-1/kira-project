# Copied from Desktop/AD/rhb-aggregator (aggregator/normalize.py), unchanged.
"""Turn raw bank tables (header + rows of strings) into clean transaction records.

Handles both RHB layouts:
  * savings/current: separate Debit / Credit columns (or one Amount column with DR/CR), plus Balance
  * credit card:     one Amount column where plain numbers are charges and "CR" marks payments/refunds
"""

import hashlib
import re
from datetime import date, datetime, timedelta

DATE_WORDS = ("date", "tarikh")
AMOUNT_WORDS = ("debit", "credit", "kredit", "amount", "amaun", "balance", "baki",
                "withdrawal", "deposit", "money in", "money out")

DATE_COL = ("transaction date", "trans date", "txn date", "tarikh transaksi", "date", "tarikh")
DESC_COL = ("description", "keterangan", "details", "particular", "butiran", "merchant",
            "remark", "transaction", "transaksi")
DEBIT_COL = ("debit", "withdrawal", "pengeluaran", "money out")
CREDIT_COL = ("credit", "kredit", "deposit", "simpanan", "money in")
AMOUNT_COL = ("amount", "amaun")
BALANCE_COL = ("balance", "baki")

SKIP_DESC = re.compile(
    r"(opening|closing|beginning|ending|previous|brought forward)\s+balance|balance\s*[bc]/?f|"
    r"baki\s+(awal|akhir|dibawa)|total\s+(debit|credit)",
    re.I,
)

_DATE_PATTERNS = [
    (re.compile(r"\d{4}-\d{2}-\d{2}"), ("%Y-%m-%d",)),
    (re.compile(r"\b20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b"), ("%Y%m%d",)),
    (re.compile(r"\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}"), ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y")),
    (re.compile(r"\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2}\b"), ("%d/%m/%y", "%d-%m-%y", "%d.%m.%y")),
    (re.compile(r"\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-,]+\d{4}"), ("%d %b %Y", "%d %B %Y")),
    (re.compile(r"\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-]\d{2}\b"), ("%d %b %y", "%d %B %y")),
    (re.compile(r"[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}"), ("%b %d %Y", "%B %d %Y")),
    (re.compile(r"\d{1,2}[\s\-][A-Za-z]{3}\b"), ("%d %b",)),   # credit card: "01 NOV" (no year)
]


def parse_date(text, today=None):
    """Return an ISO date string (YYYY-MM-DD) or None."""
    if not text:
        return None
    today = today or date.today()
    t = re.sub(r"\s+", " ", str(text)).strip()
    low = t.lower()
    if low in ("today", "hari ini"):
        return today.isoformat()
    if low in ("yesterday", "semalam"):
        return (today - timedelta(days=1)).isoformat()
    for pattern, formats in _DATE_PATTERNS:
        m = pattern.search(t)
        if not m:
            continue
        token = m.group()
        named_month = "%b" in formats[0] or "%B" in formats[0]
        if named_month:
            token = re.sub(r"\s+", " ", re.sub(r"[\-,]", " ", token)).strip().title()
        for fmt in formats:
            year_less = fmt == "%d %b"
            try:
                if year_less:   # no year: assume the most recent occurrence
                    d = datetime.strptime(f"{token} {today.year}", "%d %b %Y").date()
                    if d > today:
                        d = d.replace(year=today.year - 1)
                else:
                    d = datetime.strptime(token, fmt).date()
            except ValueError:
                continue
            return d.isoformat()
    return None


def parse_amount(text):
    """'1,234.50' / '-12.00' / '12.00 DR' / 'RM 5.00 CR' -> (value, sign).

    sign is -1 (explicit debit), +1 (explicit credit) or 0 (no marker).
    """
    if text is None:
        return None, 0
    t = str(text).upper().replace("\u2212", "-").replace("\u2013", "-")
    t = t.replace("RM", "").replace("MYR", "").replace(",", "").strip()
    m = re.search(r"\d+(?:\.\d+)?", t)
    if not m:
        return None, 0
    value = float(m.group())
    if t.startswith("-") or t.startswith("(") or t.endswith("-") or re.search(r"\bDR\b|DR$", t):
        return value, -1
    if t.startswith("+") or re.search(r"\bCR\b|CR$", t):
        return value, 1
    return value, 0


def find_col(header, words, exclude=()):
    low = [h.lower() for h in header]
    for w in words:                      # priority order: earlier words win
        for i, h in enumerate(low):
            if i not in exclude and w in h:
                return i
    return None


def split_header(table):
    """Find the header row in the first few rows, or synthesize one for headerless tables.
    Requires at least one non-empty data row so empty loading tables are ignored."""
    if not table:
        return None, None
    for i, row in enumerate(table[:3]):
        low = " ".join(row).lower()
        if any(w in low for w in DATE_WORDS) and any(w in low for w in AMOUNT_WORDS):
            data_rows = [r for r in table[i + 1:] if any(c.strip() for c in r)]
            return (row, data_rows) if data_rows else (None, None)
    # Headerless table fallback: check if rows look like [date, ..., amount, ...]
    sample = [r for r in table[:5] if len(r) >= 2]
    if sample and sum(1 for r in sample if parse_date(r[0]) and any(parse_amount(c)[0] is not None for c in r[1:])) >= min(1, len(sample)):
        ncols = max(len(r) for r in sample)
        if ncols == 3:
            return ["Date", "Description", "Amount"], table
        if ncols >= 4:
            return ["Date", "Description", "Amount", "Balance"] + [f"Col{i}" for i in range(5, ncols + 1)], table
    return None, None


_JSON_DATE_KEYS = ("trxdate", "txndate", "transactiondate", "postingdate", "postdate", "valuedate",
                   "effectivedate", "date", "tarikh", "timestamp", "createdat")
_JSON_DESC_KEYS = ("trxdescription", "txndescription", "transactiondescription", "description",
                   "sendername", "recipientref", "recipientreference", "otherpaymentdetails", "ref1",
                   "narrative", "particulars", "merchantname", "merchant", "remarks", "remark",
                   "details", "butiran", "keterangan")
_JSON_AMT_KEYS = ("trxamount", "txnamount", "transactionamount", "billedamount", "localamount",
                  "amount", "amaun")
_JSON_DEBIT_KEYS = ("debitamount", "debit", "withdrawal", "moneyout")
_JSON_CREDIT_KEYS = ("creditamount", "credit", "deposit", "moneyin")
_JSON_BAL_KEYS = ("runningbalance", "balance", "ledgerbalance", "endingbalance", "baki")
_JSON_IND_KEYS = ("drcr", "debitcredit", "creditdebitindicator", "indicator", "trxtype", "direction", "sign")


def _match_key(d, candidates):
    low_map = {k.lower().replace("_", "").replace("-", ""): k for k in d}
    for cand in candidates:
        for norm_k, orig_k in low_map.items():
            if cand.lower() in norm_k and d[orig_k] not in (None, "", [], {}):
                return d[orig_k]
    return None


def _scalar_str(v):
    if isinstance(v, dict):
        # e.g. {"amount": 50.0, "currency": "MYR"}
        for sub in ("amount", "value", "val", "text", "description"):
            if sub in v and v[sub] not in (None, ""):
                return str(v[sub])
        return " ".join(str(x) for x in v.values() if not isinstance(x, (dict, list)))
    if isinstance(v, list):
        return " ".join(_scalar_str(x) for x in v if x)
    return "" if v is None else str(v)


def json_to_tables(payload):
    """Extract transaction tables from an arbitrary RHB JSON API response."""
    tables = []

    def walk(node):
        if isinstance(node, list) and node and all(isinstance(x, dict) for x in node):
            rows = []
            for item in node:
                dt = _scalar_str(_match_key(item, _JSON_DATE_KEYS))
                if not parse_date(dt):
                    continue
                desc_parts = []
                for k in _JSON_DESC_KEYS:
                    val = _match_key(item, (k,))
                    s = _scalar_str(val).strip()
                    if s and s not in desc_parts:
                        desc_parts.append(s)
                desc = " - ".join(desc_parts)
                amt = _scalar_str(_match_key(item, _JSON_AMT_KEYS))
                debit = _scalar_str(_match_key(item, _JSON_DEBIT_KEYS))
                credit = _scalar_str(_match_key(item, _JSON_CREDIT_KEYS))
                bal = _scalar_str(_match_key(item, _JSON_BAL_KEYS))
                ind = _scalar_str(_match_key(item, _JSON_IND_KEYS)).upper()
                if amt and not debit and not credit:
                    if ind in ("D", "DR", "DEBIT", "OUT", "OUTGOING", "WITHDRAWAL"):
                        amt = f"{amt} DR"
                    elif ind in ("C", "CR", "CREDIT", "IN", "INCOMING", "DEPOSIT"):
                        amt = f"{amt} CR"
                if (amt or debit or credit) and (desc or dt):
                    rows.append([dt, desc or "Transaction", debit, credit, amt, bal])
            if rows:
                tables.append([["Date", "Description", "Debit", "Credit", "Amount", "Balance"]] + rows)
        elif isinstance(node, dict):
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk(payload)
    return tables


def normalise_rows(header, rows, account_type="savings", today=None):
    """Map raw rows to records: date, raw_date, description, amount (+in / -out), balance, raw."""
    used = set()

    def pick(words):
        i = find_col(header, words, used)
        if i is not None:
            used.add(i)
        return i

    i_date = pick(DATE_COL)
    i_bal = pick(BALANCE_COL)
    i_debit = pick(DEBIT_COL)
    i_credit = pick(CREDIT_COL)
    i_amount = pick(AMOUNT_COL)
    i_desc = pick(DESC_COL)
    is_card = account_type == "credit_card"

    out = []
    for r in rows:
        cell = lambda i: r[i] if i is not None and i < len(r) else ""

        debit, _ = parse_amount(cell(i_debit)) if i_debit is not None else (None, 0)
        credit, _ = parse_amount(cell(i_credit)) if i_credit is not None else (None, 0)
        if debit is not None or credit is not None:
            amount = (credit or 0) - abs(debit or 0)
        else:
            value, sign = parse_amount(cell(i_amount))
            if value is None:
                amount = None
            else:
                if sign == 0:   # cards list charges as plain numbers; savings default to inflow
                    sign = -1 if is_card else 1
                amount = sign * value

        if i_desc is not None:
            desc = cell(i_desc)
        else:   # no description column: join the non-numeric cells that are not the date
            desc = " ".join(c for j, c in enumerate(r)
                            if j not in used and c and parse_amount(c)[0] is None)
        desc = re.sub(r"\s+", " ", desc).strip()

        raw_date = cell(i_date)
        iso = parse_date(raw_date, today)
        if amount is None or (iso is None and not desc) or SKIP_DESC.search(desc):
            continue
        balance, bsign = parse_amount(cell(i_bal))
        if balance is not None and bsign == -1:
            balance = -balance

        out.append({
            "date": iso,
            "raw_date": raw_date,
            "description": desc,
            "amount": round(amount, 2),
            "balance": balance,
            "raw": dict(zip(header, r)),
        })
    return out


def assign_hashes(account_name, records):
    """Stable de-duplication key. The occurrence counter keeps genuinely identical
    transactions (e.g. two RM5.00 coffees on the same day, no balance) distinct."""
    seen = {}
    for rec in records:
        key = (rec["date"] or rec["raw_date"], rec["description"].upper(), rec["amount"], rec["balance"])
        seen[key] = seen.get(key, 0) + 1
        payload = "|".join(map(str, (account_name,) + key + (seen[key],)))
        rec["hash"] = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return records
