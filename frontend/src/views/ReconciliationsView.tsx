import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Download,
  Info,
  Landmark,
  PenLine,
  Pencil,
  Scale,
  ShieldCheck,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { api, ApiError, getCategoryColor } from "../api";
import {
  AccountPickerDialog,
  fileBase64,
  isUnreadable,
  longMonth,
  ReadyPrompt,
  statementBody,
  StatementDetailsModal,
  WelcomeDialog,
  wasWelcomed,
} from "../components/ReconcileDialogs";
import { Period, periodRange, ReconcileTarget } from "../routing";
import "../reconciliations.css";
import { RingLogo } from "../components/RingLogo";
import { addStatement, assignVaultAccount, finalizeReconciliation, getReconciliation, listReconciliations, saveReconciliation, uploadToVault } from "../graphql/statements";
import { LIVE_CHANGE_EVENT } from "../graphql/live";
import { SkeletonTableRows } from "../components/Skeleton";

interface Props {
  period: Period;
  /** Incremented by the header's Start Reconciliation button. */
  startSignal: number;
  /** Incremented by the header's How Reconciliations Work item. */
  helpSignal: number;
  sortByName: boolean;
  /** The account just finalized, to offer the next one that's ready. */
  readyAccount: number | null;
  onIgnoreReady: () => void;
  onOpen: (target: ReconcileTarget) => void;
  onChanged: (msg?: string) => void;
  onError: (msg: string) => void;
}

const TIMELINE_MONTHS = 13;
const OPEN_DRAFT = ["draft", "out_of_balance"];

function monthLabel(m: string) {
  const d = new Date(`${m}-01T00:00:00`);
  const short = d.toLocaleDateString("en-US", { month: "short" });
  return d.getMonth() === 0 ? `${short} '${String(d.getFullYear()).slice(2)}` : short;
}

