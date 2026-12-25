"""Products & Services and Discounts, after Kira (recorded 2026-11-14 in the user's account).

Items: Item Details (picture, Name, Grouping, Description, Active), "I purchase this", Basic or Use Variants; each
variant has a name, SKU, sell price with Income Category / Default Department / Default Location, and (when
purchased) a buy price with Expense Category / Department / Location. Groups: icon, name, colour, description.
Discounts: Name, Amount as % or $, Description, Sales & Discount Category, Active.

Revenue, Top Sellers, Top Discounts and Latest Transactions come from posted invoices (approved, sent or paid):
an invoice line belongs to an item when its item name is the item's name or one of its variant names, and an
invoice's discount belongs to a discount when its discount label is the discount's name.
"""
from __future__ import annotations

import json
import re
import threading
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import utcnow
from .ledger import dollars
from .models import Account, CatalogDiscount, CatalogGroup, CatalogItem, CatalogVariant, Dimension, Document, Invoice, User

POSTED = ("approved", "sent", "paid")
# Kira' New Group icon picker, in its order.
GROUP_ICONS = ("package", "shopping-bag", "ticket", "shopping-cart", "credit-card", "cloud", "laptop", "tool", "users",
               "globe", "camera", "gift", "music", "coins")
MAX_IMAGE_CHARS = 300_000
MAX_ATTACHMENT_BYTES = 10_000_000
# Two first requests at once (the list and the invoice page's product picker) each found an empty catalog and both
# seeded it; one at a time, the second finds the first one's rows.
_SEED_LOCK = threading.Lock()


class CatalogRefused(ValueError):
    """A change the catalog won't take; the message says why."""


# ---------------------------------------------------------------- helpers
def _cents(value: Any) -> int:
    if value in (None, ""):
        return 0
    try:
        amount = float(str(value).replace("$", "").replace(",", ""))
    except ValueError:
        raise CatalogRefused("Enter the price as a number.") from None
    if amount < 0:
        raise CatalogRefused("A price can't be negative.")
    return round(amount * 100)


def _image(value: str) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    if not re.match(r"^data:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$", value):
        raise CatalogRefused("The image must be a PNG, JPEG, GIF or WebP file.")
    if len(value) > MAX_IMAGE_CHARS:
        raise CatalogRefused("That image is too large. Use one under 200 KB.")
    return value


def _log(row, by: str, text: str) -> None:
    events = json.loads(row.activity or "[]")
    events.append({"by": by, "at": utcnow().isoformat(), "text": text})
    row.activity = json.dumps(events)


def _account(db: Session, account_id: Any, kinds: tuple[str, ...]) -> int | None:
    if account_id in (None, "", 0):
        return None
    acct = db.get(Account, int(account_id))
    if not acct or acct.type not in kinds:
        raise CatalogRefused("Choose a category from the list.")
    return acct.id


def _dimension(db: Session, dim_id: Any, kind: str) -> int | None:
    if dim_id in (None, "", 0):
        return None
    dim = db.get(Dimension, int(dim_id))
    if not dim or dim.kind != kind:
        raise CatalogRefused(f"Choose a {kind} from the list.")
    return dim.id


def default_income_account(db: Session) -> int | None:
    from . import settings
    led = settings._ledger(db, "invoice")
    if led.get("income_id"):
        return led["income_id"]
    acct = db.scalar(select(Account).where(Account.type == "revenue", Account.active.is_(True)).order_by(Account.code))
    return acct.id if acct else None


def default_discount_account(db: Session) -> int | None:
    """Kira pre-fills "Refunds and Discounts"; Kira picks a revenue category named for discounts or refunds."""
    for acct in db.scalars(select(Account).where(Account.type == "revenue", Account.active.is_(True)).order_by(Account.code)):
        if re.search(r"discount|refund", acct.name, re.I):
            return acct.id
    return default_income_account(db)


def _posted_invoices(db: Session) -> list[Invoice]:
    return list(db.scalars(select(Invoice).where(Invoice.status.in_(POSTED)).order_by(Invoice.issue_date.desc(), Invoice.id.desc())))


def _lines(inv: Invoice) -> list[dict]:
    try:
        return json.loads(inv.lines or "[]")
    except ValueError:
        return []


