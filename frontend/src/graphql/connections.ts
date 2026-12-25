// Connections (the RHB Bank feed) and the Ledger's import / export actions.
import { gql } from "../api";

export type BankConnection = {
  id: number;
  institution: string;
  name: string;
  domain: string;
  status: "connecting" | "active" | "error" | "disconnected";
  message: string;
  username_hint: string;
  has_credentials: boolean;
  created_by: string;
  created_at: string;
  last_synced_at: string | null;
  last_imported: number;
  accounts: { name: string; type: string; account_id: number | null; account_name: string }[];
  activity: { kind: string; by: string; at: string; text: string }[];
};
export type ConnectionJob = {
  kind: string;
  connection_id: number | null;
  state: "idle" | "running" | "done" | "error" | "cancelled";
  phase: string;
  message: string;
  log: string[];
  busy: boolean;
  needs_teaching: boolean;
  results: { account: string; captured: number; new: number; skipped_locked: number }[];
};
export type Institution = { key: string; name: string; domain: string; message: string; forgot_url: string };

const CONN = `id institution name domain status message username_hint has_credentials created_by created_at last_synced_at last_imported
  accounts { name type account_id account_name } activity { kind by at text }`;
const JOB = `kind connection_id state phase message log busy needs_teaching results { account captured new skipped_locked }`;

export const listConnections = (): Promise<BankConnection[]> => gql(`query BankConnections { bank_connections { ${CONN} } }`).then((d) => d.bank_connections);
export const listInstitutions = (): Promise<Institution[]> =>
  gql(`query Institutions { institutions { key name domain message forgot_url } }`).then((d) => d.institutions);
export const getConnectionJob = (): Promise<ConnectionJob> => gql(`query ConnectionJob { connection_job { ${JOB} } }`).then((d) => d.connection_job);

/** The sign-in goes straight to Windows Credential Manager on the server; nothing returns it. */
export const connectBank = (institution: string, username: string, password: string): Promise<BankConnection> =>
  gql(`mutation ConnectBank($i: String!, $u: String!, $p: String!) { connect_bank(institution: $i, username: $u, password: $p) { ${CONN} } }`, {
    i: institution,
    u: username,
    p: password,
  }).then((d) => d.connect_bank);
export const syncConnection = (id: number): Promise<BankConnection> =>
  gql(`mutation SyncBankConnection($id: Int!) { sync_bank_connection(id: $id) { ${CONN} } }`, { id }).then((d) => d.sync_bank_connection);
export const updateBankCredentials = (id: number, username: string, password: string): Promise<BankConnection> =>
  gql(`mutation UpdateBankCredentials($id: Int!, $u: String!, $p: String!) { update_bank_credentials(id: $id, username: $u, password: $p) { ${CONN} } }`, {
    id,
    u: username,
    p: password,
  }).then((d) => d.update_bank_credentials);
export const disconnectBank = (id: number): Promise<boolean> => gql(`mutation DisconnectBank($id: Int!) { disconnect_bank(id: $id) }`, { id }).then((d) => d.disconnect_bank);
export const cancelConnectionJob = (): Promise<ConnectionJob> => gql(`mutation CancelConnectionJob { cancel_connection_job { ${JOB} } }`).then((d) => d.cancel_connection_job);
export const connectionSignal = (name: "login_done" | "account" | "finish", accountName?: string, accountType?: string): Promise<ConnectionJob> =>
  gql(`mutation ConnectionSignal($n: String!, $a: String, $t: String) { connection_signal(name: $n, account_name: $a, account_type: $t) { ${JOB} } }`, {
    n: name,
    a: accountName ?? null,
    t: accountType ?? null,
  }).then((d) => d.connection_signal);

// ---------------------------------------------------------------- Ledger imports / exports
export const importTemplates = (): Promise<{ bank: string; journal: string }> =>
  gql(`query ImportTemplates { ledger_import_templates { bank journal } }`).then((d) => d.ledger_import_templates);
export const importBankStatement = (accountId: number, filename: string, fileBase64: string) =>
  gql(`mutation ImportBankStatement($a: Int!, $f: String!, $b: String!) { import_bank_statement(account_id: $a, filename: $f, file_base64: $b) { imported skipped_locked document_id account_name } }`, {
    a: accountId,
    f: filename,
    b: fileBase64,
  }).then((d) => d.import_bank_statement as { imported: number; skipped_locked: number; document_id: number; account_name: string });

export type JournalPreview = {
  ok: boolean;
  line_count: number;
  entries: {
    number: string;
    date: string;
    memo: string;
    debit: number;
    credit: number;
    errors: string[];
    lines: { row: number; category: string; account_id: number | null; account_name: string; description: string; party: string; debit: number; credit: number }[];
  }[];
};
export const previewJournalImport = (csvText: string): Promise<JournalPreview> =>
  gql(`query JournalImportPreview($c: String!) { journal_import_preview(csv_text: $c) }`, { c: csvText }).then((d) => d.journal_import_preview);
export const importJournalEntries = (csvText: string): Promise<{ created: number; entry_ids: number[] }> =>
  gql(`mutation ImportJournalEntries($c: String!) { import_journal_entries(csv_text: $c) { created entry_ids } }`, { c: csvText }).then((d) => d.import_journal_entries);
/** The period's ledger, or one account's lines when accountId is given (Banks & Cards' account ⋮), saved in the Vault. */
export const exportLedgerToVault = (start: string, end: string, accountId?: number): Promise<{ document_id: number; filename: string }> =>
  gql(
    `mutation ExportLedgerToVault($s: String!, $e: String!, $a: Int) { export_ledger_to_vault(start: $s, end: $e, account_id: $a) { document_id filename } }`,
    { s: start, e: end, a: accountId ?? null }
  ).then((d) => d.export_ledger_to_vault);
