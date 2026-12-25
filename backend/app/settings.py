"""Company-wide settings: who the company is, how its books are kept, and where bills and
invoices land in the ledger.

Each setting is one row of the `settings` table, stored as JSON, so adding a setting never
needs a change to the database. Everything has a default, which is what the books did before
settings existed: invoices go to Accounts Receivable (1100) and Subscription Revenue (4100),
bills to Accounts Payable (2100), and payments in and out through the first bank account (1000).
"""
import json
import re
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Account, Company, Setting, User

MONTHS = "January February March April May June July August September October November December".split()
NEGATIVE_STYLES = ("default", "minus", "parentheses")
PROFILE_FIELDS = ("company_name", "email", "logo", "address_line_1", "address_line_2", "city", "state", "zip_code")
# An uploaded logo is kept inline, so it has to stay small.
MAX_IMAGE_CHARS = 400_000

# Where each kind of posting goes, as Kira' Ledger Integration Settings list them (recorded 2026-11-15):
#   bills     Accounts Payable, Uncategorized Expenses, Fees, Clearing Account, and a Cash Account
#   invoices  Clearing Account, Accounts Receivable, Income, Sales Discounts, Fees, and a Cash Account
# (which document, which role) -> (the category used until someone chooses one: account numbers to try first,
# then the detailed kind to look for), and the kinds of account that make sense there. The numbers cover Kira's
# demo chart and Kira' own; the kind covers any other (an imported chart).
LEDGER_ROLES: dict[tuple[str, str], tuple[tuple[str, ...], str, tuple[str, ...]]] = {
    ("bill", "payable"): (("2100", "21000"), "accounts_payable", ("liability",)),
    ("bill", "expense"): (("6999", "69999"), "uncategorized_expenses", ("expense",)),
    ("bill", "fees"): (("6800", "68300"), "", ("expense",)),
    ("bill", "clearing"): (("23300",), "liability_clearing", ("liability",)),
    ("bill", "cash"): (("1000", "11000"), "bank_accounts", ("asset",)),
    ("invoice", "clearing"): (("11510",), "asset_clearing", ("asset",)),
    ("invoice", "receivable"): (("1100", "12000"), "accounts_receivable", ("asset",)),
    ("invoice", "income"): (("4100", "41000"), "sales_revenue", ("revenue",)),
    ("invoice", "discounts"): (("45000",), "refunds_discounts", ("revenue",)),
    ("invoice", "fees"): (("5100", "53000"), "payment_processing_fees", ("expense",)),
    ("invoice", "cash"): (("1000", "11000"), "bank_accounts", ("asset",)),
}
# Kira moves no money, so these Kira rows are kept but nothing posts through them yet.
PAYMENT_ONLY_ROLES = {("bill", "fees"), ("bill", "clearing"), ("invoice", "clearing"), ("invoice", "fees")}
INVOICE_NUMBER_DEFAULT = "INV-1001"


class SettingRefused(ValueError):
    """A setting that can't be saved as given; the message is safe to show."""


def _read(db: Session, key: str, default):
    row = db.get(Setting, key)
    if not row:
        return default
    try:
        return json.loads(row.value)
    except ValueError:
        return default


def _write(db: Session, key: str, value) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = json.dumps(value)
    else:
        db.add(Setting(key=key, value=json.dumps(value)))


