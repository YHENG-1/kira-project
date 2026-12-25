"""Review checks over GraphQL: the Book / Review checklist items and each check's Agent
Instructions (see review_checks.py for what was recorded from Kira)."""
import strawberry
from graphql import GraphQLError
from strawberry.scalars import JSON
from strawberry.types import Info

from .. import review_checks as rc
from .common import db_of, request_of, rest


@strawberry.type(description="A review check, as its Agent Instructions page shows it.")
class ReviewCheck:
    name: str
    type: str
    group: str = strawberry.field(description="Book or Review.")
    title: str
    object_kind: str
    description: str
    enabled: bool
    owner: str = strawberry.field(description="Kira (as shipped) or LegalEntity (changed for this company).")
    bullets: list[str] = strawberry.field(description="The instructions as numbered rules; values in **bold**.")
    instruction_text: str
    default_text: str
    version: int
    custom: bool
    last_run_at: str | None


@strawberry.type
class ReviewCheckGroup:
    name: str
    checks: list[ReviewCheck]


@strawberry.type(description="An instruction rewritten as rules, with what it would flag. Nothing changes until it is saved.")
class ReviewCheckDraft:
    id: str
    check: str
    blocked: list[str] = strawberry.field(description="Why the instruction can't be applied; empty when it can.")
    bullets: list[str]
    params: JSON
    flagged_count: int
    preview: JSON = strawberry.field(description="Up to 20 of the items it would flag.")
    start: str
    end: str
    by: str = strawberry.field(description="ai when the configured AI model drafted it, kira when Kira's own parser did.")


def _check(d: dict) -> ReviewCheck:
    return ReviewCheck(**d)


def _refused(e: Exception) -> GraphQLError:
    return GraphQLError(str(e), extensions={"status": 400})


@strawberry.type
class ReviewQuery:
    @strawberry.field(description="The review checks in their two groups, Book and Review.")
    def review_check_groups(self, info: Info) -> list[ReviewCheckGroup]:
        return [ReviewCheckGroup(name=g["name"], checks=[_check(c) for c in g["checks"]]) for g in rc.groups(db_of(info))]

    @strawberry.field
    def review_check(self, info: Info, name: str) -> ReviewCheck:
        try:
            return _check(rc.check_info(db_of(info), name))
        except rc.CheckRefused as e:
            raise _refused(e) from None

    @strawberry.field(description="Items of the enabled checks, for one group or both. Pass include_dismissed=True to include dismissed items (with dismissed_at set).")
    def review_items(self, info: Info, group: str | None = None, include_dismissed: bool = False) -> JSON:
        db = db_of(info)
        out = rc.items(db, rest()._today(db), group, include_dismissed=include_dismissed)
        db.commit()
        return out

    @strawberry.field(description="An item's Comments and History tabs: {comments, history, transaction_id}.")
    def review_item_activity(self, info: Info, key: str) -> JSON:
        return rc.activity(db_of(info), key)


@strawberry.type
class ReviewMutation:
    @strawberry.mutation(description="Turn a check on or off.")
    def update_review_check(self, info: Info, name: str, enabled: bool) -> ReviewCheck:
        db = db_of(info)
        try:
            out = rc.set_enabled(db, name, enabled)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return _check(out)

    @strawberry.mutation(description="Draft an instruction for a check: rules, and a preview of what it would flag. Nothing is saved.")
    def draft_review_check_instruction(self, info: Info, name: str, instruction: str) -> ReviewCheckDraft:
        db = db_of(info)
        try:
            d = rc.draft(db, rest()._today(db), name, instruction)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return ReviewCheckDraft(**d)

    @strawberry.mutation(description="Save & Run a draft: it becomes the check's instructions.")
    def save_review_check_instruction(self, info: Info, name: str, draft_id: str) -> ReviewCheck:
        db = db_of(info)
        try:
            out = rc.save_draft(db, name, draft_id)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return _check(out)

    @strawberry.mutation(description="Go back to the check's default instructions.")
    def reset_review_check_instruction(self, info: Info, name: str) -> ReviewCheck:
        db = db_of(info)
        try:
            out = rc.reset(db, name)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return _check(out)

    @strawberry.mutation(description="Dismiss a review item; it stays dismissed.")
    def dismiss_review_item(self, info: Info, key: str) -> bool:
        db = db_of(info)
        rc.dismiss(db, key)
        db.commit()
        return True

    @strawberry.mutation(description="Dismiss several review items at once (the checklist's bulk bar). Returns how many.")
    def dismiss_review_items(self, info: Info, keys: list[str]) -> int:
        db = db_of(info)
        n = rc.dismiss_many(db, keys)
        db.commit()
        return n

    @strawberry.mutation(description="Reopen one previously dismissed review item back into the active checklist.")
    def reopen_review_item(self, info: Info, key: str) -> bool:
        db = db_of(info)
        n = rc.reopen_many(db, [key])
        db.commit()
        return n > 0

    @strawberry.mutation(description="Reopen previously dismissed review items back into the active checklist. Returns how many.")
    def reopen_review_items(self, info: Info, keys: list[str]) -> int:
        db = db_of(info)
        n = rc.reopen_many(db, keys)
        db.commit()
        return n

    @strawberry.mutation(description="Reassign review items to a teammate; no user_id gives them back to everyone. Returns how many.")
    def assign_review_items(self, info: Info, keys: list[str], user_id: int | None = None) -> int:
        db = db_of(info)
        try:
            n = rc.assign(db, keys, user_id)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return n

    @strawberry.mutation(description="Comment on a review item that isn't a transaction (transactions take comment_on_transaction).")
    def comment_on_review_item(self, info: Info, key: str, text: str, assignee_id: int | None = None) -> JSON:
        db = db_of(info)
        try:
            event = rc.comment(db, key, request_of(info).state.user.name, text, assignee_id)
        except rc.CheckRefused as e:
            raise _refused(e) from None
        db.commit()
        return event
