"""Products & Services and Discounts (Kira' catalog): items with variants, groups, discounts, and their cards."""
from __future__ import annotations

import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import catalog
from .common import db_of, given, request_of


@strawberry.type
class CatalogSale:
    invoice_id: int
    number: str
    date: str
    customer: str
    amount: float


@strawberry.type
class CatalogActivity:
    by: str
    at: str
    text: str


@strawberry.type
class CatalogAttachment:
    id: int
    filename: str
    size: int
    uploaded_by: str
    uploaded_at: str


@strawberry.type
class CatalogVariant:
    id: int
    name: str
    sku: str
    sell_price: float
    buy_price: float
    income_account_id: int | None
    income_account_name: str
    sell_department_id: int | None
    sell_department_name: str
    sell_location_id: int | None
    sell_location_name: str
    expense_account_id: int | None
    expense_account_name: str
    buy_department_id: int | None
    buy_department_name: str
    buy_location_id: int | None
    buy_location_name: str


@strawberry.type
class CatalogItem:
    id: int
    name: str
    description: str
    image: str
    group_id: int | None
    group_name: str
    active: bool
    purchases: bool
    variants_mode: bool
    created_by: str
    created_at: str
    updated_at: str
    sku: str
    sell_price: float
    variant_count: int
    variants: list[CatalogVariant]
    revenue: float
    sales_count: int
    latest_transactions: list[CatalogSale]
    activity: list[CatalogActivity]
    attachments: list[CatalogAttachment]


@strawberry.type
class CatalogGroup:
    id: int
    name: str
    description: str
    icon: str
    color: str
    item_count: int


@strawberry.type
class CatalogTop:
    id: int
    name: str
    amount: float


@strawberry.type
class CatalogSummary:
    revenue_period: str
    revenue: float
    top_sellers: list[CatalogTop]
    active_count: int
    group_count: int
    total_count: int
    inactive_count: int


@strawberry.type
class CatalogDiscount:
    id: int
    name: str
    description: str
    kind: str
    percent: float
    amount: float
    rate_label: str
    category_id: int | None
    category_name: str
    image: str
    active: bool
    created_by: str
    created_at: str
    updated_at: str
    total_discounted: float
    uses: int
    latest_transactions: list[CatalogSale]
    activity: list[CatalogActivity]
    attachments: list[CatalogAttachment]


@strawberry.type
class DiscountSummary:
    top_discounts: list[CatalogTop]
    active_count: int
    total_count: int
    inactive_count: int


@strawberry.input
class CatalogVariantInput:
    name: str = ""
    sku: str = ""
    sell_price: float = 0
    buy_price: float = 0
    income_account_id: int | None = None
    sell_department_id: int | None = None
    sell_location_id: int | None = None
    expense_account_id: int | None = None
    buy_department_id: int | None = None
    buy_location_id: int | None = None


@strawberry.input
class CatalogItemInput:
    name: str
    description: str = ""
    group_id: int | None = None
    image: str = ""
    active: bool = True
    purchases: bool = False
    variants_mode: bool = False
    variants: list[CatalogVariantInput] = strawberry.field(default_factory=list)


@strawberry.input
class CatalogGroupInput:
    name: str
    description: str = ""
    icon: str = "package"
    color: str = "#6c7fa6"


@strawberry.input
class CatalogDiscountInput:
    name: str
    description: str = ""
    kind: str = "percentage"
    percent: float = 0
    amount: float = 0
    category_id: int | None = None
    image: str = ""
    active: bool = True


def _item(d: dict) -> CatalogItem:
    return CatalogItem(**{**d, "variants": [CatalogVariant(**v) for v in d["variants"]],
                          "latest_transactions": [CatalogSale(**s) for s in d["latest_transactions"]],
                          "activity": [CatalogActivity(**a) for a in d["activity"]],
                          "attachments": [CatalogAttachment(**a) for a in d["attachments"]]})