def _line_net(line: dict) -> float:
    # Kira keeps invoice lines in cents (gross_cents, discount_cents); older lines carry dollars.
    if line.get("gross_cents") is not None:
        return round((int(line.get("gross_cents") or 0) - int(line.get("discount_cents") or 0)) / 100, 2)
    if line.get("amount") is not None:
        gross = float(line.get("amount") or 0)
    else:
        gross = float(line.get("qty") or 0) * float(line.get("unit_price") or 0)
    return round(gross - float(line.get("discount") or 0), 2)


def _names_of(item: CatalogItem, variants: list[CatalogVariant]) -> set[str]:
    names = {item.name.strip().lower()}
    for v in variants:
        if v.name.strip():
            names.add(v.name.strip().lower())
            names.add(f"{item.name} - {v.name}".strip().lower())
    return names


# ---------------------------------------------------------------- seed (the catalog Kira used to keep in memory)
def seed(db: Session) -> None:
    """Moves the three demo products and two demo discounts into the database once."""
    if db.scalar(select(func.count(CatalogItem.id))) or db.scalar(select(func.count(CatalogDiscount.id))):
        return
    with _SEED_LOCK:
        db.rollback()  # see what another request may have committed while this one waited
        if db.scalar(select(func.count(CatalogItem.id))) or db.scalar(select(func.count(CatalogDiscount.id))):
            return
        _seed(db)


def _seed(db: Session) -> None:
    owner = db.scalar(select(User).where(User.role == "admin").order_by(User.id)) or db.scalar(select(User).order_by(User.id))
    by = owner.name if owner else "Kira"
    income = default_income_account(db)
    groups: dict[str, CatalogGroup] = {}
    for gname, desc in (("Subscriptions", "Recurring licences"), ("Usage & Metering", "Billed on use"), ("Professional Services", "One-off services")):
        g = CatalogGroup(name=gname, description=desc)
        db.add(g)
        groups[gname] = g
    db.flush()
    for name, sku, gname, price in (
        ("Enterprise Autonomous Robotics License", "ENT-ROB-01", "Subscriptions", 15000),
        ("Cloud Fleet Telemetry & AI API", "CLD-TEL-02", "Usage & Metering", 2500),
        ("On-Site Fleet Integration & Calibration", "PRO-SRV-03", "Professional Services", 8500),
    ):
        item = CatalogItem(name=name, group_id=groups[gname].id, created_by=by)
        _log(item, by, "Created item")
        db.add(item)
        db.flush()
        db.add(CatalogVariant(item_id=item.id, sku=sku, sell_price_cents=price * 100, income_account_id=income))
    disc_acct = default_discount_account(db)
    for name, kind, pct, amt in (("Annual Prepay Commitment (15% Off)", "percentage", 15.0, 0), ("Design Partner Launch Credit", "fixed", 0.0, 150000)):
        d = CatalogDiscount(name=name, kind=kind, percent=pct, amount_cents=amt, category_id=disc_acct, created_by=by)
        _log(d, by, "Created discount")
        db.add(d)
    db.commit()


# ---------------------------------------------------------------- reading
def _variant_out(db: Session, v: CatalogVariant, accts: dict[int, Account], dims: dict[int, Dimension]) -> dict:
    name = lambda m, i: (m[i].name if i in m else "")  # noqa: E731
    return {
        "id": v.id, "name": v.name, "sku": v.sku,
        "sell_price": dollars(v.sell_price_cents), "buy_price": dollars(v.buy_price_cents),
        "income_account_id": v.income_account_id, "income_account_name": name(accts, v.income_account_id),
        "sell_department_id": v.sell_department_id, "sell_department_name": name(dims, v.sell_department_id),
        "sell_location_id": v.sell_location_id, "sell_location_name": name(dims, v.sell_location_id),
        "expense_account_id": v.expense_account_id, "expense_account_name": name(accts, v.expense_account_id),
        "buy_department_id": v.buy_department_id, "buy_department_name": name(dims, v.buy_department_id),
        "buy_location_id": v.buy_location_id, "buy_location_name": name(dims, v.buy_location_id),
    }


