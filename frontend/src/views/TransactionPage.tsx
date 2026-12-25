import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  Clock,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Split,
  Tag,
  Trash2,
} from "lucide-react";
import { AI_SOURCE_META, api, ApiError, fmtCents, getCategoryColor } from "../api";
import { ReadyPrompt } from "../components/ReconcileDialogs";
import { SkeletonPageCard } from "../components/Skeleton";
import {
  DSvgBank,
  DSvgCalendarPlus01,
  DSvgClock,
  DSvgCoinsHand,
  DSvgCoinsHand02,
  DSvgCopy03,
  DSvgDotpoints01,
  DSvgDownload01,
  DSvgEdit02,
  DSvgEdit05,
  DSvgEye,
  DSvgFlag01,
  DSvgLayersTwo02,
  DSvgLightbulb05,
  DSvgLock01,
  DSvgMessageSquare02,
  DSvgMinimize01,
  DSvgPlus,
  DSvgReverseLeft,
  DSvgTrash01,
} from "../components/KiraPageIcons";
import { ReconcileTarget } from "../routing";
import { eventDate } from "./ReconciliationsView";
import { useDimensions } from "./DimensionsView";
import { ThreadPanel } from "../components/Threads";
import { csvCell } from "./CategoriesView";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}
import "../reconciliations.css";
import "../transactionPage.css";
import {
  commentOnTransaction,
  deleteTransaction,
  duplicateTransaction,
  getTransaction,
  listParties,
  reverseTransaction,
  splitTransaction,
  unmatchTransaction,
  updateTransaction,
} from "../graphql/books";
import { attachTransactionDocument, listReconciliations, listVault } from "../graphql/statements";

type PanelTab = "comments" | "insights" | "history" | "proposals";

interface Form {
  partyId: number | null;
  partyName: string;
  partyColor: string | null;
  reference: string;
  date: string;
  moneyIn: boolean;
  amount: string;
  memo: string;
  sourceId: number | null;
  line: string;
  categoryId: number | null;
  departmentId: number | null;
  locationId: number | null;
}

interface SplitDraftRow {
  categoryId: number | null;
  amount: string;
  description: string;
  partyId: number | null;
  departmentId: number | null;
  locationId: number | null;
}

const NEUTRAL_BAND = "#32497f";
const money = (v: number) => fmtCents(v);
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const similarDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });

function initSplitRows(t: any): SplitDraftRow[] {
  if (Array.isArray(t.splits) && t.splits.length >= 2) {
    return t.splits.map((s: any) => ({
      categoryId: s.category_account_id ?? s.category?.id ?? null,
      amount: Math.abs(Number(s.amount || 0)).toFixed(2),
      description: s.description || "",
      partyId: s.party_id ?? s.party?.id ?? null,
      departmentId: s.department_id ?? null,
      locationId: s.location_id ?? null,
    }));
  }
  const totalCents = Math.abs(Number(t.amount_cents ?? Math.round((t.amount || 0) * 100)));
  const firstHalf = Math.floor(totalCents / 2);
  const secondHalf = totalCents - firstHalf;
  return [
    {
      categoryId: t.category?.id ?? null,
      amount: (firstHalf / 100).toFixed(2),
      description: t.raw_description || "",
      partyId: t.party?.id ?? null,
      departmentId: t.department_id ?? null,
      locationId: t.location_id ?? null,
    },
    {
      categoryId: null,
      amount: (secondHalf / 100).toFixed(2),
      description: "",
      partyId: t.party?.id ?? null,
      departmentId: t.department_id ?? null,
      locationId: t.location_id ?? null,
    },
  ];
}

function formFrom(t: any): Form {
  return {
    partyId: t.party?.id ?? null,
    partyName: t.party?.name || t.description || "",
    partyColor: t.party?.color || null,
    reference: t.reference || "",
    date: t.date,
    moneyIn: t.amount > 0,
    amount: Math.abs(t.amount).toFixed(2),
    memo: t.memo || "",
    sourceId: t.source_account?.id ?? null,
    line: t.raw_description || "",
    categoryId: t.category?.id ?? null,
    departmentId: t.department_id ?? null,
    locationId: t.location_id ?? null,
  };
}

export const Logo: React.FC<{ name: string; color: string | null; size?: "big" | "small" }> = ({ name, color, size = "big" }) => (
  <span className={`tx-logo ${size}`} style={{ background: color || NEUTRAL_BAND }}>
    {(name || "?").charAt(0).toUpperCase()}
  </span>
);

const PartyPicker: React.FC<{
  parties: any[];
  selected: string;
  onPick: (party: { id: number | null; name: string; color: string | null }) => void;
}> = ({ parties, selected, onPick }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  const text = query.trim().toLowerCase();
  const matches = parties
    .filter((p) => !text || p.name.toLowerCase().includes(text))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 50);
  const exact = parties.some((p) => p.name.toLowerCase() === text);

  function pick(party: { id: number | null; name: string; color: string | null }) {
    onPick(party);
    setOpen(false);
    setQuery("");
  }

  return (
    <span className="tx-party-wrap" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="tx-party-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{selected || "Select party"}</span> <ChevronDown size={16} strokeWidth={2} />
      </button>
      {open && (
        <div className="tx-party-menu" role="listbox" aria-label="Parties">
          <label className="tx-party-search">
            <Search size={15} strokeWidth={1.7} />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find party…" />
          </label>
          <div className="tx-party-list">
            {matches.map((p) => (
              <button
                type="button"
                key={p.id}
                role="option"
                aria-selected={p.name === selected}
                onClick={() => pick({ id: p.id, name: p.name, color: p.color })}
              >
                <Logo name={p.name} color={p.color} size="small" />
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.kind === "customer" ? "Customer" : p.kind === "vendor" ? "Vendor" : "Party"}
                    {p.transaction_count !== undefined && ` · ${p.transaction_count} transaction${p.transaction_count === 1 ? "" : "s"}`}
                  </small>
                </span>
              </button>
            ))}
            {text && !exact && (
              <button type="button" className="tx-party-new" onClick={() => pick({ id: null, name: query.trim(), color: null })}>
                <span className="tx-party-plus">
                  <Plus size={15} strokeWidth={2} />
                </span>
                <span>
                  <b>Create "{query.trim()}"</b>
                  <small>Add a new party</small>
                </span>
              </button>
            )}
            {matches.length === 0 && !text && <div className="tx-party-none">No parties yet.</div>}
          </div>
        </div>
      )}
    </span>
  );
};

