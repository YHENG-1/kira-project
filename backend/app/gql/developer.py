"""The Developer page: service accounts and their keys. Admins only.

See app/developer.py for what a service account is and what its key can do.
"""
import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import auth, developer
from .common import db_of, request_of


@strawberry.type
class Scope:
    key: str
    name: str
    description: str


@strawberry.type
class ServiceAccount:
    id: int
    name: str
    description: str
    scopes: list[str]
    key_hint: str = strawberry.field(description="The start of its key, to tell keys apart. The key itself is never stored.")
    created_by: str
    created_at: str
    last_used_at: str | None


@strawberry.type
class ServiceAccountCreated:
    account: ServiceAccount
    key: str = strawberry.field(description="The key, shown this once. Send it as Authorization: Bearer <key>.")


@strawberry.input
class ServiceAccountInput:
    name: str
    description: str = ""
    scopes: list[str]


@strawberry.type
class DeveloperQuery:
    @strawberry.field(description="Service accounts that still work, newest first.")
    def service_accounts(self, info: Info) -> list[ServiceAccount]:
        auth.require_admin(request_of(info))
        return [ServiceAccount(**a) for a in developer.list_accounts(db_of(info))]

    @strawberry.field(description="What a service account can be allowed to do.")
    def service_account_scopes(self, info: Info) -> list[Scope]:
        return [Scope(key=k, name=name, description=text) for k, (name, text) in developer.SCOPES.items()]


@strawberry.type
class DeveloperMutation:
    @strawberry.mutation(description="Makes a service account and returns its key, which cannot be shown again.")
    def create_service_account(self, info: Info, input: ServiceAccountInput) -> ServiceAccountCreated:
        admin = auth.require_admin(request_of(info))
        try:
            account, key = developer.create(db_of(info), name=input.name, description=input.description, scopes=input.scopes, created_by=admin.name)
        except developer.DeveloperRefused as refusal:
            raise GraphQLError(str(refusal), extensions={"status": 400}) from None
        return ServiceAccountCreated(account=ServiceAccount(**account), key=key)

    @strawberry.mutation(description="Stops a service account's key working, for good.")
    def revoke_service_account(self, info: Info, id: int) -> int:
        auth.require_admin(request_of(info))
        try:
            return developer.revoke(db_of(info), id)
        except developer.DeveloperRefused as refusal:
            raise GraphQLError(str(refusal), extensions={"status": 404}) from None