def _sales(db: Session, items: list[CatalogItem], variants: dict[int, list[CatalogVariant]]) -> dict[int, list[dict]]:
    """Each item's invoice lines, newest first."""
    names = {it.id: _names_of(it, variants.get(it.id, [])) for it in items}
    out: dict[int, list[dict]] = {it.id: [] for it in items}
    for inv in _posted_invoices(db):
        for line in _lines(inv):
            # A line picked from the catalog carries the item's id; older or typed lines are matched by name.
            pid = line.get("product_id")
            if pid is not None:
                hit = pid if pid in out else None
            else:
                key = str(line.get("item") or "").strip().lower()
                hit = next((item_id for item_id, ns in names.items() if key and key in ns), None)
            if hit is not None:
                out[hit].append({
                    "invoice_id": inv.id, "number": inv.number, "date": inv.issue_date.isoformat(),
                    "customer": inv.party.name if inv.party else "", "amount": _line_net(line),
                })
    return out


def item_out(db: Session, item: CatalogItem, variants: list[CatalogVariant], sales: list[dict], accts, dims, groups) -> dict:
    first = variants[0] if variants else None
    group = groups.get(item.group_id)
    return {
        "id": item.id, "name": item.name, "description": item.description, "image": item.image,
        "group_id": item.group_id, "group_name": group.name if group else "",
        "active": item.active, "purchases": item.purchases, "variants_mode": item.variants_mode,
        "created_by": item.created_by, "created_at": item.created_at.isoformat(), "updated_at": item.updated_at.isoformat(),
        "sku": first.sku if first else "", "sell_price": dollars(first.sell_price_cents) if first else 0.0,
        "variant_count": len(variants),
        "variants": [_variant_out(db, v, accts, dims) for v in variants],
        "revenue": round(sum(s["amount"] for s in sales), 2), "sales_count": len(sales),
        "latest_transactions": sales[:5],
        "activity": json.loads(item.activity or "[]"),
        "attachments": attachments(db, "item", item.id),
    }


def _maps(db: Session):
    accts = {a.id: a for a in db.scalars(select(Account))}
    dims = {d.id: d for d in db.scalars(select(Dimension))}
    groups = {g.id: g for g in db.scalars(select(CatalogGroup))}
    return accts, dims, groups


def list_items(db: Session) -> list[dict]:
    seed(db)
    accts, dims, groups = _maps(db)
    items = list(db.scalars(select(CatalogItem).order_by(CatalogItem.name)))
    variants: dict[int, list[CatalogVariant]] = {}
    for v in db.scalars(select(CatalogVariant).order_by(CatalogVariant.item_id, CatalogVariant.position, CatalogVariant.id)):
        variants.setdefault(v.item_id, []).append(v)
    sales = _sales(db, items, variants)
    return [item_out(db, it, variants.get(it.id, []), sales[it.id], accts, dims, groups) for it in items]


def get_item(db: Session, item_id: int) -> dict:
    for it in list_items(db):
        if it["id"] == item_id:
            return it
    raise CatalogRefused("That item doesn't exist.")


def list_groups(db: Session) -> list[dict]:
    seed(db)
    counts = dict(db.execute(select(CatalogItem.group_id, func.count(CatalogItem.id)).group_by(CatalogItem.group_id)).all())
    return [{"id": g.id, "name": g.name, "description": g.description, "icon": g.icon, "color": g.color, "item_count": counts.get(g.id, 0)}
            for g in db.scalars(select(CatalogGroup).order_by(CatalogGroup.name))]


def catalog_summary(db: Session, today: date) -> dict:
    """Kira' three cards: Revenue (this month), Top Sellers (all time, five), Active Products."""
    items = list_items(db)
    month = today.strftime("%Y-%m")
    # month revenue needs every sale, not just the latest five
    rows = list(db.scalars(select(CatalogItem)))
    variants: dict[int, list[CatalogVariant]] = {}
    for v in db.scalars(select(CatalogVariant)):
        variants.setdefault(v.item_id, []).append(v)
    all_sales = _sales(db, rows, variants)
    month_rev = round(sum(s["amount"] for lst in all_sales.values() for s in lst if s["date"].startswith(month)), 2)
    top = sorted(({"id": it["id"], "name": it["name"], "amount": it["revenue"]} for it in items if it["revenue"] > 0), key=lambda x: -x["amount"])[:5]
    active = [it for it in items if it["active"]]
    return {
        "revenue_period": today.strftime("%B %Y"), "revenue": month_rev, "top_sellers": top,
        "active_count": len(active), "group_count": len({it["group_id"] for it in active if it["group_id"]}),
        "total_count": len(items), "inactive_count": len(items) - len(active),
    }


