// GraphQL operations for the books: transactions, the ledger, journal entries, parties,
// statements, invoices and bills, departments and locations, locked periods and rules.
//
// Each function returns what the screens have always received, so they didn't have to change.
import { gql } from "../api";
import * as S from "./selections";

/** Filters given as a query string ("status=needs_review&limit=500"), URLSearchParams or an object. */
type Filters = string | URLSearchParams | Record<string, unknown> | undefined;

function read(filters: Filters): Record<string, string> {
  if (!filters) return {};
  const entries =
    typeof filters === "string" || filters instanceof URLSearchParams
      ? [...new URLSearchParams(filters).entries()]
      : Object.entries(filters).map(([k, v]) => [k, v == null ? "" : String(v)] as [string, string]);
  return Object.fromEntries(entries.filter(([, v]) => v !== ""));
}
const int = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
const text = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));

/** Keeps the fields an input type knows; numbers typed into forms arrive as numbers. */
function pick(body: any, fields: string[], numeric: string[] = []) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (body && body[f] !== undefined) out[f] = numeric.includes(f) && body[f] !== null && body[f] !== "" ? Number(body[f]) : body[f];
  }
  return out;
}

const COMMENT = "id by at text";

// ---------------------------------------------------------------- app-wide
export const getMeta = () => gql(`query Meta { meta { ${S.META} } }`).then((d) => d.meta);
export const getDashboard = () => gql(`query Dashboard { dashboard { ${S.DASHBOARD} } }`).then((d) => d.dashboard);
export const listPeriods = () => gql(`query Periods { periods { ${S.PERIOD} } }`).then((d) => d.periods);
export const listTeam = () => gql(`query Team { team { id name email } }`).then((d) => d.team);

export const lockPeriods = (months: string[], include_unfinished = false) =>
  gql(`mutation LockPeriods($months: [String!]!, $include_unfinished: Boolean!) { lock_periods(months: $months, include_unfinished: $include_unfinished) { ${S.PERIOD} } }`, {
    months,
    include_unfinished,
  }).then((d) => d.lock_periods);
export const reopenPeriods = (months: string[]) =>
  gql(`mutation ReopenPeriods($months: [String!]!) { reopen_periods(months: $months) { ${S.PERIOD} } }`, { months }).then((d) => d.reopen_periods);

// ---------------------------------------------------------------- transactions and the ledger
export function listTransactions(filters?: Filters) {
  const f = read(filters);
  return gql(
    `query Transactions($status: String, $account_id: Int, $source_account_id: Int, $party_id: Int, $q: String, $start: Date, $end: Date, $limit: Int!, $offset: Int!) {
      transactions(status: $status, account_id: $account_id, source_account_id: $source_account_id, party_id: $party_id, q: $q, start: $start, end: $end, limit: $limit, offset: $offset) { ${S.TRANSACTION_PAGE} }
    }`,
    {
      status: text(f.status),
      account_id: int(f.account_id),
      source_account_id: int(f.source_account_id),
      party_id: int(f.party_id),
      q: text(f.q),
      start: text(f.start),
      end: text(f.end),
      limit: int(f.limit) ?? 150,
      offset: int(f.offset) ?? 0,
    }
  ).then((d) => d.transactions);
}

export const getTransaction = (id: number | string) =>
  gql(`query Transaction($id: Int!) { transaction(id: $id) { ${S.TRANSACTION} } }`, { id: Number(id) }).then((d) => d.transaction);

export function ledgerSummary(filters: Filters) {
  const f = read(filters);
  return gql(`query LedgerSummary($start: Date!, $end: Date!) { ledger_summary(start: $start, end: $end) { ${S.LEDGER_SUMMARY_ROW} } }`, {
    start: f.start,
    end: f.end,
  }).then((d) => d.ledger_summary);
}

