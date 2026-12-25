import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Equal,
  FileText,
  Filter,
  Flag,
  Home,
  Landmark,
  MessageSquare,
  Minimize2,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Tag,
  Upload,
} from "lucide-react";
import { api, ApiError, fmtCents, getCategoryColor } from "../api";
import { AddTransactionModal } from "../components/AddTransactionModal";
import { KiraCheckbox, ToggleButtons } from "../components/KiraUI";
import { SkeletonPageCard } from "../components/Skeleton";
import {
  FinalizeDialog,
  isUnreadable,
  longMonth,
  ReadyPrompt,
  statementBody,
  statementDate,
  StatementDetailsModal,
  StatementPage,
  StatementSheet,
} from "../components/ReconcileDialogs";
import { ReconcileTarget } from "../routing";
import { downloadSampleStatement, eventDate, reportUrl } from "./ReconciliationsView";
import "../reconciliations.css";
import { confirmTransactions, createTransaction as createLedgerTransaction, updateTransaction } from "../graphql/books";
import { addReconciliationStatement, commentOnReconciliation, discardReconciliation, finalizeReconciliation, getReconciliation, listReconciliations, saveReconciliation, setReconciliationFlag } from "../graphql/statements";

type PanelTab = "summary" | "flags" | "comments" | "activity";
type LineFilter = "all" | "needs_review" | "not_on_statement";
type Sort = "date_asc" | "date_desc" | "category";

const FILTERS: { id: LineFilter; label: string }[] = [
  { id: "all", label: "All Transactions" },
  { id: "needs_review", label: "Needs Review" },
  { id: "not_on_statement", label: "Not on Statement" },
];

const EVENT_TEXT: Record<string, string> = {
  finalized: "Finalized",
  edited: "Edited",
  statement: "Statement added",
  started: "Started",
  drafted: "Drafted",
};

const round = (v: number) => Math.round(v * 100) / 100;
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });

const CompareBox: React.FC<{ label: string; bank: number | null; ledger: number }> = ({ label, bank, ledger }) => {
  const difference = bank === null ? null : round(bank - ledger);
  const state = difference === null ? "none" : difference === 0 ? "ok" : "bad";
  return (
    <div className={`rc-box ${state}`}>
      <div className="rc-box-head">
        <span className="rc-box-icon">
          {state === "ok" ? (
            <Check size={11} strokeWidth={3} />
          ) : state === "bad" ? (
            <Equal size={11} strokeWidth={3} className="rc-not-equal" />
          ) : (
            <Minus size={11} strokeWidth={3} />
          )}
        </span>
        <b>{label}</b>
        <em>{difference === null ? "-" : fmtCents(difference)}</em>
      </div>
      <div className="rc-box-row">
        <Landmark size={14} strokeWidth={1.6} />
        <span>Bank</span>
        <b>{bank === null ? "-" : fmtCents(bank)}</b>
      </div>
      <div className="rc-box-row">
        <BookOpen size={14} strokeWidth={1.6} />
        <span>Ledger</span>
        <b>{fmtCents(ledger)}</b>
      </div>
    </div>
  );
};

