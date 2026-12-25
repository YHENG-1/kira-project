"""Kira's GraphQL API, served at /api/graphql (signed-in users only).

Field and argument names are snake_case, the same names the app's screens already use.
Queries and mutations are ordinary POSTs. Subscriptions (Ask Kira, and the live
notifications a browser keeps open) run over a WebSocket at the same address.
"""
import strawberry
from fastapi import WebSocketException, status
from starlette.requests import HTTPConnection
from strawberry.fastapi import GraphQLRouter
from strawberry.schema.config import StrawberryConfig

from .. import auth
from .assistant import AssistantSubscription
from .bills import BillsMutation, BillsQuery
from .catalog import CatalogMutation, CatalogQuery
from .connections import ConnectionsMutation, ConnectionsQuery
from .ledger_io import LedgerIOMutation, LedgerIOQuery
from .books import BooksMutation, BooksQuery
from .categories import CategoriesMutation, CategoriesQuery
from .developer import DeveloperMutation, DeveloperQuery
from .layout import LayoutMutation, LayoutQuery
from .live import LiveSubscription
from .metrics import MetricsQuery
from .review import ReviewMutation, ReviewQuery
from .search import SearchQuery
from .settings import SettingsMutation, SettingsQuery
from .statements import StatementsMutation, StatementsQuery
from .common import DatabaseSession, HandlerErrors, KiraSchema, ServiceAccountScopes, StillSignedIn, ReadOnlyAccess


@strawberry.type
class Query(CategoriesQuery, BooksQuery, BillsQuery, StatementsQuery, SearchQuery, SettingsQuery, DeveloperQuery, MetricsQuery, LayoutQuery, ReviewQuery, CatalogQuery, ConnectionsQuery, LedgerIOQuery):
    pass


@strawberry.type
class Mutation(CategoriesMutation, BooksMutation, BillsMutation, StatementsMutation, SettingsMutation, DeveloperMutation, LayoutMutation, ReviewMutation, CatalogMutation, ConnectionsMutation, LedgerIOMutation):
    pass


@strawberry.type
class Subscription(AssistantSubscription, LiveSubscription):
    pass


schema = KiraSchema(
    query=Query,
    mutation=Mutation,
    subscription=Subscription,
    config=StrawberryConfig(auto_camel_case=False),
    extensions=[DatabaseSession, StillSignedIn, ServiceAccountScopes, ReadOnlyAccess, HandlerErrors],
)


async def _context(connection: HTTPConnection) -> dict:
    if connection.scope["type"] == "websocket":
        # The sign-in middleware only sees ordinary requests, so a WebSocket is checked here,
        # before it is accepted. Browsers send the session cookie with the handshake.
        # Its business is named by ?business= in its address (a browser can't add headers to a WebSocket).
        user = auth.signed_in_user(connection)
        if not user:
            raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION, reason="Please sign in.")
        connection.state.user = user
        return {"request": connection, "user": user, "legal_entity": connection.state.legal_entity}
    # The sign-in check in auth.require_login has already run for every /api path, and chose the business.
    return {"request": connection, "user": getattr(connection.state, "user", None), "legal_entity": getattr(connection.state, "legal_entity", None)}


# Pages served by the Vite dev server reach the API through its proxy, from these origins.
_DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

router = GraphQLRouter(schema, path="/api/graphql", context_getter=_context, allowed_origins=_DEV_ORIGINS)
