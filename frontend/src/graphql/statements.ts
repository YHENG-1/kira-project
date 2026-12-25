// GraphQL operations for reconciliations, the document vault and Ask Kira.
// Ask Kira is a subscription (a live stream over a WebSocket); the rest are ordinary requests.
// Files travel as base64 text in the request. Downloads (a vault file, a statement page,
// the report PDF) stay plain /api links, since the browser fetches those itself.
import { ApiError, gql, subscribe } from "../api";
import * as S from "./selections";

/** A statement to reconcile: an object, or the JSON text `statementBody` builds. */
type StatementFile = string | { filename?: string; csv_text?: string; file_base64?: string | null };
const file = (f: StatementFile) => {
  const o = typeof f === "string" ? JSON.parse(f) : f;
  return { filename: o.filename || "statement.csv", csv_text: o.csv_text || "", file_base64: o.file_base64 ?? null };
};
const WHO = "$account_id: Int!, $month: String!";
const AT = "account_id: $account_id, month: $month";
const at = (accountId: number | string, month: string) => ({ account_id: Number(accountId), month });

// ---------------------------------------------------------------- reconciliations
export const listReconciliations = () =>
  gql(`query Reconciliations { reconciliations { ${S.RECONCILIATION_OVERVIEW} } }`).then((d) => d.reconciliations);

export const getReconciliation = (accountId: number | string, month: string) =>
  gql(`query Reconciliation(${WHO}) { reconciliation(${AT}) { ${S.RECONCILIATION} } }`, at(accountId, month)).then((d) => d.reconciliation);

/** Reconciles a statement against the month it covers; resolves to that month's reconciliation plus `months`. */
export const addStatement = (accountId: number | string, f: StatementFile) =>
  gql(`mutation AddStatement($account_id: Int!, $file: StatementFileInput!) { add_statement(account_id: $account_id, file: $file) { months reconciliation { ${S.RECONCILIATION} } } }`, {
    account_id: Number(accountId),
    file: file(f),
  }).then((d) => ({ ...d.add_statement.reconciliation, months: d.add_statement.months }));

export const addReconciliationStatement = (accountId: number | string, month: string, f: StatementFile) =>
  gql(`mutation AddReconciliationStatement(${WHO}, $file: StatementFileInput!) { add_reconciliation_statement(${AT}, file: $file) { ${S.RECONCILIATION} } }`, {
    ...at(accountId, month),
    file: file(f),
  }).then((d) => d.add_reconciliation_statement);

const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
export const saveReconciliation = (accountId: number | string, month: string, figures: any) =>
  gql(`mutation SaveReconciliation(${WHO}, $figures: StatementFiguresInput!) { save_reconciliation(${AT}, figures: $figures) { ${S.RECONCILIATION} } }`, {
    ...at(accountId, month),
    figures: { closing: num(figures?.closing), opening: num(figures?.opening), deposits: num(figures?.deposits), withdrawals: num(figures?.withdrawals) },
  }).then((d) => d.save_reconciliation);

export const finalizeReconciliation = (accountId: number | string, month: string) =>
  gql(`mutation FinalizeReconciliation(${WHO}) { finalize_reconciliation(${AT}) { ${S.RECONCILIATION} } }`, at(accountId, month)).then(
    (d) => d.finalize_reconciliation
  );

export const discardReconciliation = (accountId: number | string, month: string) =>
  gql(`mutation DiscardReconciliation(${WHO}) { discard_reconciliation(${AT}) { ${S.RECONCILIATION} } }`, at(accountId, month)).then(
    (d) => d.discard_reconciliation
  );

export const commentOnReconciliation = (accountId: number | string, month: string, text: string) =>
  gql(`mutation CommentOnReconciliation(${WHO}, $text: String!) { comment_on_reconciliation(${AT}, text: $text) { ${S.RECONCILIATION} } }`, {
    ...at(accountId, month),
    text,
  }).then((d) => d.comment_on_reconciliation);

export const setReconciliationFlag = (accountId: number | string, month: string, index: number, dismissed: boolean) =>
  gql(`mutation SetReconciliationFlag(${WHO}, $index: Int!, $dismissed: Boolean!) { set_reconciliation_flag(${AT}, index: $index, dismissed: $dismissed) { ${S.RECONCILIATION} } }`, {
    ...at(accountId, month),
    index,
    dismissed,
  }).then((d) => d.set_reconciliation_flag);

// ---------------------------------------------------------------- the vault
export const listVault = () => gql(`query Vault { vault { ${S.VAULT_DOCUMENT} } }`).then((d) => d.vault);