export const ReconciliationReviewView: React.FC<{
  target: ReconcileTarget;
  accounts: any[];
  /** Changes whenever the app's data refreshes, such as after the transaction drawer saves. */
  refreshKey: unknown;
  readyAccount: number | null;
  onIgnoreReady: () => void;
  onError: (msg: string) => void;
  onBack: () => void;
  onHome: () => void;
  onOpen: (target: ReconcileTarget) => void;
  onFinalized: (accountId: number, accountName: string) => void;
  onInspectTxn: (id: number) => void;
  onChanged: (msg?: string) => void;
}> = ({
  target,
  accounts,
  refreshKey,
  readyAccount,
  onIgnoreReady,
  onError,
  onBack,
  onHome,
  onOpen,
  onFinalized,
  onInspectTxn,
  onChanged,
}) => {
  const [detail, setDetail] = useState<any>(null);
  const [months, setMonths] = useState<any[]>([]);
  const [viewOnly, setViewOnly] = useState(false);
  const [tab, setTab] = useState<PanelTab | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<LineFilter>("all");
  const [sort, setSort] = useState<Sort>("date_asc");
  const [menu, setMenu] = useState<"filter" | "more" | "date" | number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [completedOpen, setCompletedOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [dialog, setDialog] = useState<"details" | "finalize" | "add" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiFlags, setAiFlags] = useState<any[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const url = `/api/reconciliations/${target.accountId}/${target.month}`;
  const loadAiFlags = () =>
    api<any[]>("/api/reconciliation-flags")
      .then((list) => {
        const intentKey = `ri-${target.accountId}-${target.month}`;
        const matching = (list || []).filter((f) => f.reconciliationIntentId === intentKey);
        setAiFlags(matching.length > 0 ? matching : (list || []).slice(0, 3));
      })
      .catch(() => undefined);
  const load = () => {
    loadAiFlags();
    return getReconciliation(target.accountId, target.month).then(setDetail);
  };
  const loadMonths = () =>
    listReconciliations().then((res) => {
      setMonths(
        res.rows.filter((r: any) => r.account_id === target.accountId && !["no_activity", "covered"].includes(r.status))
      );
    });

  useEffect(() => {
    setDetail(null);
    setError(null);
    setText("");
    setFilter("all");
    setSelected(new Set());
    setTab(null);
    load();
    loadMonths();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.accountId, target.month]);

  useEffect(() => {
    if (!detail) return;
    load();
    loadMonths();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  useEffect(() => {
    if (menu === null) return;
    const close = () => setMenu(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  if (!detail) {
    return (
      <div className="rc-review" aria-busy="true">
        <SkeletonPageCard rows={6} />
      </div>
    );
  }

  const covered = detail.status === "covered";
  const started = !["not_started", "no_activity", "covered"].includes(detail.status);
  const canEdit = !detail.locked && detail.status !== "finalized" && !covered;
  const editable = canEdit && !viewOnly;
  const hasStatement = Boolean(detail.statement_name);
  const sign = detail.account.subtype === "bank" ? 1 : -1;
  const color = getCategoryColor(detail.account.type, detail.account.subtype).hex;

  const notOnStatement = detail.lines.filter((l: any) => l.matched === false);
  const dateMismatches = detail.lines.filter((l: any) => l.statement_date);
  const flagCount = detail.statement_only.length + notOnStatement.length + dateMismatches.length;
  const activeTab: PanelTab = tab || (detail.statement_only.length > 0 ? "flags" : "summary");

  const bankOpening = detail.bank.opening ?? detail.ledger.opening;
  const bankNet = detail.bank.closing === null ? null : round(sign * (detail.bank.closing - bankOpening));
  const ledgerNet = round(detail.ledger.deposits - detail.ledger.withdrawals);
  const difference = detail.bank.closing === null ? null : round(detail.bank.closing - detail.ledger.closing);
  const negative = (v: number | null) => (v === null ? null : -v);

  const query = text.trim().toLowerCase();
  const lines = detail.lines
    .filter((l: any) => !query || `${l.party} ${l.category} ${l.memo}`.toLowerCase().includes(query))
    .filter((l: any) => {
      if (filter === "needs_review") return l.review_status === "needs_review";
      if (filter === "not_on_statement") return l.matched === false;
      return true;
    });
  const sorted = [...lines].sort((a: any, b: any) => {
    if (sort === "category") return a.category.localeCompare(b.category);
    return sort === "date_asc" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
  });
  const toReview = detail.lines.filter((l: any) => l.review_status === "needs_review").length;
  const selectable = sorted.filter((l: any) => l.transaction_id);
  const allSelected = selectable.length > 0 && selectable.every((l: any) => selected.has(l.transaction_id));
  const categoryOptions = accounts.filter((a) => a.subtype !== "suspense");

  async function run(action: () => Promise<any>, message?: string) {
    setError(null);
    setBusy(true);
    try {
      const next = await action();
      if (next?.account) setDetail(next);
      else await load();
      onChanged(message);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendStatement(file: File) {
    const body = await statementBody(file);
    if (body === null) {
      onError("Invalid Document");
      setError(`${file.name} isn't a CSV, PDF or image statement.`);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setDetail(await addReconciliationStatement(target.accountId, target.month, body));
      onChanged(`Reconciliation complete for ${file.name}`);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "That file couldn't be read.";
      setError(message);
      if (isUnreadable(message)) onError("Invalid Document");
    } finally {
      setBusy(false);
    }
  }

  const createOne = (line: any) =>
    createLedgerTransaction({
      date: line.date,
      raw_description: line.party,
      amount: line.amount,
      source_account_code: detail.account.code,
    });

  function createTransaction(line: any) {
    run(() => createOne(line), `Added ${line.party} to the ledger.`);
  }

  function createAll() {
    const rows = detail.statement_only;
    run(async () => {
      for (const line of rows) await createOne(line);
    }, `Added ${rows.length} transaction${rows.length > 1 ? "s" : ""} to the ledger.`);
  }

  function dismissFlag(line: any, dismissed: boolean) {
    run(() =>
      setReconciliationFlag(target.accountId, target.month, line.index, dismissed)
    );
  }

  function changeCategory(transactionId: number, accountId: number) {
    run(
      () =>
        updateTransaction(transactionId, { category_account_id: accountId, confirm: true }),
      "Category saved."
    );
  }

  function approveSelected() {
    const ids = [...selected];
    run(async () => {
      await confirmTransactions({ transaction_ids: ids });
      setSelected(new Set());
    }, `Approved ${ids.length} transaction${ids.length > 1 ? "s" : ""}.`);
  }

  function toggleSelected(id: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function saveFigures(_: number, figures: any) {
    const next = await saveReconciliation(target.accountId, target.month, figures);
    setDetail(next);
    setDialog(null);
    onChanged(`${detail.account.name} reconfigured`);
  }

  async function finalize() {
    await finalizeReconciliation(target.accountId, target.month);
    setDialog(null);
    onFinalized(detail.account.id, detail.account.name);
  }

  function discard() {
    run(() => discardReconciliation(target.accountId, target.month), "Reconciliation discarded.");
  }

  function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    run(async () => {
      const next = await commentOnReconciliation(target.accountId, target.month, comment);
      setComment("");
      return next;
    });
  }

  const openMenu = (e: React.MouseEvent, which: typeof menu) => {
    e.stopPropagation();
    setMenu(menu === which ? null : which);
  };

  const panelTabs: { id: PanelTab; title: string; Icon: typeof Flag; badge?: number }[] = [
    { id: "summary", title: "Summary", Icon: FileText },
    { id: "flags", title: "Flags", Icon: Flag, badge: flagCount },
    { id: "comments", title: "Comments", Icon: MessageSquare, badge: detail.comments.length },
    { id: "activity", title: "Activity", Icon: Clock },
  ];

  const readyRows = months.filter(
    (m) => readyAccount === detail.account.id && m.status === "draft" && m.balanced && m.month !== detail.month
  );

  const stateNote =
    detail.status === "finalized"
      ? detail.source === "seed"
        ? "Marked reconciled as part of the demo history. No statement was checked."
        : `Reconciled by ${detail.finalized_by}${hasStatement ? ` from ${detail.statement_name}` : ""}, ${
            detail.manual_edits ? "with manual edits" : "without manual edits"
          }.`
      : null;

  return (
    <div
      className="rc-review"
      onDragOver={(e) => editable && e.preventDefault()}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) sendStatement(file);
      }}
    >
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.pdf,.png,.jpg,.jpeg,text/csv,application/pdf,image/png,image/jpeg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) sendStatement(file);
        }}
      />
      {dialog === "details" && (
        <StatementDetailsModal
          accounts={accounts}
          month={detail.month}
          accountId={detail.account.id}
          detail={detail}
          isStart={false}
          readOnly={!editable}
          onCancel={() => setDialog(null)}
          onSubmit={saveFigures}
        />
      )}
      {dialog === "finalize" && (
        <FinalizeDialog detail={detail} onCancel={() => setDialog(null)} onConfirm={finalize} />
      )}
      {dialog === "add" && (
        <AddTransactionModal
          date={`${detail.month}-15`}
          sourceCode={detail.account.code}
          onClose={() => setDialog(null)}
          onAdded={(message) => {
            setDialog(null);
            onChanged(message);
            load();
          }}
        />
      )}

      <div className="rc-topbar">
        <div className="rc-topbar-side">
          <span className="rc-back-pill">
            <button type="button" onClick={onBack}>
              <ArrowLeft size={18} strokeWidth={1.7} /> Back to Reconciliations
            </button>
            <button type="button" title="Home" onClick={onHome}>
              <Home size={17} strokeWidth={1.6} />
            </button>
          </span>
        </div>
        <ToggleButtons
          className="rc-seg-dgt"
          aria-label="Reconciliation mode"
          value={editable ? "edit" : "view"}
          onChange={(v) => setViewOnly(v === "view")}
          options={[
            { value: "view", label: "View" },
            {
              value: "edit",
              label: "Edit",
              icon: <Pencil size={15} strokeWidth={1.7} />,
              disabled: !canEdit,
              title: canEdit ? undefined : detail.locked ? "This month is locked" : "This reconciliation is finalized",
            },
          ]}
        />
        <div className="rc-topbar-side right">
          {editable && (
            <button type="button" className="rc-pill white" onClick={() => setDialog("details")}>
              {started ? "Reconfigure" : "Start Manually"}
            </button>
          )}
          {editable && started && (
            <button
              type="button"
              className={`rc-pill ${detail.balanced ? "teal" : "white"}`}
              disabled={busy}
              onClick={() => setDialog("finalize")}
            >
              Finalize…
            </button>
          )}
          <span className="lg-menu-wrap">
            <button type="button" className="rc-round white" title="More actions" onClick={(e) => openMenu(e, "more")}>
              <MoreVertical size={18} strokeWidth={1.7} />
            </button>
            {menu === "more" && (
              <div className="lg-menu rc-top-menu">
                {started && (
                  <a className="rc-menu-link" href={reportUrl(detail.account.id, detail.month)} download>
                    Download PDF
                  </a>
                )}
                {!started && !detail.locked && (
                  <button type="button" onClick={() => downloadSampleStatement(detail)}>
                    Sample Statement
                  </button>
                )}
                {!detail.locked && started && (
                  <button type="button" onClick={discard}>
                    Discard
                  </button>
                )}
                {detail.locked && !started && <button type="button" disabled>No actions</button>}
              </div>
            )}
          </span>
        </div>
      </div>

      <div className={`rc-grid ${hasStatement ? "statement" : ""} ${panelOpen ? "" : "no-panel"}`}>
        {hasStatement && (
          <button type="button" className="rc-thumb" title="Open statement" onClick={() => setDialog("details")}>
            <span>
              {detail.statement_pages > 0 ? <StatementPage detail={detail} /> : <StatementSheet detail={detail} />}
            </span>
          </button>
        )}

        <section className="rc-card">
          <div className="rc-card-head" style={{ background: color }}>
            <div className={`rc-card-title ${hasStatement ? "stacked" : ""}`}>
              {!hasStatement && (
                <button
                  type="button"
                  className="rc-head-icon"
                  title="Add Statement"
                  disabled={!editable}
                  onClick={() => fileInput.current?.click()}
                >
                  <FileText size={18} strokeWidth={1.6} />
                </button>
              )}
              <span className="rc-card-name">
                {!hasStatement && <Landmark size={17} strokeWidth={1.7} />}
                {detail.account.name}
              </span>
              <span className="lg-menu-wrap rc-date-wrap">
                <button type="button" className="rc-date-pill" onClick={(e) => openMenu(e, "date")}>
                  <CalendarDays size={14} strokeWidth={1.7} />
                  {statementDate(detail.month, { month: "short", day: "numeric", year: "numeric" })}
                  <ChevronDown size={14} strokeWidth={1.8} />
                </button>
                {menu === "date" && (
                  <div className="lg-menu rc-date-menu">
                    {[...months].reverse().slice(0, 13).map((m) => (
                      <button
                        type="button"
                        key={m.month}
                        className={m.month === detail.month ? "active" : ""}
                        onClick={() => onOpen({ accountId: detail.account.id, month: m.month })}
                      >
                        {longMonth(m.month)}
                        <small>{m.status === "finalized" ? "Finalized" : m.status === "not_started" ? "" : "Draft"}</small>
                      </button>
                    ))}
                  </div>
                )}
              </span>
            </div>
            <div className="rc-boxes">
              <CompareBox label="Deposits" bank={detail.bank.deposits} ledger={detail.ledger.deposits} />
              <CompareBox
                label="Withdrawals"
                bank={negative(detail.bank.withdrawals)}
                ledger={negative(detail.ledger.withdrawals)!}
              />
              <CompareBox label="Net" bank={bankNet} ledger={ledgerNet} />
            </div>
          </div>

          <div className="rc-card-body">
            <div className="rc-tools">
              <input
                className="rc-filter"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Filter transactions…"
              />
              {selected.size > 0 && editable && (
                <button type="button" className="rc-pill teal small" disabled={busy} onClick={approveSelected}>
                  Approve {selected.size}
                </button>
              )}
              <span className="rc-count ok" title="Reviewed transactions">
                {detail.lines.length - toReview} <ShieldCheck size={15} strokeWidth={1.8} />
              </span>
              <span className="rc-count" title="Transactions waiting for review">
                {toReview} <Clock size={15} strokeWidth={1.8} />
              </span>
              <span className="lg-menu-wrap">
                <button
                  type="button"
                  className={`rc-round ${filter !== "all" ? "on" : ""}`}
                  title="Filter by status"
                  onClick={(e) => openMenu(e, "filter")}
                >
                  <Filter size={17} strokeWidth={1.6} />
                </button>
                {menu === "filter" && (
                  <div className="lg-menu">
                    {FILTERS.map((f) => (
                      <button
                        type="button"
                        key={f.id}
                        className={filter === f.id ? "active" : ""}
                        onClick={() => setFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
              </span>
              {editable && (
                <button type="button" className="rc-round" title="Add Transaction" onClick={() => setDialog("add")}>
                  <Plus size={18} strokeWidth={1.7} />
                </button>
              )}
            </div>

            {error && <div className="rc-error" role="alert">{error}</div>}
            {detail.status === "out_of_balance" && (
              <div className="rc-error" role="alert">
                The books changed after this was finalized, so it no longer matches. Reconfigure and finalize it again.
              </div>
            )}
            {stateNote && (
              <div className="rc-note">
                <Check size={14} strokeWidth={3} /> {stateNote}
              </div>
            )}
            {covered && (
              <div className="rc-note">
                <Check size={14} strokeWidth={3} /> Covered by the {longMonth(detail.covered_by)} reconciliation.
              </div>
            )}
            {detail.covers_history && (
              <div className="rc-note">
                This account's first reconciliation, so it covers all its history through {longMonth(detail.month)}.
              </div>
            )}
            {detail.locked && (
              <div className="rc-note">{longMonth(detail.month)} is locked, so this reconciliation can't be changed.</div>
            )}

            <div className="rc-table-wrap">
              <table className="rc-tx">
                <thead>
                  <tr>
                    <th className="check">
                      <KiraCheckbox
                        aria-label="Select all"
                        disabled={!editable || selectable.length === 0}
                        checked={allSelected}
                        indeterminate={!allSelected && selected.size > 0}
                        onChange={() =>
                          setSelected(allSelected ? new Set() : new Set(selectable.map((l: any) => l.transaction_id)))
                        }
                      />
                    </th>
                    <th className="date">
                      <button
                        type="button"
                        onClick={() => setSort(sort === "date_asc" ? "date_desc" : "date_asc")}
                      >
                        Date {sort === "date_desc" ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
                      </button>
                    </th>
                    <th className="party">Party</th>
                    <th className="source">Source</th>
                    <th className="category">
                      <button type="button" onClick={() => setSort("category")}>
                        Category <ChevronDown size={12} />
                      </button>
                    </th>
                    <th className="num">Amount</th>
                    <th className="status">Status</th>
                    <th className="go" />
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((l: any, i: number) => {
                    const review = l.review_status === "needs_review";
                    const flagged = l.matched === false;
                    const statusText = flagged
                      ? "On the ledger, not on the statement"
                      : l.statement_date
                      ? `On the statement as ${l.statement_date}`
                      : review
                      ? "Waiting for review"
                      : l.matched
                      ? "Matched to the statement"
                      : "Reviewed";
                    return (
                      <tr key={`${l.transaction_id ?? "j"}-${i}`} className={flagged ? "flagged" : ""}>
                        <td className="check">
                          <KiraCheckbox
                            aria-label={`Select ${l.party}`}
                            disabled={!editable || !l.transaction_id}
                            checked={selected.has(l.transaction_id)}
                            onChange={() => toggleSelected(l.transaction_id)}
                          />
                        </td>
                        <td className="date">
                          {shortDate(l.date)}
                          {detail.covers_history && <small>{l.date.slice(0, 4)}</small>}
                        </td>
                        <td className="party">
                          <button
                            type="button"
                            className="rc-party"
                            disabled={!l.transaction_id}
                            onClick={() => onInspectTxn(l.transaction_id)}
                          >
                            <span className="rc-avatar" style={{ background: l.party_color || "#223358" }}>
                              {String(l.party || "?").charAt(0)}
                            </span>
                            <span className="rc-party-text">
                              <b>{l.party}</b>
                              <small>{l.memo}</small>
                            </span>
                            {l.transaction_id && <ChevronDown size={14} strokeWidth={1.7} />}
                          </button>
                        </td>
                        <td className="source">
                          <span className={`rc-source ${l.is_transfer ? "double" : ""}`} title={detail.account.name}>
                            <i>{detail.account.name.charAt(0)}</i>
                            {l.is_transfer && <i>{detail.account.name.charAt(0)}</i>}
                          </span>
                        </td>
                        <td className="category">
                          <span className="rc-cat">
                            {l.is_transfer ? <Landmark size={14} strokeWidth={1.6} /> : <Tag size={14} strokeWidth={1.6} />}
                            {editable && l.transaction_id ? (
                              <select
                                value={l.category_id || ""}
                                disabled={busy}
                                onChange={(e) => changeCategory(l.transaction_id, Number(e.target.value))}
                              >
                                <option value="">Uncategorized</option>
                                {categoryOptions.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <em>{l.category || "Uncategorized"}</em>
                            )}
                          </span>
                        </td>
                        <td className={`num amount ${l.amount < 0 ? "out" : ""}`}>{fmtCents(l.amount)}</td>
                        <td className="status">
                          <span className={`rc-ring ${flagged || review ? "warn" : ""}`} title={statusText}>
                            <ShieldCheck size={15} strokeWidth={1.7} />
                          </span>
                        </td>
                        <td className="go">
                          {l.transaction_id && (
                            <button type="button" title="Open transaction" onClick={() => onInspectTxn(l.transaction_id)}>
                              <ChevronRight size={16} strokeWidth={1.8} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="rc-end">
                {sorted.length === 0 ? `No transactions in ${longMonth(detail.month)}` : "End of Transaction List"}
              </div>
            </div>
          </div>
        </section>

        {panelOpen ? (
          <aside className="rc-panel">
            <div className="rc-panel-tabs" style={{ background: color }}>
              {panelTabs.map(({ id, title, Icon, badge }) => (
                <button
                  type="button"
                  key={id}
                  title={title}
                  className={activeTab === id ? "active" : ""}
                  onClick={() => setTab(id)}
                >
                  <Icon size={18} strokeWidth={1.6} />
                  {Boolean(badge) && <small>{badge}</small>}
                </button>
              ))}
              <button type="button" title="Hide panel" onClick={() => setPanelOpen(false)}>
                <Minimize2 size={16} strokeWidth={1.6} />
              </button>
            </div>

            <div className="rc-panel-body">
              {activeTab === "summary" && (
                <>
                  {!hasStatement && editable && (
                    <div className="rc-panel-card rc-agent">
                      <div>
                        <Sparkles size={16} strokeWidth={1.7} /> Have Kira reconcile for you.
                      </div>
                      <button type="button" className="rc-wide-btn" onClick={() => fileInput.current?.click()}>
                        <Upload size={14} strokeWidth={1.8} /> Add Statement
                      </button>
                    </div>
                  )}
                  <div className="rc-panel-card rc-summary">
                    <h4>Reconciliation Summary</h4>
                    <p className="major">
                      <span>Ending Bank Balance</span>
                      <b>{detail.bank.closing === null ? "-" : fmtCents(detail.bank.closing)}</b>
                    </p>
                    <p>
                      <span>Opening Bank Balance</span>
                      <b>{fmtCents(bankOpening)}</b>
                    </p>
                    <p>
                      <span>Net Transactions per Bank</span>
                      <b>{bankNet === null ? "-" : fmtCents(bankNet)}</b>
                    </p>
                    <p className="major" title="Kira has no pending transactions, so nothing is ever unsettled.">
                      <span>Unsettled Transactions</span>
                      <b>{fmtCents(0)}</b>
                    </p>
                    <p className={`major ${difference ? "bad" : ""}`}>
                      <span>Unreconciled Difference</span>
                      <b>{difference === null ? "-" : fmtCents(difference)}</b>
                    </p>
                    <p className="major total">
                      <span>Ending Ledger Balance</span>
                      <b>{fmtCents(detail.ledger.closing)}</b>
                    </p>
                  </div>
                  <div className="rc-panel-card rc-attach">
                    <h4>Attachments</h4>
                    {hasStatement && (
                      <button type="button" className="rc-attach-file" onClick={() => setDialog("details")}>
                        <FileText size={15} strokeWidth={1.6} /> {detail.statement_name}
                      </button>
                    )}
                    {detail.statement_reader && detail.statement_reader !== "rules" && (
                      <small>Read with AI. Check its figures against the statement.</small>
                    )}
                    {editable && (
                      <button type="button" className="rc-drop" onClick={() => fileInput.current?.click()}>
                        <FileText size={17} strokeWidth={1.5} /> Browse or Drag & Drop
                      </button>
                    )}
                    {!hasStatement && !editable && <small>No statement was attached.</small>}
                  </div>
                </>
              )}

              {activeTab === "flags" && (
                <>
                  {flagCount === 0 && detail.completed.length === 0 && (
                    <div className="rc-panel-card rc-empty-note">
                      {hasStatement ? "No flags. The statement and the ledger agree." : "Add a statement to see flags."}
                    </div>
                  )}
                  {detail.statement_only.length > 0 && (
                    <>
                      <div className="rc-panel-card rc-flag-head">
                        <h4>
                          <Clock size={15} strokeWidth={1.8} /> {detail.statement_only.length} Missing Transaction
                          {detail.statement_only.length > 1 ? "s" : ""}
                        </h4>
                        <small>Transactions found in statement but not in ledger</small>
                        {editable && (
                          <button type="button" className="rc-mini-btn" disabled={busy} onClick={createAll}>
                            <Plus size={14} strokeWidth={1.8} /> Create Transactions
                          </button>
                        )}
                      </div>
                      {detail.statement_only.map((l: any) => (
                        <div className="rc-panel-card rc-flag" key={l.index}>
                          <div className="rc-flag-row">
                            <span>{shortDate(l.date)}</span>
                            <i>
                              <Pencil size={11} strokeWidth={1.7} />
                            </i>
                            <b title={l.party}>{l.party}</b>
                            <em>{fmtCents(l.amount)}</em>
                          </div>
                          {editable && (
                            <div className="rc-flag-row actions">
                              <button
                                type="button"
                                className="rc-mini-btn"
                                disabled={busy}
                                onClick={() => createTransaction(l)}
                              >
                                <Plus size={14} strokeWidth={1.8} /> Create Transaction
                              </button>
                              <span className="lg-menu-wrap">
                                <button type="button" className="rc-flag-more" title="More" onClick={(e) => openMenu(e, l.index)}>
                                  <MoreVertical size={15} strokeWidth={1.7} />
                                </button>
                                {menu === l.index && (
                                  <div className="lg-menu">
                                    <button type="button" onClick={() => dismissFlag(l, true)}>
                                      Dismiss
                                    </button>
                                  </div>
                                )}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                  {notOnStatement.length > 0 && (
                    <div className="rc-panel-card rc-flag-head">
                      <h4>
                        <Flag size={14} strokeWidth={1.8} /> {notOnStatement.length} Not on Statement
                      </h4>
                      <small>Ledger transactions the statement doesn't show</small>
                      {notOnStatement.map((l: any, i: number) => (
                        <div className="rc-flag-row plain" key={i}>
                          <span>{shortDate(l.date)}</span>
                          <b title={l.party}>{l.party}</b>
                          <em>{fmtCents(l.amount)}</em>
                        </div>
                      ))}
                    </div>
                  )}
                  {dateMismatches.length > 0 && (
                    <div className="rc-panel-card rc-flag-head">
                      <h4>
                        <CalendarDays size={14} strokeWidth={1.8} /> {dateMismatches.length} Date Mismatch
                        {dateMismatches.length > 1 ? "es" : ""}
                      </h4>
                      <small>Matched, but dated differently on the statement</small>
                      {dateMismatches.map((l: any, i: number) => (
                        <div className="rc-flag-row plain" key={i}>
                          <span>{shortDate(l.date)}</span>
                          <b title={l.party}>{l.party}</b>
                          <em>{shortDate(l.statement_date)}</em>
                        </div>
                      ))}
                    </div>
                  )}
                  {detail.completed.length > 0 && (
                    <div className="rc-panel-card rc-completed">
                      <button type="button" onClick={() => setCompletedOpen((v) => !v)}>
                        <span>
                          <Check size={11} strokeWidth={3.5} />
                        </span>
                        {detail.completed.length} Completed
                        {completedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                      {completedOpen &&
                        detail.completed.map((l: any) => (
                          <div className="rc-flag-row plain" key={l.index}>
                            <span>{shortDate(l.date)}</span>
                            <b title={l.party}>{l.party}</b>
                            {l.resolution === "dismissed" && editable ? (
                              <button type="button" className="rc-restore" onClick={() => dismissFlag(l, false)}>
                                Restore
                              </button>
                            ) : (
                              <em>{l.resolution === "dismissed" ? "Dismissed" : fmtCents(l.amount)}</em>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                  {aiFlags.filter((f) => !f.resolvedAt).length > 0 && (
                    <div className="rc-panel-card rc-flag-head">
                      <h4>
                        <Sparkles size={14} strokeWidth={1.8} /> {aiFlags.filter((f) => !f.resolvedAt).length} AI Reconciliation Flag
                        {aiFlags.filter((f) => !f.resolvedAt).length > 1 ? "s" : ""}
                      </h4>
                      <small>Detected by Kira AI Bookkeeper</small>
                      {aiFlags
                        .filter((f) => !f.resolvedAt)
                        .map((f) => {
                          const tx =
                            f.potentialDuplicateDetails?.transaction ||
                            f.potentialMismatchDetails?.transaction;
                          return (
                            <div key={f.flagId} className="rc-flag-row" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                              <span>{f.flagType}</span>
                              <b title={tx?.description}>{tx?.description || f.flagId}</b>
                              <em>{tx?.amount?.formatted || ""}</em>
                              <div style={{ display: "flex", gap: 6, width: "100%", marginTop: 2 }}>
                                <button
                                  type="button"
                                  className="rc-mini-btn"
                                  onClick={() =>
                                    api(`/api/reconciliation-flags/${f.flagId}/resolve`, {
                                      method: "POST",
                                      body: JSON.stringify({ resolutionType: "Resolved" }),
                                    }).then(() => {
                                      loadAiFlags();
                                      onChanged("Resolved AI reconciliation flag.");
                                    })
                                  }
                                >
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  className="rc-restore"
                                  onClick={() =>
                                    api(`/api/reconciliation-flags/${f.flagId}/resolve`, {
                                      method: "POST",
                                      body: JSON.stringify({ resolutionType: "Dismissed" }),
                                    }).then(() => {
                                      loadAiFlags();
                                      onChanged("Dismissed AI reconciliation flag.");
                                    })
                                  }
                                >
                                  Dismiss
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </>
              )}

              {activeTab === "comments" && (
                <div className="rc-panel-card rc-comments">
                  <h4>Comments</h4>
                  {detail.comments.length === 0 && <small>No comments yet.</small>}
                  {detail.comments.map((c: any, i: number) => (
                    <div className="rc-comment" key={i}>
                      <b>{c.by}</b>
                      <small>{eventDate(c.at)}</small>
                      <p>{c.text}</p>
                    </div>
                  ))}
                  {started ? (
                    <form onSubmit={postComment}>
                      <textarea
                        aria-label="Write a comment"
                        placeholder="Write a comment…"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                      />
                      <button type="submit" className="rc-mini-btn" disabled={busy || !comment.trim()}>
                        Post
                      </button>
                    </form>
                  ) : (
                    <small>Start this reconciliation to comment on it.</small>
                  )}
                </div>
              )}

              {activeTab === "activity" && (
                <div className="rc-panel-card rc-activity">
                  <h4>Activity</h4>
                  {detail.activity.length === 0 && <small>Nothing has happened yet.</small>}
                  {[...detail.activity].reverse().map((e: any, i: number) => (
                    <div className="rc-pop-event" key={i}>
                      <span className={e.kind === "finalized" ? (hasStatement ? "done" : "done manual") : "step"}>
                        {e.kind === "finalized" ? <Check size={10} strokeWidth={3.5} /> : <Pencil size={9} strokeWidth={2} />}
                      </span>
                      <div>
                        <b>
                          {EVENT_TEXT[e.kind] || e.kind} by {e.by}
                        </b>
                        <small>
                          {eventDate(e.at)}
                          {e.text ? ` · ${e.text}` : ""}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        ) : (
          <button type="button" className="rc-round white rc-panel-show" title="Show panel" onClick={() => setPanelOpen(true)}>
            <FileText size={17} strokeWidth={1.6} />
          </button>
        )}
      </div>
      {readyRows.length > 0 && (
        <ReadyPrompt
          count={readyRows.length}
          accountName={detail.account.name}
          placement="right"
          onIgnore={onIgnoreReady}
          onReview={() => onOpen({ accountId: detail.account.id, month: readyRows[0].month })}
        />
      )}
    </div>
  );
};