export const PartyChart: React.FC<{ chart: any; partyName: string }> = ({ chart, partyName }) => {
  const months = chart.months as { key: string; total: number }[];
  const [hovered, setHovered] = useState<number | null>(null);
  const [grown, setGrown] = useState(false);

  useEffect(() => {
    setGrown(false);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)));
    return () => cancelAnimationFrame(id);
  }, [chart, partyName]);

  const idx = hovered !== null ? hovered : months.length - 1;
  const shown = months[idx] || months[months.length - 1];
  const previous = idx > 0 ? months[idx - 1] : null;
  const change = previous?.total ? Math.round(((shown.total - previous.total) / previous.total) * 100) : null;
  const top = Math.max(...months.map((m) => m.total), 1);
  const label = (key: string) =>
    new Date(`${key}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const previousLabel = previous
    ? new Date(`${previous.key}-01T00:00:00`).toLocaleDateString("en-US", { month: "short", year: "2-digit" }).replace(" ", " '")
    : "";

  const svgW = 296;
  const plotH = 104;
  const slot = svgW / Math.max(months.length, 1);
  const barW = Math.min(13, Math.max(8, slot * 0.48));
  const gradId = `tx-bar-grad-${partyName.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "p"}`;

  return (
    <div className="rc-panel-card tx-chart">
      <div className="tx-chart-head">
        <b title={`${partyName} (${chart.category})`}>
          {partyName} ({chart.category})
        </b>
        <b>{money(shown?.total || 0)}</b>
      </div>
      <div className="tx-chart-sub">
        <span>{shown ? label(shown.key) : ""}</span>
        {change !== null && (
          <span className={change > 0 ? "up" : "down"}>
            {change > 0 ? "▲" : "▼"} {Math.abs(change)}% vs {previousLabel}
          </span>
        )}
      </div>
      <div className="tx-chart-svg-wrap" role="img" aria-label={`Monthly totals for ${partyName}, past 12 months`}>
        <svg viewBox={`0 0 ${svgW} ${plotH + 22}`} className="tx-chart-svg" onMouseLeave={() => setHovered(null)}>
          <defs>
            <linearGradient id={`${gradId}-now`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#71F5BB" />
              <stop offset="100%" stopColor="#33E4C5" />
            </linearGradient>
            <linearGradient id={`${gradId}-hi`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#AEF2D6" />
              <stop offset="100%" stopColor="#89E3E9" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1={0} x2={svgW} y1={plotH * f} y2={plotH * f} stroke="#eaedf2" strokeWidth={1} />
          ))}
          {months.map((m, i) => {
            const targetH = m.total > 0 ? Math.max(4, (m.total / top) * (plotH - 6)) : 0;
            const h = grown ? targetH : 0;
            const x = i * slot + (slot - barW) / 2;
            const y = plotH - h;
            const isLast = i === months.length - 1;
            const isHover = hovered === i;
            return (
              <g key={m.key} className="tx-svg-bar-grp" onMouseEnter={() => setHovered(i)}>
                <rect x={i * slot} y={0} width={slot} height={plotH} fill="transparent" />
                <rect
                  className="tx-svg-bar"
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={2}
                  ry={2}
                  fill={isLast ? `url(#${gradId}-now)` : isHover ? `url(#${gradId}-hi)` : "#D6DBE5"}
                  style={{ transitionDelay: `${i * 22}ms` }}
                />
                {i % 2 === 1 && (
                  <text x={i * slot + slot / 2} y={plotH + 14} textAnchor="middle" className="tx-svg-lbl">
                    {new Date(`${m.key}-01T00:00:00`).toLocaleDateString("en-US", { month: "short" }).toUpperCase()}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export const TransactionPage: React.FC<{
  txnId: number;
  accounts: any[];
  canApprove?: boolean;
  backLabel: string;
  readyAccount: number | null;
  onIgnoreReady: () => void;
  onOpenReconciliation: (target: ReconcileTarget) => void;
  onBack: () => void;
  onHome: () => void;
  onOpenTransaction: (id: number) => void;
  onCreateSchedule?: (draft: { transaction?: number; kind: string; specialization: string }) => void;
  onChanged: (msg?: string) => void;
  onError: (msg: string) => void;
}> = ({
  txnId,
  accounts,
  canApprove = true,
  backLabel,
  readyAccount,
  onIgnoreReady,
  onOpenReconciliation,
  onBack,
  onHome,
  onOpenTransaction,
  onCreateSchedule,
  onChanged,
  onError,
}) => {
  const [txn, setTxn] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [parties, setParties] = useState<any[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const [editing, setEditing] = useState(false);
  const [lockedConfirmOpen, setLockedConfirmOpen] = useState(false);
  const [lockedEditConfirmed, setLockedEditConfirmed] = useState(false);
  const [confirmUnmatch, setConfirmUnmatch] = useState(false);
  const [docs, setDocs] = useState<any[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<PanelTab>("insights");
  const [proposals, setProposals] = useState<any[] | null>(null);
  useEffect(() => {
    let live = true;
    api<{ requests: any[] }>(`/api/closed-period-requests/transaction/${txnId}`).then(
      (d) => live && setProposals(d.requests),
      () => live && setProposals([])
    );
    return () => {
      live = false;
    };
  }, [txnId, tab, editing]);
  const [panelOpen, setPanelOpen] = useState(true);
  const [comment, setComment] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitDraftRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readyRows, setReadyRows] = useState<any[]>([]);

  const loadDocs = () =>
    listVault()
      .then((all: any[]) => setDocs((all || []).filter((d) => Number(d.transaction_id) === Number(txnId))))
      .catch(() => setDocs([]));

  const load = () =>
    getTransaction(txnId)
      .then((t) => {
        setTxn(t);
        setForm(formFrom(t));
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else throw e;
      });

  useEffect(() => {
    setTxn(null);
    setMissing(false);
    setEditing(false);
    setLockedConfirmOpen(false);
    setLockedEditConfirmed(false);
    setConfirmUnmatch(false);
    setSplitting(false);
    setError(null);
    load();
    loadDocs();
    listParties().then(setParties);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txnId]);

  useEffect(() => {
    if (!readyAccount) {
      setReadyRows([]);
      return;
    }
    listReconciliations().then((res) => {
      setReadyRows(res.rows.filter((r: any) => r.account_id === readyAccount && r.status === "draft" && r.balanced));
    });
  }, [readyAccount]);

  const original = useMemo(() => (txn ? formFrom(txn) : null), [txn]);
  const dirty = Boolean(form && original && JSON.stringify(form) !== JSON.stringify(original));

  if (missing) {
    return (
      <div className="rc-review rc-loading tx-missing">
        <p>This transaction no longer exists.</p>
        <button type="button" className="rc-pill white" onClick={onBack}>
          {backLabel}
        </button>
      </div>
    );
  }
  if (!txn || !form) {
    return (
      <div className="rc-review" aria-busy="true">
        <SkeletonPageCard rows={6} />
      </div>
    );
  }

  const locked = Boolean(txn.locked);
  const amountValue = Number(form.amount.replace(/[$,\s]/g, ""));
  const signed = (form.moneyIn ? 1 : -1) * (Number.isFinite(amountValue) ? amountValue : 0);
  const shownAmount = editing ? signed : txn.amount;
  const band = (editing ? form.partyColor : txn.party?.color) || NEUTRAL_BAND;
  const partyName = editing ? form.partyName : txn.party?.name || txn.description;
  const sourceAccounts = accounts.filter((a) => a.subtype === "bank" || a.subtype === "credit_card");
  const categoryOptions = accounts.filter((a) => a.subtype !== "suspense");
  const payLabel = form.moneyIn || (!editing && txn.amount > 0) ? "Pay In" : "Pay Out";
  const source = accounts.find((a) => a.id === (editing ? form.sourceId : txn.source_account?.id));
  const category = accounts.find((a) => a.id === (editing ? form.categoryId : txn.category?.id));
  const meta = AI_SOURCE_META[txn.ai_source] || AI_SOURCE_META.none;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  async function act(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.silent) {
        if (locked && !canApprove) {
          setEditing(false);
          setTab("proposals");
          await load().catch(() => undefined);
        }
        return;
      }
      const message = e instanceof ApiError ? e.message : "That didn't work. Try again.";
      setError(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!form || !original) return;
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setError("Enter an amount above zero, like 1250.50.");
      return;
    }
    const body: Record<string, unknown> = { confirm: true };
    if (form.partyName !== original.partyName) {
      if (form.partyId) body.party_id = form.partyId;
      else body.party_name = form.partyName;
    }
    if (form.reference !== original.reference) body.reference = form.reference;
    if (form.memo !== original.memo) body.memo = form.memo;
    if (form.date !== original.date) body.date = form.date;
    if (form.amount !== original.amount || form.moneyIn !== original.moneyIn) body.amount = signed;
    if (form.sourceId !== original.sourceId) body.source_account_id = form.sourceId;
    if (form.line !== original.line) body.raw_description = form.line;
    if (form.categoryId !== original.categoryId && form.categoryId) body.category_account_id = form.categoryId;
    if (form.departmentId !== original.departmentId) body.department_id = form.departmentId;
    if (form.locationId !== original.locationId) body.location_id = form.locationId;
    act(async () => {
      await updateTransaction(txnId, body, Boolean(locked && canApprove && lockedEditConfirmed));
      onChanged(locked && !canApprove ? "Proposal submitted" : "Transaction saved");
      if (locked && !canApprove) {
        setEditing(false);
        setTab("proposals");
        await load();
      } else {
        onBack();
      }
    });
  }

  function requestEdit() {
    if (editing) return;
    if (locked && !lockedEditConfirmed) {
      setLockedConfirmOpen(true);
      return;
    }
    setEditing(true);
  }

  function approve() {
    act(async () => {
      await updateTransaction(txnId, { confirm: true });
      await load();
      onChanged("Transaction approved");
    });
  }

  function copy() {
    act(async () => {
      const res = await duplicateTransaction(txnId);
      onChanged("Transaction duplicated");
      onOpenTransaction(res.id);
    });
  }

  function reverse() {
    act(async () => {
      const res = await reverseTransaction(txnId);
      onChanged("Reversing transaction created");
      onOpenTransaction(res.id);
    });
  }

  function downloadCsv() {
    const rows: string[][] = [["Date", "Party", "Memo", "Reference", "Category", "Debit", "Credit"]];
    const lines = txn.journal_entry?.lines || [];
    if (lines.length) {
      for (const l of lines) {
        rows.push([
          txn.date || "",
          partyName || "",
          txn.memo || txn.raw_description || "",
          txn.reference || "",
          l.account_name || "",
          l.debit ? Number(l.debit).toFixed(2) : "",
          l.credit ? Number(l.credit).toFixed(2) : "",
        ]);
      }
    } else {
      rows.push([
        txn.date || "",
        partyName || "",
        txn.memo || txn.raw_description || "",
        txn.reference || "",
        txn.category?.name || "Uncategorized",
        txn.amount < 0 ? Math.abs(txn.amount).toFixed(2) : "",
        txn.amount > 0 ? Math.abs(txn.amount).toFixed(2) : "",
      ]);
    }
    const url = URL.createObjectURL(
      new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `Transaction ${txn.date}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function doUnmatch() {
    act(async () => {
      await unmatchTransaction(txnId);
      setConfirmUnmatch(false);
      await load();
      onChanged("Transaction unmatched");
    });
  }

  async function onUploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setUploadingDoc(true);
    try {
      const b64 = await fileToBase64(f);
      await attachTransactionDocument(txnId, { filename: f.name, file_base64: b64 });
      await loadDocs();
      onChanged(`Attached ${f.name}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't attach document.");
    } finally {
      setUploadingDoc(false);
    }
  }

  function handleCreateSchedule() {
    if (locked) {
      onError("This transaction is in a locked period and can't be the source of a new schedule. Update your lock date to proceed.");
      return;
    }
    const isFixed = category?.subtype === "fixed";
    onCreateSchedule?.({
      transaction: txnId,
      kind: isFixed ? "fixed_asset" : "prepaid_expense",
      specialization: "",
    });
  }

  function remove() {
    act(async () => {
      await deleteTransaction(txnId);
      setConfirmDelete(false);
      onChanged("Transaction deleted");
      onBack();
    });
  }

  function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    act(async () => {
      await commentOnTransaction(txnId, { text: comment });
      setComment("");
      await load();
    });
  }

  function saveSplit() {
    if (!txn) return;
    const targetCents = Math.abs(Number(txn.amount_cents ?? Math.round((txn.amount || 0) * 100)));
    const payload: {
      category_account_id: number;
      amount: number;
      description: string;
      party_id: number | null;
      department_id: number | null;
      location_id: number | null;
    }[] = [];
    let totalCents = 0;
    for (const row of splitRows) {
      if (!row.categoryId) {
        setError("Select a category for each split line.");
        return;
      }
      const amtNum = Number.parseFloat(row.amount);
      const cents = Number.isFinite(amtNum) ? Math.round(amtNum * 100) : 0;
      if (cents <= 0) {
        setError("Each split line must be above zero.");
        return;
      }
      totalCents += cents;
      payload.push({
        category_account_id: row.categoryId,
        amount: cents / 100,
        description: row.description.trim(),
        party_id: row.partyId ?? null,
        department_id: row.departmentId ?? null,
        location_id: row.locationId ?? null,
      });
    }
    if (payload.length < 2) {
      setError("Split a transaction into at least 2 lines.");
      return;
    }
    if (totalCents !== targetCents) {
      setError(`Split lines must total ${money(targetCents / 100)} (${money((targetCents - totalCents) / 100)} difference).`);
      return;
    }
    act(async () => {
      await splitTransaction(txnId, payload);
      setSplitting(false);
      await load();
      onChanged("Transaction split saved");
    });
  }

  const pendingProposalCount = (proposals || []).filter((p) => p.status === "pending").length;
  const tabs: { id: PanelTab; title: string; Icon: React.FC<{ size?: number }>; badge?: number }[] = [
    { id: "comments", title: "Comments", Icon: DSvgMessageSquare02, badge: txn.comments.length },
    { id: "insights", title: "Insights", Icon: DSvgLightbulb05 },
    { id: "proposals", title: "Locked period proposals", Icon: DSvgFlag01, badge: pendingProposalCount },
    { id: "history", title: "Activity", Icon: DSvgClock },
  ];

  return (
    <div className="rc-review tx-page">
      <input ref={docInputRef} type="file" hidden onChange={onUploadDoc} />
      {lockedConfirmOpen &&
        createPortal(
          <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setLockedConfirmOpen(false)}>
            <div className="lp-modal lpc-modal" role="alertdialog" aria-modal="true" aria-label="Edit locked period transaction?">
              <div className="lp-head">
                <DSvgLock01 size={22} />
                <b>{canApprove ? "Edit locked period transaction?" : "Propose changes to locked period transaction?"}</b>
              </div>
              <div className="lp-body">
                <div className="lp-card lpc-card" role="note">
                  <p className="lpc-copy">
                    {canApprove
                      ? "This action affects a locked period and may change its balances and reports."
                      : "This transaction falls within a locked period. Your changes will be submitted as a proposal for an approver to review before they take effect."}
                  </p>
                  {canApprove && pendingProposalCount > 0 && (
                    <p className="lpc-copy" style={{ marginTop: 8, color: "#7080a5" }}>
                      All pending proposals for this transaction will be rejected.
                    </p>
                  )}
                </div>
              </div>
              <div className="lp-foot">
                <span />
                <button type="button" className="lp-btn grey" onClick={() => setLockedConfirmOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="lp-btn teal"
                  onClick={() => {
                    setLockedConfirmOpen(false);
                    setLockedEditConfirmed(true);
                    setEditing(true);
                  }}
                >
                  {canApprove ? "Continue editing" : "Continue & Propose"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {confirmUnmatch &&
        createPortal(
          <div className="rc-overlay" onMouseDown={(e) => e.target === e.currentTarget && setConfirmUnmatch(false)}>
            <div className="rc-dialog" role="dialog" aria-label="Unmatch Transaction">
              <div className="rc-dialog-band">
                <DSvgLayersTwo02 size={20} /> Unmatch Transaction
              </div>
              <div className="rc-dialog-card tx-delete-text">
                <b>{txn.description} · {money(txn.amount)}</b>
                <p>This separates the matched records back into individual transactions.</p>
              </div>
              <div className="rc-dialog-foot">
                <button type="button" className="rc-pill" onClick={() => setConfirmUnmatch(false)}>
                  Cancel
                </button>
                <button type="button" className="rc-pill teal" disabled={busy} onClick={doUnmatch}>
                  Unmatch
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {confirmDelete &&
        createPortal(
          <div className="rc-overlay" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDelete(false)}>
            <div className="rc-dialog" role="dialog" aria-label="Delete Transaction">
              <div className="rc-dialog-band">
                <Trash2 size={20} strokeWidth={1.7} /> Delete Transaction
              </div>
              <div className="rc-dialog-card tx-delete-text">
                <b>
                  {txn.description} · {money(txn.amount)}
                </b>
                <p>This removes the transaction and its journal entry for good.</p>
                {error && <div className="rc-dialog-error" role="alert">{error}</div>}
              </div>
              <div className="rc-dialog-foot">
                <button type="button" className="rc-pill" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
                <button type="button" className="rc-pill danger" disabled={busy} onClick={remove}>
                  Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <div className="rc-topbar tx-topbar">
        <div className="rc-topbar-side">
          {/* Kira' split pill: "Back to …" and a "Go to Dashboard" home segment (hidden when it already goes there). */}
          <div className={pairClass(backLabel, onHome)}>
            <button type="button" className="cm-back" onClick={onBack}>
              <ArrowLeft size={20} strokeWidth={1.7} /> {backLabel}
            </button>
            <HomeButton backLabel={backLabel} onHome={onHome} />
          </div>
        </div>
        <div className="rc-seg" role="radiogroup" aria-label="Transaction mode">
          <button
            type="button"
            role="radio"
            aria-checked={!editing}
            className={!editing ? "active" : ""}
            onClick={() => {
              setEditing(false);
              setForm(formFrom(txn));
              setError(null);
            }}
          >
            <DSvgEye size={18} /> View
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={editing}
            className={editing ? "active" : ""}
            onClick={requestEdit}
          >
            <DSvgEdit02 size={16} /> Edit
          </button>
        </div>
        <div className="rc-topbar-side right tx-actions-bar">
          <button type="button" className="tx-action-btn" title="Duplicate" aria-label="Duplicate" disabled={busy} onClick={copy}>
            <DSvgCopy03 size={18} />
          </button>
          <button type="button" className="tx-action-btn" title="Reverse" aria-label="Reverse" disabled={busy} onClick={reverse}>
            <DSvgReverseLeft size={18} />
          </button>
          {editing && (
            <button type="button" className="tx-action-btn" title="Delete" aria-label="Delete" disabled={busy} onClick={() => setConfirmDelete(true)}>
              <DSvgTrash01 size={18} />
            </button>
          )}
          <button type="button" className="tx-action-btn" title="Download" aria-label="Download" disabled={busy} onClick={downloadCsv}>
            <DSvgDownload01 size={18} />
          </button>
          {editing && (
            <button
              type="button"
              className="tx-action-btn"
              title={txn.matched_count > 0 ? "Unmatch" : "Unmatch (not matched)"}
              aria-label="Unmatch"
              disabled={busy || !(txn.matched_count > 0)}
              onClick={() => setConfirmUnmatch(true)}
            >
              <DSvgLayersTwo02 size={18} />
            </button>
          )}
          {editing && dirty && (
            <>
              <button
                type="button"
                className="rc-pill white"
                onClick={() => {
                  setForm(formFrom(txn));
                  setEditing(false);
                  setError(null);
                }}
              >
                Cancel
              </button>
              <button type="button" className="rc-pill teal" disabled={busy} onClick={save}>
                {locked && !canApprove ? "Submit Proposal" : "Save & Close"}
              </button>
            </>
          )}
          {editing && !dirty && locked && (
            <button type="button" className="rc-pill white" onClick={() => setEditing(false)}>
              Done
            </button>
          )}
        </div>
      </div>

      {locked && (
        <div className="tx-locked-banner" role="status">
          <DSvgLock01 size={20} />
          <b>This transaction falls within a locked period</b>
          <span>{new Date(`${txn.date}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
        </div>
      )}
      <div className={`tx-grid ${panelOpen ? "" : "no-panel"}`}>
        {/* Kira 88px left document rail with 40x40 white circular + Add Document button beside party avatar */}
        <aside className="tx-doc-rail" aria-label="Transaction documents">
          <button
            type="button"
            className="tx-add-doc-btn"
            aria-label="Add Document"
            title="Add Document"
            disabled={uploadingDoc}
            onClick={() => docInputRef.current?.click()}
          >
            <DSvgPlus size={18} />
          </button>
          {docs.map((d) => (
            <a
              key={d.id}
              className="tx-doc-pill"
              href={`/api/vault/${d.id}/download`}
              target="_blank"
              rel="noreferrer"
              title={d.filename}
            >
              <Paperclip size={14} />
              <span>{d.filename}</span>
            </a>
          ))}
        </aside>
        <section className="tx-card">
          <div className="tx-band" style={{ background: band }}>
            <Logo name={partyName} color={band} />
            <div className="tx-band-party">
              {editing ? (
                <>
                  <PartyPicker
                    parties={parties}
                    selected={form.partyName}
                    onPick={(p) => set({ partyId: p.id, partyName: p.name, partyColor: p.color })}
                  />
                  <input
                    className="tx-band-input"
                    aria-label="Reference Number"
                    placeholder="Reference Number"
                    maxLength={120}
                    value={form.reference}
                    onChange={(e) => set({ reference: e.target.value })}
                  />
                </>
              ) : (
                <>
                  <h2>{partyName}</h2>
                  {txn.reference && <small>{txn.reference}</small>}
                </>
              )}
            </div>
            <div className="tx-band-right">
              <b>{money(shownAmount)}</b>
              {editing ? (
                <>
                  <label className="tx-band-date">
                    <input type="date" aria-label="Date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
                    <CalendarDays size={14} strokeWidth={1.7} />
                  </label>
                  <label className="tx-band-pay">
                    {form.moneyIn ? <DSvgCoinsHand size={14} /> : <DSvgCoinsHand02 size={14} />}
                    <select
                      aria-label="Direction"
                      value={form.moneyIn ? "in" : "out"}
                      onChange={(e) => set({ moneyIn: e.target.value === "in" })}
                    >
                      <option value="in">Pay In</option>
                      <option value="out">Pay Out</option>
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <span>{longDate(txn.date)}</span>
                  <em className="tx-band-pay">
                    {txn.amount > 0 ? <DSvgCoinsHand size={14} /> : <DSvgCoinsHand02 size={14} />} {txn.amount > 0 ? "Pay In" : "Pay Out"}
                  </em>
                </>
              )}
            </div>
          </div>

          <div className="tx-body">
            {error && !confirmDelete && <div className="rc-error rounded" role="alert">{error}</div>}
            {txn.flags?.includes("duplicate") && (
              <div className="rc-error rounded" role="alert">
                <AlertTriangle size={14} strokeWidth={1.8} /> Possible duplicate: same party and amount within 3 days.
              </div>
            )}
            {txn.status !== "confirmed" && !editing && !locked && (
              <div className="rc-note rounded tx-review-note">
                <span>
                  <Clock size={14} strokeWidth={1.8} />
                  {txn.status === "needs_review" ? "Waiting for your review." : "Booked by AI, not yet approved."}
                </span>
                {txn.category && (
                  <button type="button" className="rc-pill teal small" disabled={busy} onClick={approve}>
                    Approve
                  </button>
                )}
              </div>
            )}

            <div className="tx-section-label">
              <DSvgEdit05 size={16} /> Memo
            </div>
            <div className="tx-box">
              {editing ? (
                <textarea
                  aria-label="Memo"
                  rows={2}
                  placeholder={txn.raw_description || "Add a memo"}
                  value={form.memo}
                  onChange={(e) => set({ memo: e.target.value })}
                />
              ) : (
                <p>{txn.memo || txn.raw_description}</p>
              )}
            </div>

            <div className="tx-section-label">
              <DSvgBank size={16} /> {payLabel} Category
            </div>
            <div className="tx-box tx-account">
              <span className="tx-tile" style={{ background: source ? getCategoryColor(source.type, source.subtype).hex : NEUTRAL_BAND }}>
                <DSvgBank size={15} />
              </span>
              {editing ? (
                <select
                  aria-label={`${payLabel} Category`}
                  value={form.sourceId ?? ""}
                  onChange={(e) => set({ sourceId: Number(e.target.value) })}
                >
                  {sourceAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{txn.source_account?.name}</span>
              )}
            </div>

            <div className="tx-section-label spread">
              <span>
                <DSvgDotpoints01 size={16} /> Pay For
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {!locked && !editing && (
                  <button
                    type="button"
                    className="tx-tool"
                    style={{ width: "auto", padding: "0 8px", borderRadius: 6, fontSize: 12, fontWeight: 700, gap: 4 }}
                    onClick={() => {
                      if (splitting) {
                        setSplitting(false);
                        setError(null);
                      } else {
                        setSplitRows(initSplitRows(txn));
                        setSplitting(true);
                        setError(null);
                      }
                    }}
                  >
                    <Split size={13} strokeWidth={1.7} /> {splitting ? "Close Split" : txn.splits?.length > 1 ? "Edit Split" : "Split"}
                  </button>
                )}
                <small>{shownAmount > 0 ? "Credit" : "Debit"}</small>
              </span>
            </div>
            {splitting ? (
              <div className="tx-box tx-line" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {splitRows.map((row, idx) => {
                  const rowCat = accounts.find((a) => a.id === row.categoryId);
                  return (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                        paddingBottom: idx < splitRows.length - 1 ? 10 : 0,
                        borderBottom: idx < splitRows.length - 1 ? "1px solid #eaedf2" : undefined,
                      }}
                    >
                      <div className="tx-line-top">
                        <span className="tx-line-number">{idx + 1}</span>
                        <input
                          aria-label={`Split ${idx + 1} description`}
                          placeholder="Line description"
                          maxLength={300}
                          value={row.description}
                          onChange={(e) =>
                            setSplitRows((rows) => rows.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                          }
                        />
                        <input
                          className="tx-line-amount"
                          aria-label={`Split ${idx + 1} amount`}
                          inputMode="decimal"
                          value={row.amount}
                          onChange={(e) =>
                            setSplitRows((rows) => rows.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))
                          }
                        />
                        {splitRows.length > 2 && (
                          <button
                            type="button"
                            className="tx-tool"
                            title="Remove split line"
                            onClick={() => setSplitRows((rows) => rows.filter((_, i) => i !== idx))}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      <div className="tx-line-category editing">
                        <span
                          className="tx-tile small"
                          style={{ background: rowCat ? getCategoryColor(rowCat.type, rowCat.subtype).hex : "#98a4bf" }}
                        >
                          <Tag size={11} strokeWidth={1.8} />
                        </span>
                        <select
                          aria-label={`Split ${idx + 1} category`}
                          value={row.categoryId ?? ""}
                          onChange={(e) =>
                            setSplitRows((rows) =>
                              rows.map((r, i) => (i === idx ? { ...r, categoryId: Number(e.target.value) || null } : r))
                            )
                          }
                        >
                          <option value="">Choose category...</option>
                          {categoryOptions.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {departments.length > 0 && (
                        <div className="tx-line-category tx-line-tag editing">
                          <span className="tx-tag-label">Department</span>
                          <select
                            aria-label={`Split ${idx + 1} department`}
                            value={row.departmentId ?? ""}
                            onChange={(e) =>
                              setSplitRows((rows) =>
                                rows.map((r, i) => (i === idx ? { ...r, departmentId: Number(e.target.value) || null } : r))
                              )
                            }
                          >
                            <option value="">No Department</option>
                            {departments.filter((d) => d.available !== false || d.id === row.departmentId).map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {locations.length > 0 && (
                        <div className="tx-line-category tx-line-tag editing">
                          <span className="tx-tag-label">Location</span>
                          <select
                            aria-label={`Split ${idx + 1} location`}
                            value={row.locationId ?? ""}
                            onChange={(e) =>
                              setSplitRows((rows) =>
                                rows.map((r, i) => (i === idx ? { ...r, locationId: Number(e.target.value) || null } : r))
                              )
                            }
                          >
                            <option value="">No Location</option>
                            {locations.filter((l) => l.available !== false || l.id === row.locationId).map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 6 }}>
                  <button
                    type="button"
                    className="rc-pill white"
                    onClick={() =>
                      setSplitRows((rows) => [
                        ...rows,
                        {
                          categoryId: null,
                          amount: "0.00",
                          description: "",
                          partyId: txn.party?.id ?? null,
                          departmentId: txn.department_id ?? null,
                          locationId: txn.location_id ?? null,
                        },
                      ])
                    }
                  >
                    + Add Line
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <small style={{ color: "#5b6d99", fontWeight: 700 }}>
                      Remaining:{" "}
                      {money(
                        (Math.abs(Number(txn.amount_cents ?? Math.round((txn.amount || 0) * 100))) -
                          splitRows.reduce((sum, r) => sum + Math.round((Number.parseFloat(r.amount) || 0) * 100), 0)) /
                          100
                      )}
                    </small>
                    <button
                      type="button"
                      className="rc-pill white"
                      onClick={() => {
                        setSplitting(false);
                        setError(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button type="button" className="rc-pill teal" disabled={busy} onClick={saveSplit}>
                      Save Split
                    </button>
                  </div>
                </div>
              </div>
            ) : !editing && Array.isArray(txn.splits) && txn.splits.length > 1 ? (
              <div className="tx-box tx-line" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {txn.splits.map((sp: any, idx: number) => {
                  const spCat = sp.category ? accounts.find((a) => a.id === sp.category.id) || sp.category : null;
                  const spDept = departments.find((d) => d.id === sp.department_id);
                  const spLoc = locations.find((l) => l.id === sp.location_id);
                  return (
                    <div
                      key={sp.index ?? idx}
                      style={{
                        paddingBottom: idx < txn.splits.length - 1 ? 8 : 0,
                        borderBottom: idx < txn.splits.length - 1 ? "1px solid #eaedf2" : undefined,
                      }}
                    >
                      <div className="tx-line-top">
                        <span className="tx-line-number">{idx + 1}</span>
                        <span className="tx-line-text">{sp.description || txn.raw_description}</span>
                        <b>{money(Math.abs(sp.amount))}</b>
                      </div>
                      <div className="tx-line-category">
                        <span
                          className="tx-tile small"
                          style={{ background: spCat ? getCategoryColor(spCat.type, spCat.subtype).hex : "#98a4bf" }}
                        >
                          <Tag size={11} strokeWidth={1.8} />
                        </span>
                        <span>
                          {spCat?.name || "Uncategorized"}
                          {spCat?.code && <small>{spCat.code}</small>}
                        </span>
                      </div>
                      {departments.length > 0 && (
                        <div className="tx-line-category tx-line-tag">
                          <span className="tx-tag-label">Department</span>
                          <span className={spDept ? "" : "tx-tag-none"}>{spDept?.name || "No Department"}</span>
                        </div>
                      )}
                      {locations.length > 0 && (
                        <div className="tx-line-category tx-line-tag">
                          <span className="tx-tag-label">Location</span>
                          <span className={spLoc ? "" : "tx-tag-none"}>{spLoc?.name || "No Location"}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
            <div className="tx-box tx-line tx-line-hoverable">
              {onCreateSchedule && (
                <button
                  type="button"
                  className="tx-line-sched-btn"
                  aria-label="Create schedule"
                  title="Create schedule"
                  onClick={handleCreateSchedule}
                >
                  <DSvgCalendarPlus01 size={15} />
                </button>
              )}
              <div className="tx-line-top">
                <span className="tx-line-number">1</span>
                {editing ? (
                  <>
                    <input
                      aria-label="Line description"
                      maxLength={300}
                      value={form.line}
                      onChange={(e) => set({ line: e.target.value })}
                    />
                    <input
                      className="tx-line-amount"
                      aria-label="Amount"
                      inputMode="decimal"
                      value={form.amount}
                      onChange={(e) => set({ amount: e.target.value })}
                    />
                  </>
                ) : (
                  <>
                    <span className="tx-line-text">{txn.raw_description}</span>
                    <b>{money(Math.abs(txn.amount))}</b>
                  </>
                )}
              </div>
              <div className={`tx-line-category ${editing ? "editing" : ""}`}>
                <span
                  className="tx-tile small"
                  style={{ background: category ? getCategoryColor(category.type, category.subtype).hex : "#98a4bf" }}
                >
                  <Tag size={11} strokeWidth={1.8} />
                </span>
                {editing ? (
                  <select
                    aria-label="Category"
                    value={form.categoryId ?? ""}
                    onChange={(e) => set({ categoryId: Number(e.target.value) || null })}
                  >
                    <option value="">Uncategorized</option>
                    {categoryOptions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span>
                    {txn.category?.name || "Uncategorized"}
                    {txn.category?.code && <small>{txn.category.code}</small>}
                  </span>
                )}
              </div>
              {/* Department and Location, once any are set up, as on Kira. */}
              {(
                [
                  { key: "departmentId", label: "Department", rows: departments },
                  { key: "locationId", label: "Location", rows: locations },
                ] as const
              )
                .filter((d) => d.rows.length > 0)
                .map((d) => {
                  const value = form[d.key];
                  const saved = d.rows.find((r) => r.id === (d.key === "departmentId" ? txn.department_id : txn.location_id));
                  return (
                    <div className={`tx-line-category tx-line-tag ${editing ? "editing" : ""}`} key={d.key}>
                      <span className="tx-tag-label">{d.label}</span>
                      {editing ? (
                        <select aria-label={d.label} value={value ?? ""} onChange={(e) => set({ [d.key]: Number(e.target.value) || null } as Partial<Form>)}>
                          <option value="">No {d.label}</option>
                          {d.rows.filter((r) => r.available !== false || r.id === value || r.id === saved?.id).map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={saved ? "" : "tx-tag-none"}>{saved?.name || `No ${d.label}`}</span>
                      )}
                    </div>
                  );
                })}
            </div>
            )}
          </div>
        </section>

        {panelOpen ? (
          <aside className="rc-panel tx-panel">
            <div className="tx-panel-head" style={{ background: band }}>
              <button
                type="button"
                className="tx-panel-collapse"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                onClick={() => setPanelOpen(false)}
              >
                <DSvgMinimize01 size={15} />
              </button>
              <div className="tx-panel-tabs" role="tablist" aria-label="Transaction details">
                {tabs.map(({ id, title, Icon, badge }) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    key={id}
                    title={title}
                    aria-label={title}
                    className={tab === id ? "active" : ""}
                    onClick={() => setTab(id)}
                  >
                    <Icon size={20} />
                    {Boolean(badge) && <small>{badge}</small>}
                  </button>
                ))}
              </div>
            </div>
            <div className="rc-panel-body tx-panel-body">
              {tab === "insights" && (
                <>
                  <div className="rc-panel-card tx-party-card">
                    <Logo name={txn.party?.name || txn.description} color={txn.party?.color || NEUTRAL_BAND} size="small" />
                    <span>
                      <b>{txn.party?.name || txn.description}</b>
                      <small>
                        {txn.party
                          ? txn.party.kind === "customer"
                            ? "Customer"
                            : txn.party.kind === "vendor"
                            ? "Vendor"
                            : "Party"
                          : "No party assigned"}
                      </small>
                    </span>
                  </div>
                  {txn.party_chart && <PartyChart chart={txn.party_chart} partyName={txn.party?.name || txn.description} />}
                  {txn.similar.length > 0 && (
                    <div className="rc-panel-card tx-similar">
                      <h4>Similar Transactions</h4>
                      {txn.similar.map((s: any) => (
                        <button type="button" key={s.id} onClick={() => onOpenTransaction(s.id)}>
                          <span className="tx-similar-date">{similarDate(s.date)}</span>
                          <Logo name={s.description} color={txn.party?.color || NEUTRAL_BAND} size="small" />
                          <span className="tx-similar-name">
                            <b>{s.description}</b>
                            <small>{s.category}</small>
                          </span>
                          <em>{money(s.amount)}</em>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="rc-panel-card tx-why">
                    <h4>
                      <Sparkles size={15} strokeWidth={1.7} /> How Kira booked this
                    </h4>
                    <div className="tx-why-source">
                      <span className={`lg-dot ${meta.dot}`} /> {meta.label} · {Math.round(txn.confidence * 100)}% confident
                    </div>
                    <p>{txn.ai_reason || "No reason was recorded."}</p>
                    {txn.vector_neighbors?.length > 0 && (
                      <div className="tx-neighbors">
                        {txn.vector_neighbors.slice(0, 3).map((n: any, i: number) => (
                          <span key={i}>
                            <i>{n.account_name}</i>
                            <em>{Math.round(n.similarity * 100)}%</em>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {txn.journal_entry && (
                    <div className="rc-panel-card tx-journal">
                      <h4>Journal Entry #{txn.journal_entry.id}</h4>
                      {txn.journal_entry.lines.map((l: any, i: number) => (
                        <p key={i}>
                          <span>{l.account_name}</span>
                          <b>{l.debit > 0 ? `Dr ${money(l.debit)}` : `Cr ${money(l.credit)}`}</b>
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
              {tab === "comments" && (
                <>
                  {/* Comments from before follow-ups, kept as they were. */}
                  {txn.comments.length > 0 && (
                    <div className="rc-panel-card rc-comments">
                      <h4>Earlier comments</h4>
                      {txn.comments.map((c: any, i: number) => (
                        <div className="rc-comment" key={i}>
                          <b>{c.by}</b>
                          <small>{eventDate(c.at)}</small>
                          {c.assignee && <small>Asked {c.assignee}</small>}
                          <p>{c.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Kira: the comments sit straight in the panel's white card. */}
                  <div className="rc-panel-card tx-threads">
                    <ThreadPanel
                      kind="transaction"
                      objectId={String(txnId)}
                      objectName={`${txn.description || txn.raw_description} · ${longDate(txn.date)}`}
                      link={window.location.pathname}
                      onError={(m) => onError?.(m)}
                    />
                  </div>
                </>
              )}
              {tab === "proposals" && (
                <div className="rc-panel-card tx-proposals">
                  <h4>Locked period proposals</h4>
                  {!proposals || proposals.filter((p) => p.status === "pending").length === 0 ? (
                    <p className="tx-proposals-none">No pending proposals</p>
                  ) : (
                    proposals
                      .filter((p) => p.status === "pending")
                      .map((p) => (
                        <div key={p.id} className="tx-proposal">
                          <b>{p.label}</b>
                          <small>
                            {p.author.name} · {new Date(p.created_at.endsWith("Z") ? p.created_at : `${p.created_at}Z`).toLocaleDateString()}
                          </small>
                          {p.changes.map((c: any) => (
                            <span key={c.id}>
                              {c.label}: {c.current ?? "—"} → {c.proposed ?? "—"}
                            </span>
                          ))}
                          {p.reason && <em>{p.reason}</em>}
                        </div>
                      ))
                  )}
                </div>
              )}
              {tab === "history" && (
                <div className="rc-panel-card rc-activity">
                  <h4>History</h4>
                  {[...txn.history].reverse().map((e: any, i: number) => (
                    <div className="rc-pop-event" key={i}>
                      <span className="step">
                        <Pencil size={9} strokeWidth={2} />
                      </span>
                      <div>
                        <b>
                          {({ created: "Created", imported: "Imported", matched: "Matched", unmatched: "Unmatched" } as Record<string, string>)[e.kind] ||
                            "Edited"}{" "}
                          by {e.by}
                        </b>
                        <small>
                          {eventDate(e.at)}
                          {e.text ? ` · ${e.text}` : ""}
                        </small>
                      </div>
                    </div>
                  ))}
                  <div className="rc-pop-event">
                    <span className="step">
                      <Sparkles size={10} strokeWidth={2} />
                    </span>
                    <div>
                      <b>Booked by {meta.label}</b>
                      <small>{longDate(txn.date)}</small>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        ) : (
          <nav className="tx-rail-collapsed" aria-label="Transaction details" style={{ background: band }}>
            {tabs.map(({ id, title, Icon, badge }) => (
              <button
                type="button"
                key={id}
                title={title}
                aria-label={title}
                className={tab === id ? "active" : ""}
                onClick={() => {
                  setTab(id);
                  setPanelOpen(true);
                }}
              >
                <Icon size={20} />
                {Boolean(badge) && <small>{badge}</small>}
              </button>
            ))}
          </nav>
        )}
      </div>

      {readyRows.length > 0 && (
        <ReadyPrompt
          count={readyRows.length}
          accountName={accounts.find((a) => a.id === readyAccount)?.name || "this account"}
          placement="right"
          onIgnore={onIgnoreReady}
          onReview={() => onOpenReconciliation({ accountId: readyRows[0].account_id, month: readyRows[0].month })}
        />
      )}
    </div>
  );
};