export const uploadToVault = (doc: { filename: string; file_base64: string }) =>
  gql(`mutation UploadToVault($filename: String!, $file_base64: String!) { upload_to_vault(filename: $filename, file_base64: $file_base64) { ${S.VAULT_DOCUMENT} } }`, {
    filename: doc.filename,
    file_base64: doc.file_base64,
  }).then((d) => d.upload_to_vault);

export const attachTransactionDocument = (transactionId: number | string, doc: { filename: string; file_base64: string }) =>
  gql(
    `mutation AttachTransactionDocument($transaction_id: Int!, $filename: String!, $file_base64: String!) {
      attach_transaction_document(transaction_id: $transaction_id, filename: $filename, file_base64: $file_base64) { ${S.VAULT_DOCUMENT} }
    }`,
    {
      transaction_id: Number(transactionId),
      filename: doc.filename,
      file_base64: doc.file_base64,
    }
  ).then((d) => d.attach_transaction_document);

export const assignVaultAccount = (id: number | string, accountId: number | string) =>
  gql(`mutation AssignVaultAccount($id: Int!, $account_id: Int!) { assign_vault_account(id: $id, account_id: $account_id) { ${S.VAULT_DOCUMENT} } }`, {
    id: Number(id),
    account_id: Number(accountId),
  }).then((d) => d.assign_vault_account);

export const updateVaultDocument = (id: number | string, change: { filename?: string; note?: string }) =>
  gql(`mutation UpdateVaultDocument($id: Int!, $filename: String, $note: String) { update_vault_document(id: $id, filename: $filename, note: $note) { ${S.VAULT_DOCUMENT} } }`, {
    id: Number(id),
    filename: change.filename ?? null,
    note: change.note ?? null,
  }).then((d) => d.update_vault_document);

export const linkVaultDocument = (
  id: number | string,
  opts: { transaction_id?: number | null; bill_id?: number | null; unlink_transaction?: boolean; unlink_bill?: boolean }
) =>
  gql(
    `mutation LinkVaultDocument($id: Int!, $transaction_id: Int, $bill_id: Int, $unlink_transaction: Boolean!, $unlink_bill: Boolean!) {
      link_vault_document(id: $id, transaction_id: $transaction_id, bill_id: $bill_id, unlink_transaction: $unlink_transaction, unlink_bill: $unlink_bill) { ${S.VAULT_DOCUMENT} }
    }`,
    {
      id: Number(id),
      transaction_id: opts.transaction_id ?? null,
      bill_id: opts.bill_id ?? null,
      unlink_transaction: Boolean(opts.unlink_transaction),
      unlink_bill: Boolean(opts.unlink_bill),
    }
  ).then((d) => d.link_vault_document);

export const deleteVaultFile = (id: number | string) =>
  gql(`mutation DeleteVaultFile($id: Int!) { delete_vault_file(id: $id) }`, { id: Number(id) }).then((d) => ({ deleted: d.delete_vault_file }));

// ---------------------------------------------------------------- Ask Kira
/** What Kira is doing, or did, to answer a question. */
export type AssistantWork = { commentId: string; durationMs: number; status: "Running" | "Completed"; steps: { sequence: number; text: string }[] };
/** One event of the stream an answer arrives as. */
export type AssistantEvent = {
  kind: "Update" | "Complete";
  threadId: string;
  work: AssistantWork | null;
  comment: { id: string; authorId: string; text: string; timestamp: number; editedAt: number | null; deletedAt: number | null } | null;
  layout: any | null;
  entities: any | null;
  suggestions: string[] | null;
  outputs: any[];
  toast: string;
  content: any[];
  summary: { answer: string; chart: any; table: any; engine: string; period: any } | null;
};

const ASK_ASSISTANT = `subscription AskAssistant($viewKey: JSON, $threadId: String, $thread: AssistantThread, $includeEntities: Boolean!, $supportsContentBlocks: Boolean!, $qaResponses: [QAPairInput!]) {
  askAssistant(viewKey: $viewKey, threadId: $threadId, thread: $thread, includeEntities: $includeEntities, supportsContentBlocks: $supportsContentBlocks, qaResponses: $qaResponses) {
    kind
    threadId
    work { commentId durationMs status steps { sequence text } }
    comment { id authorId text timestamp editedAt deletedAt }
    layout
    entities
    suggestions
    outputs
    toast
    content
    summary
  }
}`;

/**
 * One turn of a conversation with Kira. The answer streams in over a subscription:
 * `onEvent` sees each event (the question echoed, Kira working, the answer, the things it
 * refers to), and the promise resolves to the finished answer: its text, blocks, entities,
 * the work that produced it, and the thread to send the next question on.
 */