const TRANSACTION_CHANGE = [
  "category_account_id", "description", "memo", "confirm", "party_id", "party_name", "reference", "date", "amount",
  "source_account_id", "raw_description", "department_id", "location_id", "allow_same_account",
];
const TRANSACTION_NUMBERS = ["category_account_id", "party_id", "amount", "source_account_id", "department_id", "location_id"];
/** Only the fields given are changed; `department_id: null` removes the tag. */
export const updateTransaction = (id: number | string, change: any, override = false) =>
  gql(
    `mutation UpdateTransaction($id: Int!, $input: TransactionUpdateInput!) { update_transaction(id: $id, input: $input) { ${S.TRANSACTION_UPDATED} } }`,
    {
      id: Number(id),
      input: pick(change, TRANSACTION_CHANGE, ["category_account_id", "party_id", "amount", "source_account_id", "department_id", "location_id"]),
    },
    override
  ).then((d) => d.update_transaction);

export const splitTransaction = (
  id: number | string,
  splits: Array<{
    category_account_id: number;
    amount: number;
    description?: string;
    party_id?: number | null;
    department_id?: number | null;
    location_id?: number | null;
  }>,
  allow_same_account = false
) =>
  gql(
    `mutation SplitTransaction($id: Int!, $splits: [TransactionSplitLineInput!]!, $allow_same_account: Boolean!) {
      split_transaction(id: $id, splits: $splits, allow_same_account: $allow_same_account) { ${S.TRANSACTION_UPDATED} }
    }`,
    {
      id: Number(id),
      splits: splits.map((sp) => ({
        category_account_id: Number(sp.category_account_id),
        amount: Number(sp.amount),
        description: sp.description || "",
        party_id: int(sp.party_id),
        department_id: int(sp.department_id),
        location_id: int(sp.location_id),
      })),
      allow_same_account,
    }
  ).then((d) => d.split_transaction);

/** Up to 200 changes in one request: each `{ id, ...fields }` for a bank transaction, or `{ line_id, ...fields }` for a line of an entry made by hand. All of them change, or none. */
export const updateTransactions = (updates: any[]): Promise<{ updated: number; propagated_count: number }> =>
  gql(`mutation UpdateTransactions($updates: [TransactionBulkUpdateInput!]!) { update_transactions(updates: $updates) { updated propagated_count } }`, {
    updates: updates.map((u) => ({ ...(u.line_id != null ? { line_id: Number(u.line_id) } : { id: Number(u.id) }), ...pick(u, TRANSACTION_CHANGE, TRANSACTION_NUMBERS) })),
  }).then((d) => d.update_transactions);

export const createTransaction = (input: any) =>
  gql(`mutation CreateTransaction($input: TransactionInput!) { create_transaction(input: $input) { ${S.TRANSACTION} } }`, {
    input: pick(
      input,
      ["raw_description", "amount", "date", "source_account_code", "memo", "category_account_id", "party_id", "party_name", "department_id", "location_id", "reference", "allow_same_account"],
      ["amount", "category_account_id", "party_id", "department_id", "location_id"]
    ),
  }).then((d) => d.create_transaction);

