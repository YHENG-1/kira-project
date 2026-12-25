"""Helpers for calling the GraphQL API from tests."""

CATEGORY_FIELDS = "id code name type subtype description is_system parent_id active icon detail balance line_count feed_count"


class Result:
    """What one GraphQL request came back with."""

    def __init__(self, response):
        # Signed-out requests are turned away before GraphQL runs, with a plain 401.
        if response.status_code == 401:
            self.data, self.errors, self.message, self.status = None, [{"message": response.json()["detail"]}], response.json()["detail"], 401
            return
        assert response.status_code == 200, response.text
        body = response.json()
        self.data = body.get("data")
        self.errors = body.get("errors") or []
        self.message = self.errors[0]["message"] if self.errors else ""
        # 200 when it worked; otherwise the status the refusal carries (400 when it has none).
        self.status = ((self.errors[0].get("extensions") or {}).get("status") or 400) if self.errors else 200


def gql(client, query: str, variables: dict | None = None) -> Result:
    return Result(client.post("/api/graphql", json={"query": query, "variables": variables or {}}))


def subscribe(client, query: str, variables: dict | None = None) -> list[dict]:
    """Runs a subscription over the WebSocket, as the browser does, and returns every
    message the server sent for it, in order (`next` ... then `complete`, or `error`)."""
    with client.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
        ws.send_json({"type": "connection_init"})
        assert ws.receive_json() == {"type": "connection_ack"}
        ws.send_json({"id": "1", "type": "subscribe", "payload": {"query": query, "variables": variables or {}}})
        messages = []
        while True:
            message = ws.receive_json()
            messages.append(message)
            if message["type"] in ("complete", "error"):
                return messages


ASK_ASSISTANT = (
    "subscription AskAssistant($viewKey: JSON, $threadId: String, $thread: AssistantThread, $includeEntities: Boolean! = true, "
    "$supportsContentBlocks: Boolean! = true, $qaResponses: [QAPairInput!]) { "
    "askAssistant(viewKey: $viewKey, threadId: $threadId, thread: $thread, includeEntities: $includeEntities, "
    "supportsContentBlocks: $supportsContentBlocks, qaResponses: $qaResponses) { "
    "kind threadId work { commentId durationMs status steps { sequence text } } "
    "comment { id authorId text timestamp editedAt deletedAt } layout entities suggestions outputs toast content summary } }"
)


def ask(client, question: str = "", **variables) -> list[dict]:
    """Asks Kira one question and returns the events it answered with, in order."""
    v = {"thread": {"messages": [{"text": question}]}, **variables}
    messages = subscribe(client, ASK_ASSISTANT, v)
    assert messages[-1]["type"] == "complete", messages[-1]
    return [m["payload"]["data"]["askAssistant"] for m in messages if m["type"] == "next"]


class _Asked:
    """The finished answer from Ask Kira, shaped like the HTTP responses the older tests expect."""

    def __init__(self, events):
        answered = [e for e in events if e["entities"]] or [e for e in events if e["summary"]]
        self.status_code = 200 if answered else 400
        self.text = "" if answered else str(events)
        last = answered[-1] if answered else None
        self._turn = last and {**last["summary"], **{k: last[k] for k in ("threadId", "comment", "content", "entities", "suggestions", "layout")}}

    def json(self):
        return self._turn


class Res:
    """A GraphQL answer shaped like the HTTP responses the older tests were written against:
    `status_code` is 200 or the refusal's status, and `json()` is the returned object."""

    def __init__(self, result: Result, field: str, shape=None):
        self.status_code = result.status
        self.text = result.message
        self._value = None
        if result.data is not None and not result.errors:
            value = result.data[field]
            self._value = shape(value) if shape else value
        self._detail = result.message

    def json(self):
        return self._value if self.status_code == 200 else {"detail": self._detail}


_GROUP ="key name code icon description"
_COMMENT = "id by at text"
_LINE = (
    "line_id entry_id date memo description reference kind created_by party party_id source transaction_id "
    "account_id account_name account_icon account_type account_subtype amount "
    "counter_account_id counter_account_name counter_line_id department_id location_id"
)