function shiftMonth(month: string, delta: number) {
  const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Who drafted and changed it, as one line: Kira for a statement, people for their edits. */
export function editorsOf(events: any[]) {
  const names: string[] = [];
  const add = (name: string) => name && !names.includes(name) && names.push(name);
  if (events.some((e) => e.kind === "statement" || e.kind === "drafted")) add("Kira");
  events.filter((e) => e.kind === "edited" || e.kind === "started").forEach((e) => add(e.by));
  return names.join(" and ");
}

export const eventDate = (iso: string) =>
  new Date(`${iso}Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export const reportUrl = (accountId: number, month: string) =>
  `/api/reconciliations/${accountId}/${month}/report.pdf`;

/** A CSV in the format Kira reads, built from the books, for trying the statement flow. */
export function downloadSampleStatement(detail: any) {
  const sign = detail.account.subtype === "bank" ? 1 : -1;
  // A first reconciliation lists all its history, but a statement covers one month.
  const lines = detail.lines.filter((l: any) => l.date.slice(0, 7) === detail.month);
  const net = lines.reduce((total: number, l: any) => total + l.amount, 0);
  let running = Math.round((detail.ledger.closing - sign * net) * 100) / 100;
  const rows = lines.map((l: any) => {
    running = Math.round((running + sign * l.amount) * 100) / 100;
    return `${l.date},"${String(l.party).replace(/"/g, "'")}",${l.amount},${running}`;
  });
  const blob = new Blob([["Date,Description,Amount,Balance", ...rows].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sample-statement-${detail.account.code}-${detail.month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const CircleIcon: React.FC<{ row: any }> = ({ row }) => {
  if (row.status === "finalized") return <Check size={11} strokeWidth={3.5} />;
  if (row.status === "out_of_balance") return <AlertTriangle size={10} strokeWidth={2.5} />;
  if (row.status === "draft") return row.has_statement ? <Wand2 size={11} strokeWidth={2.2} /> : <Pencil size={10} strokeWidth={2} />;
  return null;
};

const CirclePopover: React.FC<{ accountId: number; row: any }> = ({ accountId, row }) => {
  const finalized = [...row.events].reverse().find((e: any) => e.kind === "finalized");
  const editors = editorsOf(row.events);
  const lastEdit = [...row.events].reverse().find((e: any) => e.kind !== "finalized");
  return (
  <div className="rc-pop" role="tooltip">
    <div className="rc-pop-title">{longMonth(row.month)}</div>
    {finalized && row.status === "finalized" && (
      <div className="rc-pop-event">
        <span className={row.has_statement ? "done" : "done manual"}>
          <Check size={10} strokeWidth={3.5} />
        </span>
        <div>
          <b>Finalized by {finalized.by}</b>
          <small>{eventDate(finalized.at)}</small>
        </div>
      </div>
    )}
    {editors && lastEdit && (
      <div className="rc-pop-event">
        <span className="step">
          <Pencil size={9} strokeWidth={2} />
        </span>
        <div>
          <b>Edited by {editors}</b>
          <small>{eventDate(lastEdit.at)}</small>
        </div>
      </div>
    )}
    {row.source === "seed" && <div className="rc-pop-note">Demo history. No statement was checked.</div>}
    <a
      className="rc-pop-download"
      href={reportUrl(accountId, row.month)}
      download
      onClick={(e) => e.stopPropagation()}
    >
      <Download size={13} strokeWidth={1.8} /> Download PDF
    </a>
  </div>
  );
};

/** What an account needs next: its oldest open draft, or the month after its last finished one. */
function nextStep(rows: any[]) {
  const draft = rows.find((r) => OPEN_DRAFT.includes(r.status));
  if (draft) return { month: draft.month, kind: "finalize" as const, row: draft };
  const lastDone = rows.reduce((found, r, i) => (r.status === "finalized" ? i : found), -1);
  const next = rows.slice(lastDone + 1).find((r) => r.status === "not_started");
  if (next) return { month: next.month, kind: "add" as const, row: next };
  return null;
}

export const ReconciliationsView: React.FC<Props> = ({
  period,
  startSignal,
  helpSignal,
  sortByName,
  readyAccount,
  onIgnoreReady,
  onOpen,
  onChanged,
  onError,
}) => {
  const [data, setData] = useState<{ accounts: any[]; rows: any[] }>({ accounts: [], rows: [] });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<{ accountId: number | null; month?: string } | null>(null);
  const [dropOn, setDropOn] = useState<number | null>(null);
  const [working, setWorking] = useState<number | null>(null);
  const [invalidRow, setInvalidRow] = useState<number | null>(null);
  const cancelled = useRef(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [matching, setMatching] = useState(false);
  const [askFor, setAskFor] = useState<any[]>([]);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "no_activity" | "not_started" | "drafts" | "finalized">("all");
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(() => !wasWelcomed());
  const [batchOp, setBatchOp] = useState<{
    kind: "export";
    done: number;
    total: number;
    complete: boolean;
  } | null>(null);
  const [finalizeModal, setFinalizeModal] = useState<{
    rows: any[];
    phase: "confirm" | "running" | "error";
    doneKeys: Set<string>;
    activeKey: string | null;
    failed: { key: string; accountId: number; month: string; message: string } | null;
  } | null>(null);
  const batchCancelled = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<number | null>(null);

  // A quarter or year view reads as its last month that has begun.
  const months = [...new Set(data.rows.map((r) => r.month))].sort();
  const end = periodRange(period).end.slice(0, 7);
  const month = months.includes(end) ? end : months.filter((m) => m <= end).pop() || end;
  const timeline = Array.from({ length: TIMELINE_MONTHS }, (_, i) => shiftMonth(month, i - TIMELINE_MONTHS + 1));

  const loadList = () =>
    listReconciliations()
      .then(setData)
      .finally(() => setLoading(false));
  // A teammate, or another tab, reconciled or finalized something.
  useEffect(() => {
    const reload = () => loadList().catch(() => undefined);
    window.addEventListener(LIVE_CHANGE_EVENT, reload);
    return () => window.removeEventListener(LIVE_CHANGE_EVENT, reload);
  }, []);

  useEffect(() => {
    loadList().catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load reconciliations."));
  }, []);

  useEffect(() => {
    if (startSignal > 0) setModal({ accountId: null });
  }, [startSignal]);

  useEffect(() => {
    if (helpSignal > 0) setWelcome(true);
  }, [helpSignal]);

  // A file dropped anywhere that isn't an account row goes to the Vault, which works out
  // the account. Rows handle their own drops.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes("Files"));
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDraggingFiles(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDraggingFiles(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDraggingFiles(false);
      const onRow = (e.target as Element | null)?.closest?.(".rc-row");
      const files = [...(e.dataTransfer?.files || [])];
      if (!onRow && files.length) sendToVault(files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (menuFor === null) return;
    const close = () => setMenuFor(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuFor]);

  const rowFor = (accountId: number, m: string) =>
    data.rows.find((r) => r.account_id === accountId && r.month === m);
  const thisMonth = data.accounts.map((a) => rowFor(a.id, month)).filter(Boolean);
  const count = (s: string) => thisMonth.filter((r) => r.status === s).length;
  const active = thisMonth.length - count("no_activity") - count("covered");
  const label = longMonth(month).split(" ")[0];

  /** One file at a time, so the timeline fills in as each finishes. */
  async function sendStatements(files: File[], accountId: number) {
    setError(null);
    setInvalidRow(null);
    cancelled.current = false;
    setWorking(accountId);
    for (const file of files) {
      if (cancelled.current) break;
      try {
        const body = await statementBody(file);
        if (body === null) {
          onError("Invalid Document");
          setError(`${file.name} isn't a CSV, PDF or image statement.`);
          setInvalidRow(accountId);
          continue;
        }
        await addStatement(accountId, body);
        await loadList();
        onChanged(`Reconciliation complete for ${file.name}`);
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "That file couldn't be read.";
        setError(`${file.name}: ${message}`);
        if (isUnreadable(message)) {
          onError("Invalid Document");
          setInvalidRow(accountId);
        }
      }
    }
    setWorking(null);
  }

  function reportDocument(doc: any) {
    if (doc.status === "matched") onChanged(`Reconciliation complete for ${doc.filename} (${doc.account.name})`);
    else if (doc.status === "stored") onChanged(`Saved ${doc.filename} to the Vault`);
    else if (doc.status === "refused") {
      setError(`${doc.filename}: ${doc.note}`);
      if (isUnreadable(doc.note)) onError("Invalid Document");
    }
  }

  async function sendToVault(files: File[]) {
    setError(null);
    setMatching(true);
    const unsure = [];
    for (const file of files) {
      try {
        const doc = await uploadToVault({ filename: file.name, file_base64: await fileBase64(file) });
        if (doc.status === "needs_account") unsure.push(doc);
        reportDocument(doc);
        await loadList();
      } catch (e) {
        const message = e instanceof ApiError ? e.message : `${file.name} couldn't be uploaded.`;
        setError(`${file.name}: ${message}`);
        onError("Invalid Document");
      }
    }
    setMatching(false);
    if (unsure.length) setAskFor((current) => [...current, ...unsure]);
  }

  async function assignAccount(doc: any, accountId: number) {
    setAskFor((current) => current.filter((d) => d.id !== doc.id));
    setMatching(true);
    try {
      const next = await assignVaultAccount(doc.id, accountId);
      reportDocument(next);
      await loadList();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Try again.");
    } finally {
      setMatching(false);
    }
  }

  function chooseFile(accountId: number) {
    uploadFor.current = accountId;
    fileInput.current?.click();
  }

  async function saveFigures(accountId: number, figures: any) {
    const target = { accountId, month: modal?.month || month };
    await saveReconciliation(target.accountId, target.month, figures);
    setModal(null);
    onChanged("Reconciliation drafted.");
    onOpen(target);
  }

  async function sampleStatement(accountId: number, m: string) {
    downloadSampleStatement(await getReconciliation(accountId, m));
  }

  const accounts = [...data.accounts].sort((a, b) =>
    sortByName ? a.name.localeCompare(b.name) : a.code.localeCompare(b.code)
  );
  const displayedAccounts = accounts.filter((a) => {
    if (statusFilter === "all") return true;
    const st = rowFor(a.id, month)?.status || "no_activity";
    if (statusFilter === "no_activity") return st === "no_activity" || st === "covered";
    if (statusFilter === "not_started") return st === "not_started";
    if (statusFilter === "drafts") return st === "draft" || st === "out_of_balance";
    if (statusFilter === "finalized") return st === "finalized";
    return true;
  });
  const toggleStatusFilter = (next: "no_activity" | "not_started" | "drafts" | "finalized") =>
    setStatusFilter((cur) => (cur === next ? "all" : next));

  const readyRows = readyAccount
    ? data.rows.filter((r) => r.account_id === readyAccount && r.status === "draft" && r.balanced)
    : [];
  const readyName = data.accounts.find((a) => a.id === readyAccount)?.name;
  const rowKey = (r: { account_id: number; month: string }) => `${r.account_id}:${r.month}`;
  // All balanced drafts across accounts & months (oldest month first per account), matching Kira' finalizeAll scope.
  const readyToFinalize = accounts.flatMap((a) =>
    data.rows
      .filter((r) => r.account_id === a.id && r.status === "draft" && r.balanced)
      .sort((x, y) => x.month.localeCompare(y.month))
  );
  const exportableThisMonth = thisMonth.filter((r) => r.status === "finalized");

  function openBatchFinalize() {
    if (!readyToFinalize.length || batchOp || finalizeModal) return;
    setError(null);
    batchCancelled.current = false;
    setFinalizeModal({
      rows: readyToFinalize,
      phase: "confirm",
      doneKeys: new Set(),
      activeKey: null,
      failed: null,
    });
  }

  async function confirmBatchFinalize() {
    if (!finalizeModal || finalizeModal.phase === "running") return;
    const pending = finalizeModal.rows.filter((r) => !finalizeModal.doneKeys.has(rowKey(r)));
    batchCancelled.current = false;
    setFinalizeModal((prev) =>
      prev ? { ...prev, phase: "running", failed: null, activeKey: pending[0] ? rowKey(pending[0]) : null } : null
    );
    let completed = finalizeModal.doneKeys.size;
    for (const r of pending) {
      if (batchCancelled.current) break;
      const key = rowKey(r);
      setFinalizeModal((prev) => (prev ? { ...prev, activeKey: key } : null));
      try {
        await finalizeReconciliation(r.account_id, r.month);
        completed += 1;
        setFinalizeModal((prev) => {
          if (!prev) return null;
          const nextDone = new Set(prev.doneKeys);
          nextDone.add(key);
          return { ...prev, doneKeys: nextDone };
        });
      } catch (e: any) {
        loadList().catch(() => undefined);
        const msg = e instanceof ApiError ? e.message : e?.message || "Unable to finalize";
        setFinalizeModal((prev) =>
          prev
            ? {
                ...prev,
                phase: "error",
                activeKey: null,
                failed: { key, accountId: r.account_id, month: r.month, message: msg },
              }
            : null
        );
        return;
      }
    }
    await loadList().catch(() => undefined);
    if (batchCancelled.current) {
      onChanged(`Stopped after ${completed} of ${finalizeModal.rows.length} reconciliations.`);
      setFinalizeModal(null);
    } else {
      onChanged(`Finalized ${completed} ${completed === 1 ? "reconciliation" : "reconciliations"}`);
      setFinalizeModal(null);
    }
  }

  async function runBatchExport() {
    if (!exportableThisMonth.length || batchOp) return;
    setError(null);
    batchCancelled.current = false;
    setBatchOp({ kind: "export", done: 0, total: exportableThisMonth.length, complete: false });
    let completed = 0;
    try {
      for (const r of exportableThisMonth) {
        if (batchCancelled.current) break;
        const resp = await fetch(`/api/reconciliations/${r.account_id}/${encodeURIComponent(r.month)}/report.pdf`, {
          credentials: "same-origin",
        });
        if (!resp.ok) throw new Error("Unable to download reconciliation report");
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const acct = data.accounts.find((a) => a.id === r.account_id);
        const a = document.createElement("a");
        a.href = url;
        a.download = `reconciliation-${acct?.code || r.account_id}-${r.month}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        completed += 1;
        setBatchOp({ kind: "export", done: completed, total: exportableThisMonth.length, complete: false });
      }
      if (batchCancelled.current) {
        setBatchOp(null);
      } else {
        setBatchOp({ kind: "export", done: completed, total: exportableThisMonth.length, complete: true });
        onChanged(`Exported ${completed} ${completed === 1 ? "reconciliation report" : "reconciliation reports"}`);
        window.setTimeout(() => setBatchOp(null), 550);
      }
    } catch (e: any) {
      setBatchOp(null);
      onError(e?.message || "Unable to download reconciliation report");
    }
  }

  return (
    <div className="rc-page">
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.pdf,.png,.jpg,.jpeg,text/csv,application/pdf,image/png,image/jpeg"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = "";
          if (files.length && uploadFor.current) sendStatements(files, uploadFor.current);
        }}
      />
      {modal && (
        <StatementDetailsModal
          accounts={data.accounts}
          month={modal.month || month}
          accountId={modal.accountId}
          isStart
          onCancel={() => setModal(null)}
          onSubmit={saveFigures}
        />
      )}
      {welcome && <WelcomeDialog onClose={() => setWelcome(false)} />}
      {askFor.length > 0 && (
        <AccountPickerDialog
          filename={askFor[0].filename}
          accounts={data.accounts}
          onPick={(accountId) => assignAccount(askFor[0], accountId)}
          onSkip={() => setAskFor((current) => current.slice(1))}
        />
      )}
      {draggingFiles && (
        <div className="rc-drop-all" aria-hidden="true">
          <span>Drop on an account, or anywhere to let Kira work out which one</span>
        </div>
      )}
      {matching && (
        <div className="rc-note rounded" role="status">
          Reading your statement…
        </div>
      )}

      <div className="rc-stats">
        <button
          type="button"
          className={`rc-stat ${statusFilter === "no_activity" ? "active" : ""}`}
          aria-pressed={statusFilter === "no_activity"}
          onClick={() => toggleStatusFilter("no_activity")}
        >
          <span className="rc-stat-info" title="Accounts with nothing to reconcile this month">
            <Info size={15} strokeWidth={1.5} />
          </span>
          <b>{count("no_activity")}</b>
          <span>No Activity</span>
        </button>
        <button
          type="button"
          className={`rc-stat ${statusFilter === "not_started" ? "active" : ""}`}
          aria-pressed={statusFilter === "not_started"}
          onClick={() => toggleStatusFilter("not_started")}
        >
          <Clock className="rc-stat-art" size={105} strokeWidth={1.6} />
          <b>{count("not_started")}</b>
          <span>Not Started for {label}</span>
        </button>
        <button
          type="button"
          className={`rc-stat ${statusFilter === "drafts" ? "active" : ""}`}
          aria-pressed={statusFilter === "drafts"}
          onClick={() => toggleStatusFilter("drafts")}
        >
          <PenLine className="rc-stat-art" size={105} strokeWidth={1.6} />
          <b>{count("draft") + count("out_of_balance")}</b>
          <span>Drafts for {label}</span>
        </button>
        <button
          type="button"
          className={`rc-stat ${statusFilter === "finalized" ? "active" : ""}`}
          aria-pressed={statusFilter === "finalized"}
          onClick={() => toggleStatusFilter("finalized")}
        >
          <ShieldCheck className="rc-stat-art" size={105} strokeWidth={1.6} />
          <b>
            {count("finalized")} <small>/ {active}</small>
          </b>
          <span>Finalized for {label}</span>
        </button>
      </div>

      {error && (
        <div className="rc-error rounded" role="alert">
          {error}
        </div>
      )}

      {(readyToFinalize.length > 0 || exportableThisMonth.length > 0) && (
        <div className="rc-batch-bar">
          {readyToFinalize.length > 0 && (
            <button
              type="button"
              className="rc-pill teal small"
              disabled={Boolean(batchOp || finalizeModal)}
              onClick={openBatchFinalize}
            >
              <ShieldCheck size={14} strokeWidth={2} /> Finalize {readyToFinalize.length} Ready
            </button>
          )}
          {exportableThisMonth.length > 0 && (
            <button
              type="button"
              className="rc-pill white small"
              disabled={Boolean(batchOp || finalizeModal)}
              onClick={runBatchExport}
            >
              <Download size={14} strokeWidth={1.8} /> Export {exportableThisMonth.length} {exportableThisMonth.length === 1 ? "Report" : "Reports"}
            </button>
          )}
        </div>
      )}

      {finalizeModal &&
        createPortal(
          <div
            className="rc-overlay"
            onMouseDown={(e) => e.target === e.currentTarget && finalizeModal.phase !== "running" && setFinalizeModal(null)}
          >
            <div className="rc-dialog rc-batch-finalize-dialog" role="dialog" aria-modal="true" aria-label="Finalize Reconciliations">
              <div className="rc-dialog-band">
                <Scale size={20} strokeWidth={1.7} />
                Finalize Reconciliations
              </div>
              <p className="rc-batch-prompt">
                Would you like to finalize all the reconciliations below, if they don’t have a difference?
              </p>
              {finalizeModal.phase === "running" && (
                <div className="rc-batch-progress">
                  <div className="rc-batch-track">
                    <div
                      className="rc-batch-fill"
                      style={{
                        width: `${Math.round((finalizeModal.doneKeys.size / Math.max(1, finalizeModal.rows.length)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              <div className="rc-batch-list">
                {finalizeModal.rows.map((r) => {
                  const key = rowKey(r);
                  const acct = data.accounts.find((a) => a.id === r.account_id);
                  const done = finalizeModal.doneKeys.has(key);
                  const failed = finalizeModal.failed?.key === key;
                  const active = finalizeModal.phase === "running" && finalizeModal.activeKey === key;
                  const stateClass = done ? "success" : failed ? "error" : "";
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`rc-batch-row ${stateClass}`}
                      disabled={finalizeModal.phase === "running"}
                      onClick={() => {
                        setFinalizeModal(null);
                        onOpen({ accountId: r.account_id, month: r.month });
                      }}
                    >
                      <span className="rc-batch-row-main">
                        <b>{acct?.name || `Account #${r.account_id}`}</b>
                        <small>{longMonth(r.month)}</small>
                      </span>
                      <span className={`rc-batch-row-status ${stateClass}`}>
                        {done ? (
                          <>
                            <CheckCircle2 size={15} strokeWidth={2} /> Finalized
                          </>
                        ) : failed ? (
                          <>
                            <AlertTriangle size={15} strokeWidth={2} /> Unable to finalize
                          </>
                        ) : active ? (
                          <>
                            <RingLogo position="Unset" diameter={18} /> Attempting to finalize…
                          </>
                        ) : finalizeModal.phase === "running" ? (
                          "Waiting…"
                        ) : (
                          <>
                            <CheckCircle2 size={15} strokeWidth={2} /> No difference
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              {finalizeModal.failed && (
                <div className="rc-dialog-error pad" role="alert">
                  {finalizeModal.failed.message}
                </div>
              )}
              <div className="rc-dialog-foot">
                <button
                  type="button"
                  className="rc-pill"
                  onClick={() => {
                    if (finalizeModal.phase === "running") {
                      batchCancelled.current = true;
                    } else {
                      setFinalizeModal(null);
                    }
                  }}
                >
                  Cancel
                </button>
                {finalizeModal.failed ? (
                  <button
                    type="button"
                    className="rc-pill danger"
                    onClick={() => {
                      const f = finalizeModal.failed!;
                      setFinalizeModal(null);
                      onOpen({ accountId: f.accountId, month: f.month });
                    }}
                  >
                    Fix Manually
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rc-pill teal"
                    disabled={finalizeModal.phase === "running"}
                    onClick={confirmBatchFinalize}
                  >
                    {finalizeModal.phase === "running" ? "Finalizing…" : "Finalize"}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {batchOp && (
        <div className="rc-batch-overlay" role="dialog" aria-modal="true" aria-label="Reconciliation batch progress">
          <div className="rc-batch-card">
            <RingLogo
              position="Unset"
              diameter={108}
              isComplete={batchOp.complete}
              statusText={`Exporting ${batchOp.total} Reconciliation ${batchOp.total === 1 ? "Report" : "Reports"} (${batchOp.done}/${batchOp.total})`}
            />
            <div className="rc-batch-track">
              <div
                className="rc-batch-fill"
                style={{ width: `${Math.round((batchOp.done / Math.max(1, batchOp.total)) * 100)}%` }}
              />
            </div>
            {!batchOp.complete && (
              <button
                type="button"
                className="rc-pill small"
                onClick={() => {
                  batchCancelled.current = true;
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      <div className="rc-rows">
        {loading && accounts.length === 0 && <SkeletonTableRows rows={5} cols={7} />}
        {displayedAccounts.map((a) => {
          const bank = a.subtype === "bank";
          const Icon = bank ? Landmark : CreditCard;
          const color = getCategoryColor(bank ? "asset" : "liability").hex;
          const accountRows = data.rows
            .filter((r) => r.account_id === a.id)
            .sort((x, y) => x.month.localeCompare(y.month));
          const firstRecord = accountRows.find((r) => !["not_started", "no_activity", "covered"].includes(r.status));
          const step = nextStep(accountRows);
          const ready = step?.kind === "finalize" && step.row.balanced;
          const blocked = step?.kind === "finalize" && !step.row.balanced && step.row.has_statement;
          const openStep = () => step && onOpen({ accountId: a.id, month: step.month });
          return (
            <div
              key={a.id}
              role="button"
              tabIndex={0}
              className={`rc-row ${dropOn === a.id ? "drop" : ""} ${blocked || invalidRow === a.id ? "attention" : ""}`}
              onClick={() => onOpen({ accountId: a.id, month: step?.month || month })}
              onKeyDown={(e) => e.key === "Enter" && onOpen({ accountId: a.id, month: step?.month || month })}
              onDragOver={(e) => {
                e.preventDefault();
                setDropOn(a.id);
              }}
              onDragLeave={() => setDropOn(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDropOn(null);
                const files = [...e.dataTransfer.files];
                if (files.length) sendStatements(files, a.id);
              }}
            >
              <span className="rc-icon" style={{ background: color }}>
                <Icon size={18} strokeWidth={1.7} />
              </span>
              <span className="rc-name">
                <small>
                  <em style={{ color }}>{bank ? "Assets" : "Liabilities"}</em> › {bank ? "Bank Accounts" : "Credit Cards"}
                </small>
                <b>{a.name}</b>
              </span>
              <span className="rc-timeline">
                {(!rowFor(a.id, timeline[0]) || (firstRecord && firstRecord.month > timeline[0])) && <i className="rc-arrow" />}
                {timeline.map((m) => {
                  const row = rowFor(a.id, m);
                  const status = row?.status || "no_activity";
                  const hidden = !row || (firstRecord && m < firstRecord.month);
                  const key = `${a.id}:${m}`;
                  const hasEvents = (row?.events?.length || 0) > 0;
                  return (
                    <span key={m} className="rc-month">
                      <small>{monthLabel(m)}</small>
                      {hidden ? (
                        <span className="rc-gap" />
                      ) : (
                        <span
                          className="rc-circle-wrap"
                          onMouseEnter={() => setHover(key)}
                          onMouseLeave={() => setHover(null)}
                        >
                          <button
                            type="button"
                            aria-label={`${longMonth(m)}: ${status.replace(/_/g, " ")}`}
                            disabled={status === "no_activity"}
                            className={`rc-circle ${status} ${row?.has_statement ? "auto ai" : "manual"}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen({ accountId: a.id, month: m });
                            }}
                          >
                            {row && <CircleIcon row={row} />}
                          </button>
                          {hover === key && hasEvents && <CirclePopover accountId={a.id} row={row} />}
                        </span>
                      )}
                    </span>
                  );
                })}
              </span>
              <span
                className={`rc-next ${ready ? "ready" : ""} ${blocked ? "blocked" : ""}`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                role="presentation"
              >
                {working === a.id ? (
                  <>
                    <button
                      type="button"
                      className="rc-next-cancel"
                      title="Stop after this file"
                      onClick={() => {
                        cancelled.current = true;
                      }}
                    >
                      <X size={13} strokeWidth={2} />
                    </button>
                    <b>Auto-reconciling</b>
                    <small className="rc-next-sub">This may take a few minutes</small>
                    <small className="rc-dots" aria-label="Reading the statement">
                      <i />
                      <i />
                      <i />
                    </small>
                  </>
                ) : step?.kind === "finalize" ? (
                  <>
                    <b>{longMonth(step.month)}</b>
                    <button type="button" className={`rc-next-btn ${ready ? "teal" : ""}`} onClick={openStep}>
                      {ready && <Wand2 size={12} strokeWidth={2} />} Finalize…
                    </button>
                  </>
                ) : step ? (
                  <>
                    <b>{longMonth(step.month)}</b>
                    <span className="rc-split">
                      <button type="button" onClick={() => chooseFile(a.id)}>
                        <Upload size={13} strokeWidth={1.8} /> Add Statement
                      </button>
                      <button
                        type="button"
                        title="More ways to start"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuFor(menuFor === a.id ? null : a.id);
                        }}
                      >
                        <ChevronDown size={14} strokeWidth={1.8} />
                      </button>
                      {menuFor === a.id && (
                        <span className="lg-menu rc-split-menu">
                          <button type="button" onClick={() => setModal({ accountId: a.id, month: step.month })}>
                            Start Manually
                          </button>
                          <button type="button" onClick={() => sampleStatement(a.id, step.month)}>
                            Sample Statement
                          </button>
                        </span>
                      )}
                    </span>
                  </>
                ) : (
                  <b className="rc-next-done">
                    <Check size={13} strokeWidth={3} /> Up to date
                  </b>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {readyRows.length > 0 && readyName && (
        <ReadyPrompt
          count={readyRows.length}
          accountName={readyName}
          placement="center"
          onIgnore={onIgnoreReady}
          onReview={() => onOpen({ accountId: readyRows[0].account_id, month: readyRows[0].month })}
        />
      )}
    </div>
  );
};