export const deleteTransaction = (id: number | string) =>
  gql(`mutation DeleteTransaction($id: Int!) { delete_transaction(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_transaction }));

export const matchTransactions = (id: number | string, body: { other_id: number | string }) =>
  gql(`mutation MatchTransactions($id: Int!, $other_id: Int!) { match_transactions(id: $id, other_id: $other_id) { kept removed } }`, {
    id: Number(id),
    other_id: Number(body.other_id),
  }).then((d) => d.match_transactions);

export const unmatchTransaction = (id: number | string) =>
  gql(`mutation UnmatchTransaction($id: Int!) { unmatch_transaction(id: $id) { restored } }`, { id: Number(id) }).then((d) => d.unmatch_transaction);

export const duplicateTransaction = (id: number | string) =>
  gql(`mutation DuplicateTransaction($id: Int!) { duplicate_transaction(id: $id) { id } }`, { id: Number(id) }).then((d) => d.duplicate_transaction);

export const reverseTransaction = (id: number | string) =>
  gql(`mutation ReverseTransaction($id: Int!) { reverse_transaction(id: $id) { id } }`, { id: Number(id) }).then((d) => d.reverse_transaction);

export const commentOnTransaction = (id: number | string, body: { text: string; assignee_id?: number | null }) =>
  gql(`mutation CommentOnTransaction($id: Int!, $text: String!, $assignee_id: Int) { comment_on_transaction(id: $id, text: $text, assignee_id: $assignee_id) { ok } }`, {
    id: Number(id),
    text: body.text,
    assignee_id: int(body.assignee_id),
  }).then((d) => d.comment_on_transaction);

/** Verifies the given transactions, or every AI-booked one when none are given. */
export const confirmTransactions = (body?: { transaction_ids?: number[] | null }) =>
  gql(`mutation ConfirmTransactions($transaction_ids: [Int!]) { confirm_transactions(transaction_ids: $transaction_ids) { confirmed skipped_locked } }`, {
    transaction_ids: body?.transaction_ids ?? null,
  }).then((d) => d.confirm_transactions);

export const simulateBankFeed = (count = 4) =>
  gql(`mutation SimulateBankFeed($count: Int!) { simulate_bank_feed(count: $count) { ${S.SIMULATED_FEED} } }`, { count }).then((d) => d.simulate_bank_feed);

export const importTransactionsCsv = (body: { csv_text: string; source_account_code?: string }) =>
  gql(`mutation ImportTransactionsCsv($csv_text: String!, $source_account_code: String!) { import_transactions_csv(csv_text: $csv_text, source_account_code: $source_account_code) { ${S.CSV_IMPORT} } }`, {
    csv_text: body.csv_text,
    source_account_code: body.source_account_code || "1000",
  }).then((d) => d.import_transactions_csv);

// ---------------------------------------------------------------- statements
export function profitAndLoss(filters?: Filters) {
  const f = read(filters);
  return gql(
    `query ProfitAndLoss($months: Int!, $end: Date, $by: String, $ids: String, $hide_unassigned: Boolean!, $hide_other: Boolean!, $basis: String!) {
      profit_and_loss(months: $months, end: $end, by: $by, ids: $ids, hide_unassigned: $hide_unassigned, hide_other: $hide_other, basis: $basis) { ${S.PROFIT_AND_LOSS} }
    }`,
    {
      months: int(f.months) ?? 12,
      end: text(f.end),
      by: text(f.by),
      ids: text(f.ids),
      hide_unassigned: f.hide_unassigned === "true",
      hide_other: f.hide_other === "true",
      basis: f.basis || "accrual",
    }
  ).then((d) => d.profit_and_loss);
}
export function balanceSheet(filters?: Filters) {
  const f = read(filters);
  return gql(
    `query BalanceSheet($months: Int!, $as_of: Date, $basis: String!) { balance_sheet(months: $months, as_of: $as_of, basis: $basis) { ${S.BALANCE_SHEET} } }`,
    {
      months: int(f.months) ?? 6,
      as_of: text(f.as_of),
      basis: f.basis || "accrual",
    }
  ).then((d) => d.balance_sheet);
}
export function cashFlow(filters?: Filters) {
  const f = read(filters);
  return gql(`query CashFlow($months: Int!, $end: Date) { cash_flow(months: $months, end: $end) { ${S.CASH_FLOW} } }`, {
    months: int(f.months) ?? 12,
    end: text(f.end),
  }).then((d) => d.cash_flow);
}
/** The statement behind a Statements tab: pnl, balance-sheet or cash-flow. */
export const getStatement = (tab: string, filters?: Filters) =>
  tab === "balance-sheet" ? balanceSheet(filters) : tab === "cash-flow" ? cashFlow(filters) : profitAndLoss(filters);

// ---------------------------------------------------------------- parties
export const listParties = (kind?: string | null) =>
  gql(`query Parties($kind: String) { parties(kind: $kind) { ${S.PARTY} } }`, { kind: kind || null }).then((d) => d.parties);

export function partyActivity(filters: Filters) {
  const f = read(filters);
  return gql(`query PartyActivity($kind: String!, $months: Int!, $end: Date, $category_id: Int) { party_activity(kind: $kind, months: $months, end: $end, category_id: $category_id) { ${S.PARTY_ACTIVITY} } }`, {
    kind: f.kind,
    months: int(f.months) ?? 12,
    end: text(f.end),
    category_id: int(f.category_id),
  }).then((d) => d.party_activity);
}

export const getParty = (id: number | string) =>
  gql(`query Party($id: Int!) { party(id: $id) { ${S.PARTY_DETAIL} } }`, { id: Number(id) }).then((d) => d.party);

/** A party's identity (Kira' "Customer / Vendor Identity" card). */
export interface PartyProfile {
  id: number;
  name: string;
  kind: string;
  color: string;
  email: string;
  party_type: "business" | "individual" | string;
  legal_name: string;
  description: string;
  website: string;
  account_number: string;
}
const PARTY_PROFILE = "id name kind color email party_type legal_name description website account_number";

export const getPartyProfile = (id: number): Promise<PartyProfile> =>
  gql(`query PartyProfile($id: Int!) { party_profile(id: $id) { ${PARTY_PROFILE} } }`, { id: Number(id) }).then((d) => d.party_profile);

export const updateParty = (id: number, input: Partial<Omit<PartyProfile, "id" | "kind" | "color">>): Promise<PartyProfile> =>
  gql(`mutation UpdateParty($id: Int!, $input: PartyProfileInput!) { update_party(id: $id, input: $input) { ${PARTY_PROFILE} } }`, {
    id: Number(id),
    input,
  }).then((d) => d.update_party);

export const mergeParties = (primary_party_id: number, secondary_party_ids: number[], group_id?: string | null) =>
  gql(
    `mutation MergeParties($primary_party_id: Int!, $secondary_party_ids: [Int!]!, $group_id: String) {
      merge_parties(primary_party_id: $primary_party_id, secondary_party_ids: $secondary_party_ids, group_id: $group_id) {
        ok
        primary_party_id
        primary_party_name
        merged_count
        moved_transactions
      }
    }`,
    { primary_party_id, secondary_party_ids, group_id: group_id ?? null }
  ).then((d) => d.merge_parties);

export const requestPartyW9 = (party_id: number, email?: string | null) =>
  gql(
    `mutation RequestPartyW9($party_id: Int!, $email: String) {
      request_party_w9(party_id: $party_id, email: $email) {
        ok
        party_id
        w9_status
        w9_label
        email
      }
    }`,
    { party_id, email: email ?? null }
  ).then((d) => d.request_party_w9);

// ---------------------------------------------------------------- invoices and bills
const pickInvoiceLines = (lines?: any[]) =>
  Array.isArray(lines)
    ? lines.map((l) => ({
        item: String(l.item ?? ""),
        description: String(l.description ?? ""),
        qty: Number(l.qty ?? 1),
        unit_price: Number(l.unit_price ?? 0),
        account_id: l.account_id != null && l.account_id !== "" ? Number(l.account_id) : null,
        discount_type: String(l.discount_type ?? ""),
        discount_value: Number(l.discount_value ?? 0),
        discount_label: String(l.discount_label ?? ""),
      }))
    : undefined;

export const listInvoices = () => gql(`query Invoices { invoices { ${S.INVOICE} } }`).then((d) => d.invoices);
export const getInvoice = (id: number | string) =>
  gql(`query Invoice($id: Int!) { invoice(id: $id) { ${S.INVOICE} } }`, { id: Number(id) }).then((d) => d.invoice);
export const listBills = () => gql(`query Bills { bills { ${S.BILL} } }`).then((d) => d.bills);

export const createInvoice = (input: any) => {
  const payload = pick(
    input,
    ["customer_name", "amount", "issue_date", "due_date", "due_days", "memo", "reference", "number", "status", "discount", "discount_label", "revenue_account_code"],
    ["amount", "due_days", "discount"]
  );
  const lines = pickInvoiceLines(input?.lines);
  if (lines !== undefined) payload.lines = lines;
  return gql(`mutation CreateInvoice($input: InvoiceInput!) { create_invoice(input: $input) { id number } }`, {
    input: payload,
  }).then((d) => d.create_invoice);
};
export const updateInvoice = (id: number | string, input: any) => {
  const payload = pick(
    input,
    ["customer_name", "number", "amount", "issue_date", "due_date", "memo", "reference", "revenue_account_code", "discount", "discount_label"],
    ["amount", "discount"]
  );
  const lines = pickInvoiceLines(input?.lines);
  if (lines !== undefined) payload.lines = lines;
  return gql(`mutation UpdateInvoice($id: Int!, $input: InvoiceUpdateInput!) { update_invoice(id: $id, input: $input) { ${S.INVOICE} } }`, {
    id: Number(id),
    input: payload,
  }).then((d) => d.update_invoice);
};
export const approveInvoice = (id: number | string) =>
  gql(`mutation ApproveInvoice($id: Int!) { approve_invoice(id: $id) { ${S.INVOICE} } }`, { id: Number(id) }).then((d) => d.approve_invoice);
/** Kira' Send (delivery "email", with the recipients) or "Send manually" (delivery "manual"). */
export const sendInvoice = (
  id: number | string,
  opts?: { delivery?: "email" | "manual"; recipients?: string[] }
) =>
  gql(
    `mutation SendInvoice($id: Int!, $delivery: String!, $recipients: [String!]) {
      send_invoice(id: $id, delivery: $delivery, recipients: $recipients) { ${S.INVOICE} }
    }`,
    { id: Number(id), delivery: opts?.delivery || "manual", recipients: opts?.recipients?.length ? opts.recipients : null }
  ).then((d) => d.send_invoice);
export const returnInvoiceToDraft = (id: number | string) =>
  gql(`mutation ReturnInvoiceToDraft($id: Int!) { return_invoice_to_draft(id: $id) { ${S.INVOICE} } }`, { id: Number(id) }).then((d) => d.return_invoice_to_draft);
export const voidInvoice = (
  id: number | string,
  opts?: { void_date?: string | null; void_reason?: string }
) =>
  gql(
    `mutation VoidInvoice($id: Int!, $void_date: Date, $void_reason: String!) {
      void_invoice(id: $id, void_date: $void_date, void_reason: $void_reason) { ${S.INVOICE} }
    }`,
    {
      id: Number(id),
      void_date: text(opts?.void_date),
      void_reason: opts?.void_reason || "",
    }
  ).then((d) => d.void_invoice);
export const duplicateInvoice = (id: number | string) =>
  gql(`mutation DuplicateInvoice($id: Int!) { duplicate_invoice(id: $id) { ${S.INVOICE} } }`, { id: Number(id) }).then((d) => d.duplicate_invoice);
export const commentOnInvoice = (id: number | string, textValue: string) =>
  gql(`mutation CommentOnInvoice($id: Int!, $text: String!) { comment_on_invoice(id: $id, text: $text) { ${S.INVOICE} } }`, {
    id: Number(id),
    text: textValue,
  }).then((d) => d.comment_on_invoice);
export const deleteInvoice = (id: number | string) =>
  gql(`mutation DeleteInvoice($id: Int!) { delete_invoice(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_invoice }));