class cats:
    """Category operations, one per former REST route."""

    @staticmethod
    def accounts(client) -> Res:
        return Res(gql(client, f"{{ categories {{ {CATEGORY_FIELDS} }} }}"), "categories")

    @staticmethod
    def create(client, json: dict) -> Res:
        q = f"mutation($input: CategoryInput!) {{ create_category(input: $input) {{ {CATEGORY_FIELDS} }} }}"
        return Res(gql(client, q, {"input": json}), "create_category")

    @staticmethod
    def update(client, account_id, json: dict) -> Res:
        q = f"mutation($id: Int!, $input: CategoryUpdateInput!) {{ update_category(id: $id, input: $input) {{ {CATEGORY_FIELDS} }} }}"
        return Res(gql(client, q, {"id": account_id, "input": json}), "update_category")

    @staticmethod
    def groups(client) -> Res:
        return Res(gql(client, f"{{ category_groups {{ {_GROUP} }} }}"), "category_groups")

    @staticmethod
    def update_group(client, key: str, json: dict) -> Res:
        q = f"mutation($key: String!, $input: CategoryGroupInput!) {{ update_category_group(key: $key, input: $input) {{ {_GROUP} }} }}"
        return Res(gql(client, q, {"key": key, "input": json}), "update_category_group")

    @staticmethod
    def subtypes(client) -> Res:
        return Res(gql(client, "{ category_subtypes { key label group type subtype } }"), "category_subtypes")

    @staticmethod
    def suggestions(client) -> Res:
        return Res(gql(client, "{ category_suggestions { key code name type subtype description detail } }"), "category_suggestions")

    @staticmethod
    def activate(client, key: str) -> Res:
        q = f"mutation($key: String!) {{ activate_category_suggestion(key: $key) {{ {CATEGORY_FIELDS} }} }}"
        return Res(gql(client, q, {"key": key}), "activate_category_suggestion")

    @staticmethod
    def activity(client, query: str = "") -> Res:
        """`query` is written like the old query string: "account_id=3&start=2026-11-01"."""
        given = dict(pair.split("=", 1) for pair in query.split("&") if pair)
        if "account_id" in given:
            given["account_id"] = int(given["account_id"])
        q = (
            "query($group: String, $account_id: Int, $start: Date, $end: Date) { "
            f"category_activity(group: $group, account_id: $account_id, start: $start, end: $end) {{ total lines {{ {_LINE} }} }} }}"
        )
        return Res(gql(client, q, given), "category_activity")

    @staticmethod
    def comments(client, key) -> Res:
        return Res(gql(client, f"query($key: String!) {{ category_comments(key: $key) {{ {_COMMENT} }} }}", {"key": str(key)}), "category_comments")

    @staticmethod
    def add_comment(client, key, json: dict) -> Res:
        q = f"mutation($key: String!, $text: String!) {{ add_category_comment(key: $key, text: $text) {{ {_COMMENT} }} }}"
        return Res(gql(client, q, {"key": str(key), **json}), "add_category_comment")

    @staticmethod
    def monthly(client, months: int = 12) -> Res:
        shape = lambda m: {"keys": m["keys"], "values": {str(s["account_id"]): s["values"] for s in m["series"]}}  # noqa: E731
        return Res(gql(client, "query($months: Int!) { categories_monthly(months: $months) { keys series { account_id values } } }", {"months": months}), "categories_monthly", shape)


# ---------------------------------------------------------------- the books
import os as _os
import re as _re

# The same field selections the screens send, so the tests check those too.
_SEL_FILE = _os.path.join(_os.path.dirname(__file__), "..", "..", "frontend", "src", "graphql", "selections.ts")
SEL = dict(_re.findall(r"export const (\w+) = `([^`]*)`;", open(_SEL_FILE, encoding="utf-8").read()))


def _qs(query: str, ints=(), bools=()) -> dict:
    """A query string written the way the old routes took it, as GraphQL variables."""
    out = dict(pair.split("=", 1) for pair in (query or "").split("&") if pair)
    for k in ints:
        if k in out:
            out[k] = int(out[k])
    for k in bools:
        if k in out:
            out[k] = out[k] == "true"
    return out


def _run(client, kind, field, decl="", args="", variables=None, sel=None, shape=None) -> Res:
    head = f"{kind}({decl})" if decl else kind
    call = f"{field}({args})" if args else field
    body = f"{call} {{ {sel} }}" if sel else call
    return Res(gql(client, f"{head} {{ {body} }}", variables or {}), field, shape)