export const askKira = (
  turn: { question?: string; threadId?: string | null; viewKey?: unknown; qaResponses?: any[] | null },
  onEvent?: (event: AssistantEvent) => void,
  signal?: AbortSignal
) => {
  let answer: any = null;
  return subscribe<{ askAssistant: AssistantEvent }>(
    ASK_ASSISTANT,
    {
      viewKey: turn.viewKey ?? null,
      threadId: turn.threadId || null,
      thread: { messages: [{ text: turn.question || "" }] },
      includeEntities: true,
      supportsContentBlocks: true,
      qaResponses: turn.qaResponses?.length
        ? turn.qaResponses.map((r) => ({
            questionId: r.questionId ?? null,
            choiceId: r.choiceId ?? null,
            customText: r.customText ?? null,
            question: r.question ?? null,
            answer: r.answer ?? null,
          }))
        : null,
    },
    ({ askAssistant: event }) => {
      if (event.summary) {
        answer = {
          __typename: "AssistantTurn",
          kind: "AssistantTurn",
          ...event.summary,
          threadId: event.threadId,
          comment: event.comment,
          content: event.content,
          suggestions: event.suggestions,
          layout: event.layout,
          work: event.work,
          entities: event.entities ?? answer?.entities ?? null,
        };
      }
      onEvent?.(event);
    },
    signal
  ).then(() => {
    if (!answer) throw new ApiError("Kira didn't answer. Please try again.", 502);
    return answer;
  });
};

// ---------------------------------------------------------------- a category or party over time
/** Twelve months of a category's or party's activity: `values` oldest first, in dollars. */
export type YearSummary = { total: number; values: number[] };

/**
 * The last twelve months of each given category or party, in one request with one
 * summary query per item. Resolves to a map keyed "Category-12" or "Party-7".
 */
export const summarizeByTime = (items: { kind: "Category" | "Party"; id: string }[]): Promise<Record<string, YearSummary>> => {
  if (!items.length) return Promise.resolve({});
  const today = new Date();
  const variables: Record<string, unknown> = {
    origin: { index: today.getMonth() + 1, intervalCount: 12, interval: "Month", year: today.getFullYear() },
  };
  items.forEach((item, i) => {
    variables[`f${i}`] = { [item.kind === "Category" ? "categoryId" : "partyId"]: item.id, productArea: "All" };
  });
  return gql(
    `query SummarizeTransactionsByTime($origin: IntervalOrigin!, ${items.map((_, i) => `$f${i}: SummaryFilterInput!`).join(", ")}) {
      ${items
        .map(
          (_, i) =>
            `s${i}: dimensionalTransactionSummary(filter: $f${i}, origin: $origin, direction: "Past", dimensions: ["Time"]) { time { summary { total { value { currencyMultiplier amount } } } } }`
        )
        .join("\n      ")}
    }`,
    variables
  ).then((d) => {
    const out: Record<string, YearSummary> = {};
    items.forEach((item, i) => {
      // Newest month first on the wire; the bars read left to right, oldest first.
      const values = (d[`s${i}`].time as any[]).map((t) => t.summary.total.value.amount / t.summary.total.value.currencyMultiplier).reverse();
      out[`${item.kind}-${item.id}`] = { values, total: Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100 };
    });
    return out;
  });
};

// ---------------------------------------------------------------- search as you type
const SEARCH_RESULT = `total tookSecs kindCounts { kind count } results { score highlights { field term start end } objectId { id kind } } entities`;

export type SearchHit = {
  score: number;
  highlights: { field: string; term: string; start: number; end: number }[];
  objectId: { id: string; kind: "Category" | "Party" | "Transaction" };
};
export type SearchResult = { total: number; tookSecs: number; kindCounts: { kind: string; count: number }[]; results: SearchHit[]; entities: any };

/**
 * What the typed text matches, in one request: categories and parties by how well they
 * match, and transactions newest first.
 */
export const searchTerms = (text: string, limit = 3): Promise<{ text: string; top: SearchResult; transactions: SearchResult }> =>
  gql(
    `query SearchTerms($text: String!, $limit: Int!) {
      top: searchTerms(text: $text, kinds: ["Category", "Party"], sort: [{ field: "Score", ascending: false }, { field: "Date", ascending: false }], limit: $limit) { ${SEARCH_RESULT} }
      transactions: searchTerms(text: $text, kinds: ["Transaction"], sort: [{ field: "Date", ascending: false }], limit: $limit) { ${SEARCH_RESULT} }
    }`,
    { text, limit }
  ).then((d) => ({ text, top: d.top, transactions: d.transactions }));

/** Everything Ask Kira can refer to by name. */
export const getEntities = () => gql(`query Entities { entities }`).then((d) => d.entities);