export const payInvoice = (
  id: number | string,
  opts?: { paid_date?: string | null; source_account_id?: number | null; reference?: string; memo?: string }
) =>
  gql(
    `mutation PayInvoice($id: Int!, $paid_date: Date, $source_account_id: Int, $reference: String!, $memo: String!) {
      pay_invoice(id: $id, paid_date: $paid_date, source_account_id: $source_account_id, reference: $reference, memo: $memo) { status transaction_id }
    }`,
    {
      id: Number(id),
      paid_date: text(opts?.paid_date),
      source_account_id: int(opts?.source_account_id),
      reference: opts?.reference || "",
      memo: opts?.memo || "",
    }
  ).then((d) => d.pay_invoice);

export const createBill = (input: any) =>
  gql(`mutation CreateBill($input: BillInput!) { create_bill(input: $input) { id number } }`, {
    input: pick(input, ["vendor_name", "number", "amount", "expense_account_code", "due_days", "memo"], ["amount", "due_days"]),
  }).then((d) => d.create_bill);
export const payBill = (
  id: number | string,
  opts?: { paid_date?: string | null; source_account_id?: number | null; reference?: string; memo?: string }
) =>
  gql(
    `mutation PayBill($id: Int!, $paid_date: Date, $source_account_id: Int, $reference: String!, $memo: String!) {
      pay_bill(id: $id, paid_date: $paid_date, source_account_id: $source_account_id, reference: $reference, memo: $memo) { status transaction_id }
    }`,
    {
      id: Number(id),
      paid_date: text(opts?.paid_date),
      source_account_id: int(opts?.source_account_id),
      reference: opts?.reference || "",
      memo: opts?.memo || "",
    }
  ).then((d) => d.pay_bill);