class books:
    """Operations on the books, one per former REST route."""

    # reads
    meta = staticmethod(lambda c: _run(c, "query", "meta", sel=SEL["META"]))
    periods = staticmethod(lambda c: _run(c, "query", "periods", sel=SEL["PERIOD"]))
    team = staticmethod(lambda c: _run(c, "query", "team", sel="id name"))
    rules = staticmethod(lambda c: _run(c, "query", "rules", sel=SEL["RULE"]))
    invoices = staticmethod(lambda c: _run(c, "query", "invoices", sel=SEL["INVOICE"]))
    bills = staticmethod(lambda c: _run(c, "query", "bills", sel=SEL["BILL"]))

    @staticmethod
    def parties(c, query=""):
        return _run(c, "query", "parties", "$kind: String", "kind: $kind", _qs(query), SEL["PARTY"])

    @staticmethod
    def dimensions(c, query):
        return _run(c, "query", "dimensions", "$kind: String!", "kind: $kind", _qs(query), SEL["DIMENSION"])

    @staticmethod
    def transactions(c, query=""):
        decl = "$status: String, $account_id: Int, $source_account_id: Int, $party_id: Int, $q: String, $start: Date, $end: Date, $limit: Int = 150, $offset: Int = 0"
        args = "status: $status, account_id: $account_id, source_account_id: $source_account_id, party_id: $party_id, q: $q, start: $start, end: $end, limit: $limit, offset: $offset"
        v = _qs(query, ints=("account_id", "source_account_id", "party_id", "limit", "offset"))
        return _run(c, "query", "transactions", decl, args, v, SEL["TRANSACTION_PAGE"])

    @staticmethod
    def transaction(c, txn_id):
        return _run(c, "query", "transaction", "$id: Int!", "id: $id", {"id": txn_id}, SEL["TRANSACTION"])

    @staticmethod
    def pnl(c, query=""):
        decl = "$months: Int = 12, $end: Date, $by: String, $ids: String, $hide_unassigned: Boolean = false, $hide_other: Boolean = false"
        args = "months: $months, end: $end, by: $by, ids: $ids, hide_unassigned: $hide_unassigned, hide_other: $hide_other"
        return _run(c, "query", "profit_and_loss", decl, args, _qs(query, ints=("months",), bools=("hide_unassigned", "hide_other")), SEL["PROFIT_AND_LOSS"])

    @staticmethod
    def journal_entry(c, entry_id):
        return _run(c, "query", "journal_entry", "$id: Int!", "id: $id", {"id": entry_id}, SEL["JOURNAL_ENTRY"])

    @staticmethod
    def journal_comments(c, entry_id):
        return _run(c, "query", "journal_comments", "$id: Int!", "entry_id: $id", {"id": entry_id}, "id by at text")

    # periods
    @staticmethod
    def lock_periods(c, json):
        v = {"months": json.get("months"), "include_unfinished": json.get("include_unfinished", False)}
        return _run(c, "mutation", "lock_periods", "$months: [String!]!, $include_unfinished: Boolean!", "months: $months, include_unfinished: $include_unfinished", v, SEL["PERIOD"])

    @staticmethod
    def reopen_periods(c, json):
        return _run(c, "mutation", "reopen_periods", "$months: [String!]!", "months: $months", {"months": json.get("months")}, SEL["PERIOD"])

    # transactions
    @staticmethod
    def create_transaction(c, json):
        return _run(c, "mutation", "create_transaction", "$input: TransactionInput!", "input: $input", {"input": json}, SEL["TRANSACTION"])

    @staticmethod
    def update_transaction(c, txn_id, json):
        return _run(c, "mutation", "update_transaction", "$id: Int!, $input: TransactionUpdateInput!", "id: $id, input: $input", {"id": txn_id, "input": json}, SEL["TRANSACTION_UPDATED"])

    @staticmethod
    def delete_transaction(c, txn_id):
        return _run(c, "mutation", "delete_transaction", "$id: Int!", "id: $id", {"id": txn_id}, shape=lambda v: {"deleted": v})

    @staticmethod
    def match(c, txn_id, json):
        return _run(c, "mutation", "match_transactions", "$id: Int!, $other_id: Int!", "id: $id, other_id: $other_id", {"id": txn_id, **json}, "kept removed")

    @staticmethod
    def unmatch(c, txn_id):
        return _run(c, "mutation", "unmatch_transaction", "$id: Int!", "id: $id", {"id": txn_id}, "restored")

    @staticmethod
    def duplicate_transaction(c, txn_id):
        return _run(c, "mutation", "duplicate_transaction", "$id: Int!", "id: $id", {"id": txn_id}, "id")

    @staticmethod
    def comment(c, txn_id, json):
        v = {"id": txn_id, "text": json.get("text"), "assignee_id": json.get("assignee_id")}
        return _run(c, "mutation", "comment_on_transaction", "$id: Int!, $text: String!, $assignee_id: Int", "id: $id, text: $text, assignee_id: $assignee_id", v, "ok")

    @staticmethod
    def confirm(c, json=None):
        v = {"ids": (json or {}).get("transaction_ids")}
        return _run(c, "mutation", "confirm_transactions", "$ids: [Int!]", "transaction_ids: $ids", v, "confirmed skipped_locked")

    @staticmethod
    def simulate_feed(c, query=""):
        return _run(c, "mutation", "simulate_bank_feed", "$count: Int = 4", "count: $count", _qs(query, ints=("count",)), SEL["SIMULATED_FEED"])

    @staticmethod
    def import_csv(c, json):
        v = {"csv_text": json.get("csv_text"), "code": json.get("source_account_code", "1000")}
        return _run(c, "mutation", "import_transactions_csv", "$csv_text: String!, $code: String!", "csv_text: $csv_text, source_account_code: $code", v, SEL["CSV_IMPORT"])

    # journal entries
    @staticmethod
    def create_journal(c, json):
        return _run(c, "mutation", "create_journal_entry", "$input: JournalEntryInput!", "input: $input", {"input": json}, "id")

    @staticmethod
    def replace_journal(c, entry_id, json):
        return _run(c, "mutation", "replace_journal_entry", "$id: Int!, $input: JournalEntryInput!", "id: $id, input: $input", {"id": entry_id, "input": json}, SEL["JOURNAL_ENTRY"])

    @staticmethod
    def update_journal_line(c, line_id, json):
        return _run(c, "mutation", "update_journal_line", "$id: Int!, $input: JournalLineUpdateInput!", "id: $id, input: $input", {"id": line_id, "input": json}, "ok")

    @staticmethod
    def duplicate_journal(c, entry_id):
        return _run(c, "mutation", "duplicate_journal_entry", "$id: Int!", "id: $id", {"id": entry_id}, "id")

    @staticmethod
    def reverse_journal(c, entry_id):
        return _run(c, "mutation", "reverse_journal_entry", "$id: Int!", "id: $id", {"id": entry_id}, "id")

    @staticmethod
    def add_journal_comment(c, entry_id, json):
        return _run(c, "mutation", "add_journal_comment", "$id: Int!, $text: String!", "entry_id: $id, text: $text", {"id": entry_id, "text": json.get("text")}, "id by at text")

    @staticmethod
    def delete_journal(c, entry_id):
        return _run(c, "mutation", "delete_journal_entry", "$id: Int!", "id: $id", {"id": entry_id}, shape=lambda v: {"deleted": v})

    # departments and locations
    @staticmethod
    def create_dimension(c, json):
        return _run(c, "mutation", "create_dimension", "$input: DimensionInput!", "input: $input", {"input": json}, SEL["DIMENSION"])

    @staticmethod
    def update_dimension(c, dim_id, json):
        return _run(c, "mutation", "update_dimension", "$id: Int!, $input: DimensionUpdateInput!", "id: $id, input: $input", {"id": dim_id, "input": json}, SEL["DIMENSION"])

    @staticmethod
    def delete_dimension(c, dim_id):
        return _run(c, "mutation", "delete_dimension", "$id: Int!", "id: $id", {"id": dim_id}, shape=lambda v: {"deleted": v})

    # invoices and bills
    @staticmethod
    def create_invoice(c, json):
        return _run(c, "mutation", "create_invoice", "$input: InvoiceInput!", "input: $input", {"input": json}, "id number")

    @staticmethod
    def pay_invoice(c, inv_id):
        return _run(c, "mutation", "pay_invoice", "$id: Int!", "id: $id", {"id": inv_id}, "status transaction_id")

    @staticmethod
    def create_bill(c, json):
        return _run(c, "mutation", "create_bill", "$input: BillInput!", "input: $input", {"input": json}, "id number")

    @staticmethod
    def pay_bill(c, bill_id):
        return _run(c, "mutation", "pay_bill", "$id: Int!", "id: $id", {"id": bill_id}, "status transaction_id")