# ---------------------------------------------------------------- writing items and groups
def _apply_variant(db: Session, v: CatalogVariant, given: dict, purchases: bool) -> None:
    v.name = (given.get("name") or "").strip()[:160]
    v.sku = (given.get("sku") or "").strip()[:80]
    v.sell_price_cents = _cents(given.get("sell_price"))
    v.income_account_id = _account(db, given.get("income_account_id"), ("revenue",))
    v.sell_department_id = _dimension(db, given.get("sell_department_id"), "department")
    v.sell_location_id = _dimension(db, given.get("sell_location_id"), "location")
    if purchases:
        v.buy_price_cents = _cents(given.get("buy_price"))
        v.expense_account_id = _account(db, given.get("expense_account_id"), ("expense", "asset"))
        v.buy_department_id = _dimension(db, given.get("buy_department_id"), "department")
        v.buy_location_id = _dimension(db, given.get("buy_location_id"), "location")
    else:
        v.buy_price_cents, v.expense_account_id, v.buy_department_id, v.buy_location_id = 0, None, None, None


def save_item(db: Session, given: dict, by: str, item_id: int | None = None) -> dict:
    seed(db)
    name = (given.get("name") or "").strip()
    if not name:
        raise CatalogRefused("Enter the item's name.")
    if len(name) > 160:
        raise CatalogRefused("The item's name is too long.")
    group_id = given.get("group_id") or None
    if group_id and not db.get(CatalogGroup, int(group_id)):
        raise CatalogRefused("Choose a group from the list.")
    clash = db.scalar(select(CatalogItem).where(func.lower(CatalogItem.name) == name.lower()))
    if clash and clash.id != item_id:
        raise CatalogRefused("An item with that name already exists.")
    variants_mode = bool(given.get("variants_mode"))
    rows = given.get("variants") or [{}]
    if variants_mode and any(not (r.get("name") or "").strip() for r in rows):
        raise CatalogRefused("Give every variant a name.")
    if item_id is None:
        item = CatalogItem(created_by=by)
        db.add(item)
        verb = "Created item"
    else:
        item = db.get(CatalogItem, item_id)
        if not item:
            raise CatalogRefused("That item doesn't exist.")
        verb = "Updated item"
    item.name = name
    item.description = (given.get("description") or "").strip()[:2000]
    item.group_id = int(group_id) if group_id else None
    item.image = _image(given.get("image") or "")
    item.active = bool(given.get("active", True))
    item.purchases = bool(given.get("purchases"))
    item.variants_mode = variants_mode
    item.updated_at = utcnow()
    _log(item, by, verb)
    db.flush()
    existing = list(db.scalars(select(CatalogVariant).where(CatalogVariant.item_id == item.id).order_by(CatalogVariant.position, CatalogVariant.id)))
    keep = rows if variants_mode else rows[:1]
    for pos, row in enumerate(keep):
        v = existing[pos] if pos < len(existing) else CatalogVariant(item_id=item.id)
        v.position = pos
        _apply_variant(db, v, row if variants_mode else {**row, "name": ""}, item.purchases)
        db.add(v)
    for extra in existing[len(keep):]:
        db.delete(extra)
    db.commit()
    return get_item(db, item.id)


def save_group(db: Session, given: dict) -> dict:
    seed(db)
    name = (given.get("name") or "").strip()
    if not name:
        raise CatalogRefused("Enter the group's name.")
    if db.scalar(select(CatalogGroup).where(func.lower(CatalogGroup.name) == name.lower())):
        raise CatalogRefused("A group with that name already exists.")
    icon = given.get("icon") or "package"
    color = given.get("color") or "#6c7fa6"
    if icon not in GROUP_ICONS:
        raise CatalogRefused("Choose an icon from the list.")
    if not re.match(r"^#[0-9a-fA-F]{6}$", color):
        raise CatalogRefused("Choose a colour from the list.")
    g = CatalogGroup(name=name[:120], description=(given.get("description") or "").strip()[:500], icon=icon, color=color)
    db.add(g)
    db.commit()
    return next(x for x in list_groups(db) if x["id"] == g.id)