// ---------------------------------------------------------------- journal entries
export function listJournal(filters?: Filters) {
  const f = read(filters);
  return gql(`query Journal($limit: Int!, $source: String) { journal(limit: $limit, source: $source) { ${S.LEDGER_ENTRY} } }`, {
    limit: int(f.limit) ?? 80,
    source: text(f.source),
  }).then((d) => d.journal);
}

export const getJournalEntry = (id: number | string) =>
  gql(`query JournalEntry($id: Int!) { journal_entry(id: $id) { ${S.JOURNAL_ENTRY} } }`, { id: Number(id) }).then((d) => d.journal_entry);

const LINE = ["account_id", "debit", "credit", "description", "party_name", "department_id", "location_id"];
const entryInput = (entry: any) => ({
  ...pick(entry, ["date", "memo", "reference", "kind"]),
  lines: (entry.lines || []).map((l: any) => pick(l, LINE, ["account_id", "debit", "credit", "department_id", "location_id"])),
});

/** Entries made by hand in a period, newest first, with their lines. */
export const listManualEntries = (start: string, end: string) =>
  gql(`query ManualEntries($start: Date!, $end: Date!) { manual_entries(start: $start, end: $end) { ${S.JOURNAL_ENTRY} } }`, { start, end }).then((d) => d.manual_entries);