# ---------------------------------------------------------------- reconciliations, vault, Ask Kira
_WHO = "$account_id: Int!, $month: String!"
_AT = "account_id: $account_id, month: $month"


def via_graphql(client, method: str, path: str, json: dict | None = None):
    """Runs the GraphQL operation that replaced a REST route, named by that route's old path.

    The reconciliation tests were written around paths like /api/reconciliations/3/2026-10 and
    build them in many ways, so they keep naming the reconciliation that way; this turns each
    one into its query or mutation. Downloads (a statement page, the report PDF, a vault file)
    are still plain links, so those go straight to the server.
    """
    method, json = method.upper(), json or {}
    if path.endswith((".png", ".pdf", "/file")):
        return client.request(method, path)
    rec, doc = SEL["RECONCILIATION"], SEL["VAULT_DOCUMENT"]
    m = _re.fullmatch(r"/api/reconciliations/(\d+)/([^/]+)(?:/(finalize|comments|statement|flags/(\d+)))?", path)
    if m:
        at = {"account_id": int(m[1]), "month": m[2]}
        action = (m[3] or "").split("/")[0]
        if method == "GET" and not action:
            return _run(client, "query", "reconciliation", _WHO, _AT, at, rec)
        if method == "PUT" and not action:
            return _run(client, "mutation", "save_reconciliation", _WHO + ", $figures: StatementFiguresInput!", _AT + ", figures: $figures", {**at, "figures": json}, rec)
        if method == "DELETE" and not action:
            return _run(client, "mutation", "discard_reconciliation", _WHO, _AT, at, rec)
        if method == "POST" and action == "finalize":
            return _run(client, "mutation", "finalize_reconciliation", _WHO, _AT, at, rec)
        if method == "POST" and action == "comments":
            return _run(client, "mutation", "comment_on_reconciliation", _WHO + ", $text: String!", _AT + ", text: $text", {**at, "text": json.get("text")}, rec)
        if method == "POST" and action == "statement":
            return _run(client, "mutation", "add_reconciliation_statement", _WHO + ", $file: StatementFileInput!", _AT + ", file: $file", {**at, "file": json}, rec)
        if method == "POST" and action == "flags":
            v = {**at, "index": int(m[4]), "dismissed": json.get("dismissed")}
            return _run(client, "mutation", "set_reconciliation_flag", _WHO + ", $index: Int!, $dismissed: Boolean!", _AT + ", index: $index, dismissed: $dismissed", v, rec)
    m = _re.fullmatch(r"/api/reconciliations/(\d+)/statement", path)
    if m and method == "POST":
        shape = lambda d: {**d["reconciliation"], "months": d["months"]}  # noqa: E731
        return _run(client, "mutation", "add_statement", "$account_id: Int!, $file: StatementFileInput!", "account_id: $account_id, file: $file",
                    {"account_id": int(m[1]), "file": json}, f"months reconciliation {{ {rec} }}", shape)
    if path == "/api/reconciliations" and method == "GET":
        return _run(client, "query", "reconciliations", sel=SEL["RECONCILIATION_OVERVIEW"])
    if path == "/api/vault" and method == "GET":
        return _run(client, "query", "vault", sel=doc)
    if path == "/api/vault" and method == "POST":
        return _run(client, "mutation", "upload_to_vault", "$filename: String!, $file_base64: String!", "filename: $filename, file_base64: $file_base64",
                    {"filename": json.get("filename"), "file_base64": json.get("file_base64")}, doc)
    m = _re.fullmatch(r"/api/vault/(\d+)(/account)?", path)
    if m and m[2] and method == "POST":
        return _run(client, "mutation", "assign_vault_account", "$id: Int!, $account_id: Int!", "id: $id, account_id: $account_id", {"id": int(m[1]), "account_id": json.get("account_id")}, doc)
    if m and not m[2] and method == "DELETE":
        return _run(client, "mutation", "delete_vault_file", "$id: Int!", "id: $id", {"id": int(m[1])}, shape=lambda v: {"deleted": v})
    if path == "/api/ask" and method == "POST":
        return _Asked(ask(client, json.get("question", ""), threadId=json.get("threadId"), viewKey=json.get("viewKey"), qaResponses=json.get("qaResponses")))
    if path == "/api/entities" and method == "GET":
        return _run(client, "query", "entities")
    raise AssertionError(f"No GraphQL operation replaces {method} {path}")