# ---------------------------------------------------------------- discounts
def _discount_uses(db: Session) -> dict[str, list[dict]]:
    uses: dict[str, list[dict]] = {}
    for inv in _posted_invoices(db):
        label = (inv.discount_label or "").strip().lower()
        if label and (inv.discount_cents or 0):
            uses.setdefault(label, []).append({"invoice_id": inv.id, "number": inv.number, "date": inv.issue_date.isoformat(),
                                               "customer": inv.party.name if inv.party else "", "amount": dollars(inv.discount_cents)})
        for line in _lines(inv):
            ll = str(line.get("discount_label") or "").strip().lower()
            line_disc = (int(line.get("discount_cents") or 0) / 100) if line.get("discount_cents") is not None else float(line.get("discount") or 0)
            if ll and line_disc:
                uses.setdefault(ll, []).append({"invoice_id": inv.id, "number": inv.number, "date": inv.issue_date.isoformat(),
                                                "customer": inv.party.name if inv.party else "", "amount": round(line_disc, 2)})
    return uses


def discount_out(db: Session, d: CatalogDiscount, accts: dict[int, Account], uses: list[dict]) -> dict:
    cat = accts.get(d.category_id)
    return {
        "id": d.id, "name": d.name, "description": d.description, "kind": d.kind,
        "percent": d.percent, "amount": dollars(d.amount_cents),
        "rate_label": f"{d.percent:g}%" if d.kind == "percentage" else f"-RM {dollars(d.amount_cents):,.2f}",
        "category_id": d.category_id, "category_name": cat.name if cat else "",
        "image": d.image, "active": d.active, "created_by": d.created_by,
        "created_at": d.created_at.isoformat(), "updated_at": d.updated_at.isoformat(),
        "total_discounted": round(sum(u["amount"] for u in uses), 2), "uses": len(uses),
        "latest_transactions": uses[:5], "activity": json.loads(d.activity or "[]"),
        "attachments": attachments(db, "discount", d.id),
    }


def list_discounts(db: Session) -> list[dict]:
    seed(db)
    accts = {a.id: a for a in db.scalars(select(Account))}
    uses = _discount_uses(db)
    return [discount_out(db, d, accts, uses.get(d.name.strip().lower(), [])) for d in db.scalars(select(CatalogDiscount).order_by(CatalogDiscount.name))]


def get_discount(db: Session, discount_id: int) -> dict:
    for d in list_discounts(db):
        if d["id"] == discount_id:
            return d
    raise CatalogRefused("That discount doesn't exist.")


def discount_summary(db: Session) -> dict:
    rows = list_discounts(db)
    top = sorted(({"id": d["id"], "name": d["name"], "amount": d["total_discounted"]} for d in rows if d["total_discounted"] > 0), key=lambda x: -x["amount"])[:5]
    active = [d for d in rows if d["active"]]
    return {"top_discounts": top, "active_count": len(active), "total_count": len(rows), "inactive_count": len(rows) - len(active)}


def save_discount(db: Session, given: dict, by: str, discount_id: int | None = None) -> dict:
    seed(db)
    name = (given.get("name") or "").strip()
    if not name:
        raise CatalogRefused("Enter the discount's name.")
    clash = db.scalar(select(CatalogDiscount).where(func.lower(CatalogDiscount.name) == name.lower()))
    if clash and clash.id != discount_id:
        raise CatalogRefused("A discount with that name already exists.")
    kind = given.get("kind") or "percentage"
    if kind not in ("percentage", "fixed"):
        raise CatalogRefused("A discount is a percentage or a fixed amount.")
    if discount_id is None:
        d = CatalogDiscount(created_by=by)
        db.add(d)
        verb = "Created discount"
    else:
        d = db.get(CatalogDiscount, discount_id)
        if not d:
            raise CatalogRefused("That discount doesn't exist.")
        verb = "Updated discount"
    d.name = name[:160]
    d.description = (given.get("description") or "").strip()[:2000]
    d.kind = kind
    if kind == "percentage":
        try:
            pct = float(given.get("percent") or 0)
        except (TypeError, ValueError):
            raise CatalogRefused("Enter the percentage as a number.") from None
        if not 0 < pct <= 100:
            raise CatalogRefused("A percentage discount is more than 0% and at most 100%.")
        d.percent, d.amount_cents = pct, 0
    else:
        cents = _cents(given.get("amount"))
        if cents <= 0:
            raise CatalogRefused("A fixed discount is more than RM 0.00.")
        d.percent, d.amount_cents = 0.0, cents
    d.category_id = _account(db, given.get("category_id"), ("revenue", "expense")) or default_discount_account(db)
    d.image = _image(given.get("image") or "")
    d.active = bool(given.get("active", True))
    d.updated_at = utcnow()
    _log(d, by, verb)
    db.commit()
    return get_discount(db, d.id)