export const createJournalEntry = (entry: any) =>
  gql(`mutation CreateJournalEntry($input: JournalEntryInput!) { create_journal_entry(input: $input) { id } }`, { input: entryInput(entry) }).then(
    (d) => d.create_journal_entry
  );

export const replaceJournalEntry = (id: number | string, entry: any, override = false) =>
  gql(
    `mutation ReplaceJournalEntry($id: Int!, $input: JournalEntryInput!) { replace_journal_entry(id: $id, input: $input) { ${S.JOURNAL_ENTRY} } }`,
    {
      id: Number(id),
      input: entryInput(entry),
    },
    override
  ).then((d) => d.replace_journal_entry);

/** Only the fields given are changed. */
export const updateJournalLine = (id: number | string, change: any) =>
  gql(`mutation UpdateJournalLine($id: Int!, $input: JournalLineUpdateInput!) { update_journal_line(id: $id, input: $input) { ok } }`, {
    id: Number(id),
    input: pick(change, ["account_id", "party_name", "department_id", "location_id"], ["account_id", "department_id", "location_id"]),
  }).then((d) => d.update_journal_line);

export const duplicateJournalEntry = (id: number | string) =>
  gql(`mutation DuplicateJournalEntry($id: Int!) { duplicate_journal_entry(id: $id) { id } }`, { id: Number(id) }).then((d) => d.duplicate_journal_entry);
