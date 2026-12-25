"""The dashboard's layout over GraphQL: read by anyone signed in, changed only by an admin."""
import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import auth, dashboard_layout
from .common import db_of, request_of


@strawberry.type
class LayoutWidget:
    id: str
    type: str = strawberry.field(description="Which widget: TotalCash, TopVendors, Text and so on.")
    text: str = strawberry.field(description="What a Text widget says; empty for every other kind.")
    lookback: int | None = strawberry.field(default=None, description="Runway: the months of net burn it averages (1, 3 or 6); null for the default 3.")


@strawberry.type
class LayoutRow:
    id: str
    widgets: list[LayoutWidget] = strawberry.field(description="One to four, sharing the row's width.")


@strawberry.type
class LayoutSection:
    id: str
    title: str
    rows: list[LayoutRow]


@strawberry.type
class DashboardLayout:
    sections: list[LayoutSection]


@strawberry.input
class LayoutWidgetInput:
    id: str
    type: str
    text: str = ""
    lookback: int | None = None


@strawberry.input
class LayoutRowInput:
    id: str
    widgets: list[LayoutWidgetInput]


@strawberry.input
class LayoutSectionInput:
    id: str
    title: str
    rows: list[LayoutRowInput]


@strawberry.input
class DashboardLayoutInput:
    sections: list[LayoutSectionInput]


def _build(layout: dict) -> DashboardLayout:
    return DashboardLayout(
        sections=[
            LayoutSection(
                id=s["id"],
                title=s["title"],
                rows=[LayoutRow(id=r["id"], widgets=[LayoutWidget(**w) for w in r["widgets"]]) for r in s["rows"]],
            )
            for s in layout["sections"]
        ]
    )


def _plain(layout: DashboardLayoutInput) -> dict:
    return {
        "sections": [
            {"id": s.id, "title": s.title, "rows": [{"id": r.id, "widgets": [{"id": w.id, "type": w.type, "text": w.text, "lookback": w.lookback} for w in r.widgets]} for r in s.rows]}
            for s in layout.sections
        ]
    }


@strawberry.type
class LayoutQuery:
    @strawberry.field(description="The dashboard's sections, rows and widgets.")
    def dashboard_layout(self, info: Info) -> DashboardLayout:
        return _build(dashboard_layout.read(db_of(info)))


@strawberry.type
class LayoutMutation:
    @strawberry.mutation(description="Replace the dashboard's layout. Admins only.")
    def save_dashboard_layout(self, info: Info, layout: DashboardLayoutInput) -> DashboardLayout:
        auth.require_admin(request_of(info))
        db = db_of(info)
        try:
            saved = dashboard_layout.save(db, _plain(layout))
        except dashboard_layout.LayoutRefused as refusal:
            raise GraphQLError(str(refusal), extensions={"status": 400}) from None
        db.commit()
        return _build(saved)

    @strawberry.mutation(description="Put the dashboard back to how a new one looks. Admins only.")
    def reset_dashboard_layout(self, info: Info) -> DashboardLayout:
        auth.require_admin(request_of(info))
        db = db_of(info)
        saved = dashboard_layout.save(db, dashboard_layout.default_layout())
        db.commit()
        return _build(saved)
