"""Categories: the chart of accounts, its eight groups, ready-made suggestions, activity and comments."""
from datetime import date

import strawberry
from fastapi import HTTPException
from strawberry.types import Info

from .common import build, build_list, db_of, given, request_of, rest


@strawberry.type
class Category:
    id: int
    code: str
    name: str
    type: str
    subtype: str
    description: str
    is_system: bool
    parent_id: int | None
    active: bool
    icon: str
    detail: str
    balance: float
    line_count: int
    feed_count: int


@strawberry.type
class CategoryGroup:
    key: str
    name: str
    code: str
    icon: str
    description: str


@strawberry.type
class CategorySuggestion:
    key: str
    code: str
    name: str
    type: str
    subtype: str
    description: str
    detail: str


@strawberry.type(description="One of the finer kinds of category offered inside a group.")
class CategorySubtype:
    key: str
    label: str
    group: str
    type: str
    subtype: str


@strawberry.type
class Comment:
    id: int
    by: str
    at: str
    text: str


@strawberry.type(description="One line booked to a category, with the other side of its entry.")
class CategoryLine:
    line_id: int
    entry_id: int
    date: str
    memo: str
    description: str
    reference: str
    kind: str
    created_by: str
    party: str | None
    party_id: int | None
    source: str
    transaction_id: int | None
    account_id: int
    account_name: str
    account_icon: str
    account_type: str
    account_subtype: str
    amount: float
    counter_account_id: int | None
    counter_account_name: str | None
    counter_line_id: int | None
    department_id: int | None
    location_id: int | None


@strawberry.type
class CategoryActivity:
    lines: list[CategoryLine]
    total: float


@strawberry.type
class MonthlySeries:
    account_id: int
    values: list[float]


@strawberry.type(description="Each category's activity per month; `keys` are the months, oldest first.")
class CategoriesMonthly:
    keys: list[str]
    series: list[MonthlySeries]


@strawberry.type
class ActivityAccount:
    id: int
    code: str
    name: str
    type: str


@strawberry.type
class AccountLine:
    entry_id: int
    date: str
    memo: str
    party: str | None
    source: str
    transaction_id: int | None
    debit: float
    credit: float
    amount: float
    running: float


@strawberry.type
class AccountActivity:
    account: ActivityAccount
    lines: list[AccountLine]
    total: float


@strawberry.input
class CategoryInput:
    name: str
    code: str = ""
    type: str | None = None
    subtype: str | None = None
    detail: str | None = strawberry.field(default=None, description="A detailed subtype key; it sets type and subtype.")
    description: str = ""
    icon: str = ""
    parent_id: int | None = None


@strawberry.input(description="Only the fields sent are changed. Sending parent_id: null moves it to the top level.")
class CategoryUpdateInput:
    name: str | None = strawberry.UNSET
    code: str | None = strawberry.UNSET
    description: str | None = strawberry.UNSET
    icon: str | None = strawberry.UNSET
    parent_id: int | None = strawberry.UNSET
    active: bool | None = strawberry.UNSET


@strawberry.input
class CategoryGroupInput:
    code: str | None = strawberry.UNSET
    icon: str | None = strawberry.UNSET
    description: str | None = strawberry.UNSET


@strawberry.type
class CategoriesQuery:
    @strawberry.field(description="Every category, active or not, with its balance.")
    def categories(self, info: Info) -> list[Category]:
        return build_list(Category, rest().list_accounts(db=db_of(info)))

    @strawberry.field(description="The eight top-level groups.")
    def category_groups(self, info: Info) -> list[CategoryGroup]:
        return build_list(CategoryGroup, rest().list_category_groups(db=db_of(info)))

    @strawberry.field(description="Ready-made categories that aren't switched on yet.")
    def category_suggestions(self, info: Info) -> list[CategorySuggestion]:
        return build_list(CategorySuggestion, rest().list_category_suggestions(db=db_of(info)))

    @strawberry.field
    def category_subtypes(self) -> list[CategorySubtype]:
        return build_list(CategorySubtype, rest().list_category_subtypes())

    @strawberry.field(description="Lines booked to a group, or to a category and everything under it; or the P&L lines tagged with a department or location (and what is nested under it).")
    def category_activity(
        self,
        info: Info,
        group: str | None = None,
        account_id: int | None = None,
        start: date | None = None,
        end: date | None = None,
        department_id: int | None = None,
        location_id: int | None = None,
        dimension: str | None = None,
    ) -> CategoryActivity:
        data = rest().category_activity(
            group=group, account_id=account_id, start=start, end=end,
            department_id=department_id, location_id=location_id, dimension=dimension, db=db_of(info),
        )
        return build(CategoryActivity, data)

    @strawberry.field(description="Comments on a category (its id) or a group (its key).")
    def category_comments(self, info: Info, key: str) -> list[Comment]:
        return build_list(Comment, rest().list_category_comments(key, db=db_of(info)))

    @strawberry.field
    def categories_monthly(self, info: Info, months: int = 12) -> CategoriesMonthly:
        if not 1 <= months <= 24:
            raise HTTPException(422, "months must be between 1 and 24.")
        data = rest().accounts_monthly(months=months, db=db_of(info))
        series = [MonthlySeries(account_id=int(k), values=v) for k, v in data["values"].items()]
        return CategoriesMonthly(keys=data["keys"], series=series)

    @strawberry.field(description="One account's lines with a running balance, newest first.")
    def account_activity(
        self,
        info: Info,
        account_id: int,
        start: date | None = None,
        end: date | None = None,
        party_id: int | None = None,
    ) -> AccountActivity:
        data = rest().get_account_activity(account_id, start=start, end=end, party_id=party_id, db=db_of(info))
        return build(AccountActivity, data)


@strawberry.type
class CategoriesMutation:
    @strawberry.mutation
    def create_category(self, info: Info, input: CategoryInput) -> Category:
        body = rest().AccountCreate(**given(input))
        return build(Category, rest().create_account(body, db=db_of(info)))

    @strawberry.mutation(description="Deactivating a category also deactivates everything under it.")
    def update_category(self, info: Info, id: int, input: CategoryUpdateInput) -> Category:
        body = rest().AccountUpdate(**given(input))
        return build(Category, rest().update_account(id, body, db=db_of(info)))

    @strawberry.mutation
    def update_category_group(self, info: Info, key: str, input: CategoryGroupInput) -> CategoryGroup:
        body = rest().GroupUpdate(**given(input))
        return build(CategoryGroup, rest().update_category_group(key, body, db=db_of(info)))

    @strawberry.mutation(description="Switches on a ready-made category.")
    def activate_category_suggestion(self, info: Info, key: str) -> Category:
        return build(Category, rest().activate_category_suggestion(key, db=db_of(info)))

    @strawberry.mutation
    def add_category_comment(self, info: Info, key: str, text: str) -> Comment:
        body = rest().CategoryCommentIn(text=text)
        return build(Comment, rest().add_category_comment(key, body, request_of(info), db=db_of(info)))