export const reverseJournalEntry = (id: number | string) =>
  gql(`mutation ReverseJournalEntry($id: Int!) { reverse_journal_entry(id: $id) { id } }`, { id: Number(id) }).then((d) => d.reverse_journal_entry);
/** A copy of the entry, or one that reverses it. */
export const copyJournalEntry = (id: number | string, action: "duplicate" | "reverse") =>
  action === "reverse" ? reverseJournalEntry(id) : duplicateJournalEntry(id);

export const deleteJournalEntry = (id: number | string) =>
  gql(`mutation DeleteJournalEntry($id: Int!) { delete_journal_entry(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_journal_entry }));

export const listJournalComments = (id: number | string) =>
  gql(`query JournalComments($id: Int!) { journal_comments(entry_id: $id) { ${COMMENT} } }`, { id: Number(id) }).then((d) => d.journal_comments);
export const addJournalComment = (id: number | string, body: { text: string }) =>
  gql(`mutation AddJournalComment($id: Int!, $text: String!) { add_journal_comment(entry_id: $id, text: $text) { ${COMMENT} } }`, {
    id: Number(id),
    text: body.text,
  }).then((d) => d.add_journal_comment);

// ---------------------------------------------------------------- departments and locations
export const listDimensions = (kind: string) =>
  gql(`query Dimensions($kind: String!) { dimensions(kind: $kind) { ${S.DIMENSION} } }`, { kind }).then((d) => d.dimensions);
export const createDimension = (input: any) =>
  gql(`mutation CreateDimension($input: DimensionInput!) { create_dimension(input: $input) { ${S.DIMENSION} } }`, {
    input: pick(input, ["kind", "name", "parent_id", "description"], ["parent_id"]),
  }).then((d) => d.create_dimension);
export const updateDimension = (id: number | string, change: any) =>
  gql(`mutation UpdateDimension($id: Int!, $input: DimensionUpdateInput!) { update_dimension(id: $id, input: $input) { ${S.DIMENSION} } }`, {
    id: Number(id),
    input: pick(change, ["name", "parent_id", "active", "description"], ["parent_id"]),
  }).then((d) => d.update_dimension);
export const deleteDimension = (id: number | string) =>
  gql(`mutation DeleteDimension($id: Int!) { delete_dimension(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_dimension }));

// ---------------------------------------------------------------- rules
export const listRules = () => gql(`query Rules { rules { ${S.RULE} } }`).then((d) => d.rules);
export const createRule = (input: { pattern: string; account_id: number; party_id?: number | null; party_name?: string | null }) =>
  gql(`mutation CreateRule($input: RuleInput!) { create_rule(input: $input) { ${S.RULE} } }`, {
    input: {
      pattern: input.pattern,
      account_id: Number(input.account_id),
      party_id: int(input.party_id),
      party_name: text(input.party_name),
    },
  }).then((d) => d.create_rule);
export const updateRule = (id: number | string, input: { pattern?: string; account_id?: number; party_id?: number | null; party_name?: string | null }) =>
  gql(`mutation UpdateRule($id: Int!, $input: RuleUpdateInput!) { update_rule(id: $id, input: $input) { ${S.RULE} } }`, {
    id: Number(id),
    input: pick(input, ["pattern", "account_id", "party_id", "party_name"], ["account_id", "party_id"]),
  }).then((d) => d.update_rule);
export const applyRule = (id: number | string) =>
  gql(`mutation ApplyRule($id: Int!) { apply_rule(id: $id) { applied skipped_locked } }`, { id: Number(id) }).then((d) => d.apply_rule);
export const deleteRule = (id: number | string) =>
  gql(`mutation DeleteRule($id: Int!) { delete_rule(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_rule }));