def slug_of(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "company"


# ---------------------------------------------------------------- reading
def fiscal_year_start(db: Session) -> int:
    """The month (1 to 12) the company's financial year begins."""
    month = _read(db, "fiscal_year_start", 1)
    return month if isinstance(month, int) and 1 <= month <= 12 else 1


def fiscal_year_began(day: date, start_month: int) -> date:
    """The first day of the financial year `day` falls in."""
    year = day.year if day.month >= start_month else day.year - 1
    return date(year, start_month, 1)


def _default_account(db: Session, document: str, role: str) -> Account | None:
    codes, detail, kinds = LEDGER_ROLES[(document, role)]
    for code in codes:
        acct = db.scalar(select(Account).where(Account.code == code, Account.active.is_(True)))
        if acct and acct.type in kinds:
            return acct
    if detail:
        found = db.scalar(select(Account).where(Account.detail == detail, Account.active.is_(True)).order_by(Account.code))
        if found:
            return found
    if role == "expense":
        return db.scalar(select(Account).where(Account.subtype == "suspense", Account.type == "expense"))
    if role in ("cash",):
        return db.scalar(select(Account).where(Account.subtype == "bank", Account.active.is_(True)).order_by(Account.code))
    return None


def ledger_account_or_none(db: Session, document: str, role: str) -> Account | None:
    chosen = _read(db, f"{document}_ledger", {}).get(role)
    account = db.get(Account, chosen) if chosen else None
    if account and account.active:
        return account
    return _default_account(db, document, role)


def ledger_account(db: Session, document: str, role: str) -> Account:
    """The account a bill's or invoice's posting uses for `role`: the chosen one, or the default."""
    account = ledger_account_or_none(db, document, role)
    if not account:
        raise SettingRefused(f"No account is set for {document} {role}. Choose one in Settings.")
    return account


def _ledger(db: Session, document: str) -> dict:
    """Each row's category, and Kira' status: Connected once every row has one, else Partially Connected."""
    out = {}
    for (doc, role) in LEDGER_ROLES:
        if doc != document:
            continue
        account = ledger_account_or_none(db, document, role)
        out[f"{role}_id"] = account.id if account else None
    out["connected"] = all(v is not None for v in out.values())
    return out


def invoice_number_start(db: Session) -> str:
    """Kira' Auto-Number Invoices: the starting invoice number ("INV-1001" until someone sets one)."""
    value = _read(db, "invoice_number_start", INVOICE_NUMBER_DEFAULT)
    return value if isinstance(value, str) and value else INVOICE_NUMBER_DEFAULT


def check_invoice_number(value: str) -> str:
    value = (value or "").strip()
    if not 3 <= len(value) <= 24:
        raise SettingRefused("Starting invoice numbers must be 3-24 characters.")
    if not re.search(r"\d", value):
        raise SettingRefused("Starting invoice numbers must include at least 1 number.")
    return value


def next_invoice_number(db: Session, taken) -> str:
    """The next number after the highest one in the same style as the starting number (and never below it)."""
    start = invoice_number_start(db)
    m = re.match(r"^(.*?)(\d+)(\D*)$", start)
    prefix, digits, suffix = (m.group(1), m.group(2), m.group(3)) if m else (start, "1", "")
    pattern = re.compile("^" + re.escape(prefix) + r"(\d+)" + re.escape(suffix) + "$")
    highest = max((int(x.group(1)) for x in (pattern.match(n or "") for n in taken) if x), default=int(digits) - 1)
    n = max(int(digits), highest + 1)
    return f"{prefix}{str(n).zfill(len(digits))}{suffix}"


def _inherited_negative_numbers(slug: str) -> str:
    try:
        from .report_settings import inherited_negative_numbers_for_slug

        return inherited_negative_numbers_for_slug(slug)
    except Exception:
        return "minus"


def read(db: Session, slug: str = "") -> dict:
    """Everything on the Settings pages. `slug` is the business's own (its address, /@slug)."""
    company = db.scalar(select(Company))
    name = company.name if company else ""
    entity = _read(db, "entity", {})
    approver = db.get(User, _read(db, "bill_approver_id", None) or 0)
    profile = _read(db, "invoice_profile", None)
    style = _read(db, "negative_numbers", "default")
    return {
        "entity": {"name": name, "website": entity.get("website", ""), "logo": entity.get("logo", ""), "slug": slug or slug_of(name)},
        "fiscal_year_start": fiscal_year_start(db),
        "negative_numbers": style if style in NEGATIVE_STYLES else "default",
        # Kira' "Use firm default: -436 | (436)": the firm's (or the organization's) format, which "default" follows.
        "inherited_negative_numbers": _inherited_negative_numbers(slug),
        "bill_approver": {"id": approver.id, "name": approver.name, "email": approver.email} if approver else None,
        "invoice_profile": {f: profile.get(f, "") for f in PROFILE_FIELDS} if profile else None,
        "invoice_ledger": _ledger(db, "invoice"),
        "bill_ledger": _ledger(db, "bill"),
        "invoice_number_start": invoice_number_start(db),
        # Kira has no payments provider, so these stay as Kira shows them before verification.
        "business_verified": False,
        "bill_payments_enabled": False,
        "online_payments_enabled": False,
    }


# ---------------------------------------------------------------- writing
def _image(value: str) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    if not re.match(r"^data:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$", value):
        raise SettingRefused("The image must be a PNG, JPEG, GIF or WebP file.")
    if len(value) > MAX_IMAGE_CHARS:
        raise SettingRefused("That image is too large. Use one under 300 KB.")
    return value


# Malaysian states and Federal Territories for the Invoice Profile (also accepts legacy US state codes).
MY_STATES = (
    "Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang",
    "Perak", "Perlis", "Pulau Pinang", "Sabah", "Sarawak", "Selangor",
    "Terengganu", "W.P. Kuala Lumpur", "W.P. Labuan", "W.P. Putrajaya",
)
US_STATES = ("AL AK AS AZ AR AA AE AP CA CO CT DE DC FM FL GA GU HI ID IL IN IA KS KY LA ME MH MD MA MI MN MS MO MT "
             "NE NV NH NJ NM NY NC ND MP OH OK OR PW PA PR RI SC SD TN TX UT VT VI VA WA WV WI WY").split()
ALLOWED_STATES = set(MY_STATES) | set(US_STATES)


def invoice_profile(db: Session) -> dict:
    """The profile invoices are sent from; until one is saved, the company's name and nothing else."""
    stored = _read(db, "invoice_profile", None)
    if stored:
        return {f: stored.get(f, "") for f in PROFILE_FIELDS}
    company = db.scalar(select(Company))
    return {f: "" for f in PROFILE_FIELDS} | {"company_name": company.name if company else ""}


def save_invoice_profile(db: Session, given: dict) -> dict:
    """Kira' Invoice Profile Save: company name and email are required; the address lines, city, a state from
    its list and the zip code are kept as typed; the logo is an inline image."""
    profile = {f: (given.get(f) or "").strip() for f in PROFILE_FIELDS}
    if not profile["company_name"]:
        raise SettingRefused("Enter the company name to show on invoices.")
    if len(profile["company_name"]) > 120:
        raise SettingRefused("The company name is too long.")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", profile["email"]):
        raise SettingRefused("Enter a valid email address.")
    if profile["state"] and profile["state"] not in ALLOWED_STATES:
        raise SettingRefused("Choose a state from the list.")
    if profile["zip_code"] and not re.match(r"^[0-9A-Za-z -]{3,10}$", profile["zip_code"]):
        raise SettingRefused("Enter a valid postcode.")
    profile["logo"] = _image(profile["logo"])
    _write(db, "invoice_profile", profile)
    db.commit()
    return profile


def update(db: Session, changes: dict, slug: str = "") -> dict:
    """Applies the settings given (and only those), then returns all of them."""
    if "entity" in changes:
        given = changes["entity"] or {}
        company = db.scalar(select(Company))
        if "name" in given:
            name = (given["name"] or "").strip()
            if not name:
                raise SettingRefused("Enter the entity's name.")
            if len(name) > 120:
                raise SettingRefused("The entity's name is too long.")
            company.name = name
        stored = _read(db, "entity", {})
        if "website" in given:
            website = (given["website"] or "").strip()
            if website and not re.match(r"^https?://[^\s/]+\.[^\s]+$", website):
                raise SettingRefused("Enter the website as a full address, starting with https://")
            stored["website"] = website
        if "logo" in given:
            stored["logo"] = _image(given["logo"])
        _write(db, "entity", stored)

    if "fiscal_year_start" in changes:
        month = changes["fiscal_year_start"]
        if not isinstance(month, int) or not 1 <= month <= 12:
            raise SettingRefused("The fiscal year starts in a month from 1 (January) to 12 (December).")
        _write(db, "fiscal_year_start", month)

    if "negative_numbers" in changes:
        if changes["negative_numbers"] not in NEGATIVE_STYLES:
            raise SettingRefused("Negative numbers are shown with a minus sign or in parentheses.")
        _write(db, "negative_numbers", changes["negative_numbers"])

    if "bill_approver_id" in changes:
        approver = changes["bill_approver_id"]
        if approver is not None and not db.get(User, approver):
            raise SettingRefused("That person isn't on the team.")
        _write(db, "bill_approver_id", approver)

    if "invoice_profile" in changes:
        given = changes["invoice_profile"]
        if given is None:
            _write(db, "invoice_profile", None)
        else:
            profile = {f: (given.get(f) or "").strip() for f in PROFILE_FIELDS}
            if not profile["company_name"]:
                raise SettingRefused("Enter the company name to show on invoices.")
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", profile["email"]):
                raise SettingRefused("Enter the email address to show on invoices.")
            profile["logo"] = _image(profile["logo"])
            _write(db, "invoice_profile", profile)

    if "invoice_number_start" in changes:
        _write(db, "invoice_number_start", check_invoice_number(changes["invoice_number_start"]))

    for document in ("invoice", "bill"):
        key = f"{document}_ledger"
        if key not in changes:
            continue
        stored = _read(db, key, {})
        for field, account_id in (changes[key] or {}).items():
            role = field.removesuffix("_id")
            if (document, role) not in LEDGER_ROLES:
                continue
            account = db.get(Account, account_id) if account_id else None
            kinds = LEDGER_ROLES[(document, role)][2]
            if not account or not account.active:
                raise SettingRefused("Choose an active category.")
            if account.type not in kinds:
                raise SettingRefused(f"{account.name} can't be used there: choose {' or '.join(kinds)} category.")
            stored[role] = account.id
        _write(db, key, stored)

    db.commit()
    return read(db, slug)