def _discount(d: dict) -> CatalogDiscount:
    return CatalogDiscount(**{**d, "latest_transactions": [CatalogSale(**s) for s in d["latest_transactions"]],
                              "activity": [CatalogActivity(**a) for a in d["activity"]],
                              "attachments": [CatalogAttachment(**a) for a in d["attachments"]]})


def _refuse(db, err: catalog.CatalogRefused):
    db.rollback()
    raise GraphQLError(str(err), extensions={"status": 400}) from None


def _user(info: Info) -> str:
    return request_of(info).state.user.name


def _input(obj) -> dict:
    out = given(obj)
    if "variants" in out:
        out["variants"] = [given(v) for v in obj.variants]
    return out


@strawberry.type
class CatalogQuery:
    @strawberry.field
    def catalog_items(self, info: Info) -> list[CatalogItem]:
        return [_item(d) for d in catalog.list_items(db_of(info))]

    @strawberry.field
    def catalog_item(self, info: Info, id: int) -> CatalogItem:
        db = db_of(info)
        try:
            return _item(catalog.get_item(db, id))
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.field
    def catalog_groups(self, info: Info) -> list[CatalogGroup]:
        return [CatalogGroup(**g) for g in catalog.list_groups(db_of(info))]

    @strawberry.field
    def catalog_summary(self, info: Info) -> CatalogSummary:
        from ..main import _today
        db = db_of(info)
        d = catalog.catalog_summary(db, _today(db))
        return CatalogSummary(**{**d, "top_sellers": [CatalogTop(**t) for t in d["top_sellers"]]})

    @strawberry.field
    def discounts(self, info: Info) -> list[CatalogDiscount]:
        return [_discount(d) for d in catalog.list_discounts(db_of(info))]

    @strawberry.field
    def discount(self, info: Info, id: int) -> CatalogDiscount:
        db = db_of(info)
        try:
            return _discount(catalog.get_discount(db, id))
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.field
    def discount_summary(self, info: Info) -> DiscountSummary:
        d = catalog.discount_summary(db_of(info))
        return DiscountSummary(**{**d, "top_discounts": [CatalogTop(**t) for t in d["top_discounts"]]})


@strawberry.type
class CatalogMutation:
    @strawberry.mutation(description="Kira' Create Item / Edit Item Save.")
    def save_catalog_item(self, info: Info, input: CatalogItemInput, id: int | None = None) -> CatalogItem:
        db = db_of(info)
        try:
            return _item(catalog.save_item(db, _input(input), _user(info), id))
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.mutation(description="Kira' New Group.")
    def create_catalog_group(self, info: Info, input: CatalogGroupInput) -> CatalogGroup:
        db = db_of(info)
        try:
            return CatalogGroup(**catalog.save_group(db, given(input)))
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.mutation(description="Kira' Create Discount / Edit Discount Save.")
    def save_discount(self, info: Info, input: CatalogDiscountInput, id: int | None = None) -> CatalogDiscount:
        db = db_of(info)
        try:
            return _discount(catalog.save_discount(db, given(input), _user(info), id))
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.mutation(description="Kira' Attachments card (Browse or Drag & Drop) on an item or discount.")
    def attach_catalog_file(self, info: Info, kind: str, id: int, filename: str, file_base64: str) -> list[CatalogAttachment]:
        import base64
        import binascii

        db = db_of(info)
        try:
            data = base64.b64decode(file_base64, validate=True)
        except (ValueError, binascii.Error):
            _refuse(db, catalog.CatalogRefused("That file couldn't be read."))
        try:
            return [CatalogAttachment(**a) for a in catalog.attach(db, kind, id, filename, data, _user(info))]
        except catalog.CatalogRefused as err:
            _refuse(db, err)

    @strawberry.mutation(description="Removes a file from an item or discount's Attachments card.")
    def remove_catalog_file(self, info: Info, kind: str, id: int, document_id: int) -> list[CatalogAttachment]:
        db = db_of(info)
        try:
            return [CatalogAttachment(**a) for a in catalog.remove_attachment(db, kind, id, document_id, _user(info))]
        except catalog.CatalogRefused as err:
            _refuse(db, err)