# ---------------------------------------------------------------- attachments
def _owner(db: Session, kind: str, obj_id: int):
    model = {"item": CatalogItem, "discount": CatalogDiscount}.get(kind)
    row = db.get(model, obj_id) if model else None
    if row is None:
        raise CatalogRefused("That item doesn't exist." if kind == "item" else "That discount doesn't exist.")
    return row


def _owner_column(kind: str):
    return Document.catalog_item_id if kind == "item" else Document.catalog_discount_id


def attachments(db: Session, kind: str, obj_id: int) -> list[dict]:
    """The files on an item or discount's Attachments card, oldest first. They're downloaded from the Vault."""
    docs = db.scalars(select(Document).where(_owner_column(kind) == obj_id).order_by(Document.uploaded_at, Document.id))
    return [{"id": d.id, "filename": d.filename, "size": d.size, "uploaded_by": d.uploaded_by,
             "uploaded_at": d.uploaded_at.isoformat() if d.uploaded_at else ""} for d in docs]


def attach(db: Session, kind: str, obj_id: int, filename: str, data: bytes, by: str) -> list[dict]:
    """Kira' Attachments card takes any file ("Browse or Drag & Drop"); Kira keeps it in the Vault, linked here."""
    row = _owner(db, kind, obj_id)
    filename = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()[:200] or "document"
    if not data:
        raise CatalogRefused("That file is empty.")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise CatalogRefused("That file is over 10 MB.")
    doc = Document(filename=filename, content=data, size=len(data), uploaded_by=by, uploaded_at=utcnow(),
                   kind="document", status="stored")
    if kind == "item":
        doc.catalog_item_id = row.id
    else:
        doc.catalog_discount_id = row.id
    db.add(doc)
    _log(row, by, f"Attached {filename}")
    db.commit()
    return attachments(db, kind, row.id)


def remove_attachment(db: Session, kind: str, obj_id: int, document_id: int, by: str) -> list[dict]:
    row = _owner(db, kind, obj_id)
    doc = db.get(Document, document_id)
    if doc is None or (doc.catalog_item_id if kind == "item" else doc.catalog_discount_id) != row.id:
        raise CatalogRefused("That file isn't attached here.")
    name = doc.filename
    db.delete(doc)
    _log(row, by, f"Removed {name}")
    db.commit()
    return attachments(db, kind, row.id)


# ---------------------------------------------------------------- the shapes the invoice page already reads
def legacy_products(db: Session) -> list[dict]:
    out = []
    for it in list_items(db):
        if not it["active"]:
            continue
        v = it["variants"][0] if it["variants"] else {}
        out.append({
            "id": it["id"], "name": it["name"], "sku": it["sku"], "group": it["group_name"], "type": "Service",
            "price": it["sell_price"], "unitPrice": it["sell_price"], "billing_period": "One-time",
            "category_id": v.get("income_account_id"), "category_name": v.get("income_account_name", ""),
            "incomeCategory": v.get("income_account_name", ""), "status": "active",
        })
    return out


def legacy_discounts(db: Session) -> list[dict]:
    return [{
        "id": d["id"], "name": d["name"], "source": d["created_by"], "type": "Percentage" if d["kind"] == "percentage" else "Fixed Amount",
        "discountType": d["kind"], "status": "active" if d["active"] else "inactive",
        "rate": d["percent"] if d["kind"] == "percentage" else d["amount"],
    } for d in list_discounts(db) if d["active"]]
