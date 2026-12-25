// A dashboard figure on a page of its own: its chart over the last year, the formula it is
// worked out by, and under each term of the formula the lines in the books that make it up.
// View mode reads; Edit mode hides the chart and lets the party, category, department and
// location be changed from a line, whether it came from a bank transaction or was entered by hand.
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowLeft, ArrowUp, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDot, CloudUpload, Copy, Eye, Info, Maximize2, MessageSquare, Minimize2, NotebookText, Pencil, Plus, Search, Trash2, X, Zap } from "lucide-react";
import { LayersTwo01 } from "@untitled-ui/icons-react";
import { fmtCents, fmtCurrency } from "../api";
import { ChartZeroState } from "../components/ChartZeroState";
import { CopyableAmount } from "../components/CopyableAmount";
import {
  addJournalComment,
  commentOnTransaction,
  deleteJournalEntry,
  deleteTransaction,
  listParties,
  listTeam,
  matchTransactions,
  unmatchTransaction,
  updateJournalLine,
  updateTransaction,
  updateTransactions,
} from "../graphql/books";
import { dashboardSeries, metricChart, type Metric, type MetricChart, type MetricComponent, type MetricLine, type SeriesPoint } from "../graphql/metrics";
import { comparePeriods, currentPeriod, Period, PeriodType, periodLabel, periodRange, stepPeriod } from "../routing";
import { KiraChart, STACK_COLORS, STACK_NEGATIVE_COLORS } from "../components/KiraChart";
import { BreakdownChartLoadingSkeleton, TimeseriesAreaLoadingSkeleton, TimeseriesBarLoadingSkeleton, TimeseriesLineLoadingSkeleton } from "../components/Skeleton";
import { Picker, type PickOption } from "./CategoriesView";
import { ColumnSwitch } from "./CategoryPage";
import { useTransactionColumns } from "../components/transactionColumns";
import { dimensionOptions, useDimensions } from "./DimensionsView";
import "../categories.css";
import "../chart-page.css";

type Columns = "category" | "department" | "location" | "all";
type SortBy = "date" | "amount";
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
/** Amounts in the formula are written the accountant's way: a negative goes in parentheses. */
const boxed = (v: number) => (v < 0 ? `(${fmtCurrency(Math.abs(v))})` : fmtCurrency(v));
/** Apply changes this many transactions at a time; the rest stay ticked for the next round. */
const BULK_LIMIT = 200;
/** What a tick stands for: a whole bank transaction, or one line of an entry made by hand. */
const keyOf = (l: MetricLine) => (l.transaction_id ? `t${l.transaction_id}` : l.manual ? `l${l.line_id}` : "");
type Change = { party_name?: string; category_account_id?: number; department_id?: number | null; location_id?: number | null; allow_same_account?: boolean };
/** A bank transaction is changed as a whole; an entry made by hand, line by line. */
const save = (line: MetricLine, body: Change) => {
  if (line.transaction_id) return updateTransaction(line.transaction_id, body);
  const { category_account_id, allow_same_account, ...rest } = body;
  return updateJournalLine(line.line_id, { ...rest, ...(category_account_id ? { account_id: category_account_id } : {}) });
};

/** What each figure means, for the Details panel. */
const ABOUT: Record<Metric, string> = {
  TotalCash: "Total Cash is the money the company can lay its hands on straight away. It shows whether short-term bills can be met.",
  GrossIncome: "Gross Income is the income that has actually arrived as cash, leaving out anything customers still owe.",
  NetBurn: "Net Burn is how much more cash running the business took out than it brought in. Money raised, borrowed or invested is not counted.",
  RunwayChart: "Runway is how long the company can keep going on the cash it has at the rate it has been burning it. It is worked out from the cash flow statement.",
  CashSummaryChart: "Cash Flow is all the cash that moved in and out of the business in the period, set against the cash balance.",
};

/** Parse a Kira chart key ("2026-04", "2026-Q2", or "2026") back into a Period. */
function keyToPeriod(key: string, type: PeriodType): Period {
  const year = Number(key.slice(0, 4));
  if (type === "year") return { type, year, value: 1 };
  if (type === "quarter") return { type, year, value: Number(key.split("-Q")[1]) || 1 };
  return { type, year, value: Number(key.slice(5, 7)) || 1 };
}

function CopyAmount({ value }: { value: number }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`kch-copy ${done ? "done" : ""}`}
      aria-label="Copy amount"
      title={done ? "Copied" : "Copy amount"}
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(value.toFixed(2)).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

export const ChartPage: React.FC<{
  metric: Metric;
  period: Period;
  accounts: any[];
  onBack: () => void;
  /** "Back to <page you came from>", as Kira labels it; "Back to Dashboard" when opened directly. */
  backLabel?: string;
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  onChangePeriod: (period: Period) => void;
  onAddTransaction: () => void;
  onOpenTransaction: (id: number) => void;
  onOpenEntry: (id: number) => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}> = ({ metric, period, accounts, onBack, backLabel = "Back to Dashboard", onHome, onChangePeriod, onAddTransaction, onOpenTransaction, onOpenEntry, onChanged, onError }) => {
  const [chart, setChart] = useState<MetricChart | null>(null);
  const [points, setPoints] = useState<SeriesPoint[] | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [backMenuOpen, setBackMenuOpen] = useState(false);
  const backMenuRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  // View or Edit is remembered from one visit to the next.
  const [editing, setEditingNow] = useState(() => {
    try {
      return localStorage.getItem("kira.chart.mode") === "edit";
    } catch {
      return false;
    }
  });
  const setEditing = (on: boolean) => {
    setEditingNow(on);
    try {
      localStorage.setItem("kira.chart.mode", on ? "edit" : "view");
    } catch {
      /* private window: just not remembered */
    }
  };
  const [sortBy, setSortBy] = useState<SortBy>("date");
  const [descending, setDescending] = useState(true);
  const [sortOpen, setSortOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [parties, setParties] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Rows ticked in Edit mode (see keyOf), and what the bar at the top is about to change on them.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkParty, setBulkParty] = useState("");
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkPanel, setBulkPanel] = useState<"" | "comment" | "delete" | "match" | "unmatch" | "conflict">("");
  const [note, setNote] = useState("");
  const [team, setTeam] = useState<{ id: number; name: string }[]>([]);
  const [assigning, setAssigning] = useState(false);
  const [assigneeId, setAssigneeId] = useState("");
  // One row's change, held back while its Category Conflict is being asked about.
  const [heldRow, setHeldRow] = useState<{ line: MetricLine; body: Change; message: string } | null>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  // Kira' column: Category, Department or Location (shared and kept); all three when maximized and wide enough.
  const cols = useTransactionColumns<HTMLTableElement>(departments.length + locations.length > 0);
  const columns: Columns = cols.columns;
  const setColumns = cols.choose;
  const { start, end } = periodRange(period);
  const chartInterval: PeriodType = period.allTime ? "year" : period.type;
  const seriesCount = period.allTime ? 10 : period.count && period.count > 1 ? period.count : period.type === "quarter" ? 4 : period.type === "year" ? 6 : 12;
  const label = periodLabel(period).filter(Boolean).join(" ");

  // Opened from the Runway card, it averages the net burn the card was set to (?burnIntervalCount=1|3|6).
  const lookback = Number(new URLSearchParams(window.location.search).get("burnIntervalCount")) || 3;
  const load = () => metricChart(metric, start, end, lookback).then(setChart);
  useEffect(() => {
    listParties().then((rows: { name: string }[]) => setParties(rows.map((r) => r.name))).catch(() => undefined);
  }, []);
  const prevMetricRef = useRef(metric);
  useEffect(() => {
    let current = true;
    const metricChanged = prevMetricRef.current !== metric;
    prevMetricRef.current = metric;
    if (metricChanged) {
      setChart(null);
      setPoints(null);
    }
    setHovered(null);
    metricChart(metric, start, end, lookback).then((c) => current && setChart(c));
    dashboardSeries(chartInterval, end, seriesCount)
      .then((s) => current && setPoints(s))
      .catch(() => current && setPoints([]));
    return () => {
      current = false;
    };
  }, [metric, chartInterval, seriesCount, start, end]);
  useEffect(() => {
    if (!sortOpen) return;
    const close = (e: MouseEvent) => !sortRef.current?.contains(e.target as Node) && setSortOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [sortOpen]);

  useEffect(() => {
    if (!backMenuOpen) return;
    const close = (e: MouseEvent) => !backMenuRef.current?.contains(e.target as Node) && setBackMenuOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [backMenuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (!el || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      if (document.querySelector(".cm-modal")) return;
      if (e.key.toLowerCase() === "v") setEditing(false);
      else if (e.key.toLowerCase() === "e") setEditing(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const recentViews = useMemo(() => {
    try {
      const raw = sessionStorage.getItem("kira.recentDetails");
      const parsed: { label: string; sub?: string; url: string }[] = raw ? JSON.parse(raw) : [];
      const currentUrl = window.location.pathname + window.location.search;
      if (chart?.title) {
        const entry = { label: chart.title === "Live Runway" ? "Runway" : chart.title, sub: label, url: currentUrl };
        const next = [entry, ...parsed.filter((x) => x.url !== currentUrl)].slice(0, 6);
        sessionStorage.setItem("kira.recentDetails", JSON.stringify(next));
        return next.filter((x) => x.url !== currentUrl);
      }
      return parsed;
    } catch {
      return [];
    }
  }, [chart?.title, label]);

  const months = chart?.unit === "months";
  const show = (v: number | null) => (v === null ? "Cash positive" : months ? `${v} months` : fmtCurrency(v));
  const seriesValues = useMemo(
    () =>
      (points || []).map((p) =>
        metric === "TotalCash"
          ? p.cash
          : metric === "GrossIncome"
            ? p.income
            : metric === "NetBurn"
              ? p.burn
              : metric === "RunwayChart"
                ? p.runway
                : p.net_cash
      ),
    [points, metric]
  );
  const hasActivity = seriesValues.some((v) => Boolean(v)) || (chart?.components || []).some((c) => c.count > 0);
  const text = query.trim().toLowerCase();
  const matches = (l: MetricLine) => !text || `${l.party} ${l.memo} ${l.account_name}`.toLowerCase().includes(text);
  const ordered = (lines: MetricLine[]) => {
    const k = descending ? -1 : 1;
    return [...lines].sort((a, b) => (sortBy === "date" ? k * a.date.localeCompare(b.date) : k * (Math.abs(a.amount) - Math.abs(b.amount))));
  };

  // Any account can be chosen, a bank or card included: that is how a transfer is filed.
  const accountOptions: PickOption[] = useMemo(() => accounts.filter((a) => a.active !== false).map((a) => ({ value: String(a.id), label: a.name, sub: a.code })), [accounts]);
  const partyOptions: PickOption[] = useMemo(() => parties.map((name) => ({ value: name, label: name })), [parties]);
  const none: PickOption = { value: "", label: "None" };
  const departmentOptions = useMemo(() => [none, ...dimensionOptions(departments, "department")], [departments]);
  const locationOptions = useMemo(() => [none, ...dimensionOptions(locations, "location")], [locations]);
  const dimensionName = (list: { id: number; name: string }[], id: number | null) => list.find((d) => d.id === id)?.name || "";

  async function change(line: MetricLine, body: Change, message: string) {
    if (!keyOf(line)) return;
    // The category its entry is already booked against: ask before putting it on both sides.
    if (body.category_account_id && line.other_account_ids.includes(body.category_account_id) && !body.allow_same_account) return setHeldRow({ line, body, message });
    setHeldRow(null);
    setBusy(true);
    try {
      await save(line, body);
      await load();
      onChanged(message);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------- ticked rows and the bar that changes them
  const clearPicked = () => {
    setPicked(new Set());
    setBulkParty("");
    setBulkCategory("");
    setBulkPanel("");
    setNote("");
    setAssigning(false);
    setAssigneeId("");
  };
  useEffect(clearPicked, [metric, start, end, editing]);
  const togglePicked = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  // One line per tick: for a bank transaction, the line that carries its category where there is one.
  const pickedLines = useMemo(() => {
    const byKey = new Map<string, MetricLine>();
    for (const c of chart?.components || []) {
      for (const l of c.lines) {
        const key = keyOf(l);
        if (key && picked.has(key) && (!byKey.has(key) || (l.editable && !byKey.get(key)?.editable))) byKey.set(key, l);
      }
    }
    return [...byKey.values()];
  }, [chart, picked]);
  // Comments and deleting act on the whole entry, so two ticked lines of one entry count once.
  const pickedWholes = useMemo(() => {
    const seen = new Set<number>();
    return pickedLines.filter((l) => l.transaction_id || (!seen.has(l.entry_id) && Boolean(seen.add(l.entry_id))));
  }, [pickedLines]);
  const shared = (values: string[]) => (values.length && values.every((v) => v === values[0]) ? values[0] : null);
  const sharedParty = shared(pickedLines.map((l) => l.party));
  const sharedCategory = shared(pickedLines.map((l) => (l.editable ? String(l.account_id) : "")));
  const pickedTotal = Math.round(pickedLines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const bulkChanged = Boolean(bulkParty || bulkCategory);

  async function bulk(lines: MetricLine[], work: (line: MetricLine) => Promise<unknown>, message: (n: number) => string, stillPicked: MetricLine[] = []) {
    setBusy(true);
    try {
      for (const line of lines) await work(line);
      const n = lines.length;
      await load();
      clearPicked();
      if (stillPicked.length) setPicked(new Set(stillPicked.map(keyOf)));
      onChanged(message(n));
    } catch (e: any) {
      onError(e.message);
      await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }
  const several = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const batch = pickedLines.slice(0, BULK_LIMIT);
  // Filing a line to a category its entry is already booked against puts that category on both sides.
  const conflicts = bulkCategory ? batch.filter((l) => l.other_account_ids.includes(Number(bulkCategory))) : [];
  const applyBulk = (anyway = false) => {
    if (conflicts.length && !anyway) return setBulkPanel("conflict");
    const body: Change = { ...(bulkParty ? { party_name: bulkParty } : {}), ...(bulkCategory ? { category_account_id: Number(bulkCategory) } : {}) };
    return bulk(
      batch.slice(0, 1),
      // Everything goes in one request: bank transactions and lines entered by hand together.
      () =>
        updateTransactions(
          batch.map((l) =>
            l.transaction_id
              ? { id: l.transaction_id, ...body, confirm: "category_account_id" in body, ...(conflicts.includes(l) ? { allow_same_account: true } : {}) }
              : { line_id: l.line_id, ...body }
          )
        ),
      () => `Updated ${several(batch.length, "transaction")}.`,
      pickedLines.slice(BULK_LIMIT)
    );
  };

  // Comment: opens with the question most often asked about what is ticked.
  function startComment() {
    if (bulkPanel === "comment") return setBulkPanel("");
    setNote(pickedWholes.length === 1 ? "What is this transaction for?" : "What are these transactions for?");
    setBulkPanel("comment");
    if (!team.length) listTeam().then(setTeam).catch(() => undefined);
  }
  const assignee = team.find((p) => String(p.id) === assigneeId);
  const sendComments = () => {
    const text = note.trim();
    if (!text) return;
    bulk(
      pickedWholes,
      (l) => (l.transaction_id ? commentOnTransaction(l.transaction_id, { text, assignee_id: assignee?.id ?? null }) : addJournalComment(l.entry_id, { text })),
      (n) => `Sent ${several(n, "message")}${assignee ? ` to ${assignee.name}` : ""}.`
    );
  };
  const deletePicked = () => bulk(pickedWholes, (l) => (l.transaction_id ? deleteTransaction(l.transaction_id) : deleteJournalEntry(l.entry_id)), (n) => `Deleted ${several(n, "transaction")}.`);

  // Match: two records of the same money movement become one, as in the Ledger.
  const cents = (v: number | null) => Math.round((v || 0) * 100);
  // Two records from one bank or card feed are two movements of money, never one seen twice.
  const sharesFeed = (lines: MetricLine[]) => {
    const seen = new Set<number>();
    return lines.some((l) => l.feed_account_ids.some((id) => seen.has(id)) || (l.feed_account_ids.forEach((id) => seen.add(id)), false));
  };
  const matchProblem =
    pickedLines.length < 2
      ? "At least two transactions are needed to match."
      : pickedLines.some((l) => !l.transaction_id)
      ? "Entries made by hand can't be matched."
      : pickedLines.some((l) => cents(l.transaction_amount) !== cents(pickedLines[0].transaction_amount))
      ? "Transactions with different amounts can't be matched to one another."
      : sharesFeed(pickedLines)
      ? "Transactions with the same source account can't be matched to one another."
      : "";
  const canUnmatch = pickedLines.length === 1 && pickedLines[0].matched_count > 0;
  const stamps = pickedLines.map((l) => Date.parse(`${l.date}T00:00:00`));
  const daysApart = stamps.length > 1 ? Math.round((Math.max(...stamps) - Math.min(...stamps)) / 86400000) : 0;
  // Each of the others joins the first, which is the one that stays.
  const matchPicked = () =>
    bulk(
      [pickedLines[0]],
      async (l) => {
        for (const other of pickedLines.slice(1)) await matchTransactions(l.transaction_id as number, { other_id: other.transaction_id as number });
      },
      () => "Transactions matched."
    );
  const unmatchPicked = () => bulk([pickedLines[0]], (l) => unmatchTransaction(l.transaction_id as number), () => "Transactions unmatched.");

  const showCategory = columns === "category" || columns === "all";
  const showDepartment = columns === "department" || columns === "all";
  const showLocation = columns === "location" || columns === "all";
  const open = (l: MetricLine) => (l.transaction_id ? onOpenTransaction(l.transaction_id) : onOpenEntry(l.entry_id));

  const group = (c: MetricComponent) => {
    const lines = ordered(c.lines.filter(matches));
    const heading = c.group_label || c.label;
    const when = c.range_label || label;
    const tickable = [...new Set(lines.map(keyOf).filter(Boolean))];
    const allTicked = tickable.length > 0 && tickable.every((id) => picked.has(id));
    // A term with nothing behind it is one line, as long as it comes to nothing too.
    if (!c.lines.length) {
      return (
        <p key={c.key} className="kch-empty">
          <b>{heading}</b> <span>{when}</span> {c.total ? <em>{fmtCurrency(c.total)}</em> : <i>{c.range_label ? "No activity for 3 months" : "No activity"}</i>}
        </p>
      );
    }
    return (
      <section key={c.key} className="kch-group">
        <div className="kch-group-head">
          <div>
            <b>{heading}</b> <span>{when}</span>
          </div>
          <div className="kch-group-total">
            <strong className={c.total < 0 ? "neg" : ""}>
              <CopyAmount value={c.total} />
              {fmtCurrency(c.total)}
            </strong>
            <small>
              {c.count} {c.count === 1 ? "Transaction" : "Transactions"}
            </small>
          </div>
        </div>
        {lines.length > 0 ? (
          <table className={editing ? "editing" : ""} ref={cols.ref}>
            <thead>
              <tr>
                {editing && (
                  <th className="kch-tick">
                    <input type="checkbox" aria-label={`Select every transaction under ${heading}`} checked={allTicked} disabled={!tickable.length || busy} onChange={(e) => togglePicked(tickable, e.target.checked)} />
                  </th>
                )}
                <th>Date</th>
                <th>Party</th>
                <th>Source</th>
                <th>
                  <ColumnSwitch value={columns} hasDepartments={departments.length > 0} hasLocations={locations.length > 0} onChange={setColumns} onShowAll={cols.showAll} expanded={cols.expanded} />
                </th>
                {columns === "all" && <th>Department</th>}
                {columns === "all" && <th>Location</th>}
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                // While rows are ticked, the bar does the changing and the rows just show their values.
                const canEdit = editing && l.editable && !busy && picked.size === 0;
                const ticked = picked.has(keyOf(l));
                return (
                  <tr key={`${l.entry_id}-${l.account_id}-${i}`} className={ticked ? "ticked" : ""} tabIndex={0} role="link" onClick={() => open(l)} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open(l)}>
                    {editing && (
                      <td className="kch-tick" onClick={(e) => e.stopPropagation()}>
                        {keyOf(l) && (
                          <input type="checkbox" aria-label={`Select ${l.party || l.memo || "transaction"} on ${day(l.date)}`} checked={ticked} disabled={busy} onChange={(e) => togglePicked([keyOf(l)], e.target.checked)} />
                        )}
                      </td>
                    )}
                    <td className="kch-date">{day(l.date)}</td>
                    <td>
                      {canEdit ? (
                        <div className="ld-pick" onClick={(e) => e.stopPropagation()}>
                          <Picker
                            label={`Party for ${day(l.date)}`}
                            value={l.party}
                            searchable
                            options={l.party && !parties.includes(l.party) ? [...partyOptions, { value: l.party, label: l.party }] : partyOptions}
                            placeholder="No Party"
                            onChange={(v) => v && v !== l.party && change(l, { party_name: v }, `Party changed to ${v}.`)}
                          />
                        </div>
                      ) : (
                        <span className="kch-party">
                          <i style={{ background: l.party_color || "#c1c8d9" }}>{(l.party || "?")[0].toUpperCase()}</i>
                          <span>
                            {l.party || "No Party"}
                            {l.memo && <small>{l.memo}</small>}
                          </span>
                        </span>
                      )}
                    </td>
                    <td>
                      {l.created_by ? (
                        <i className="kch-who" title={`Entered by ${l.created_by}`}>
                          {l.created_by[0].toUpperCase()}
                        </i>
                      ) : (
                        <i className="kch-feed" title="From a bank feed">
                          <CloudUpload size={14} />
                        </i>
                      )}
                    </td>
                    {showCategory && (
                      <td>
                        {canEdit ? (
                          <div className="ld-pick cat" onClick={(e) => e.stopPropagation()}>
                            <Picker
                              label={`Category for ${day(l.date)}`}
                              value={String(l.account_id)}
                              searchable
                              options={accountOptions}
                              placeholder="Select category"
                              onChange={(v) => v && Number(v) !== l.account_id && change(l, { category_account_id: Number(v) }, "Category changed.")}
                            />
                          </div>
                        ) : (
                          l.account_name
                        )}
                      </td>
                    )}
                    {showDepartment && (
                      <td>
                        {canEdit ? (
                          <div className="ld-pick" onClick={(e) => e.stopPropagation()}>
                            <Picker label={`Department for ${day(l.date)}`} value={l.department_id ? String(l.department_id) : ""} options={departmentOptions} placeholder="Select department" onChange={(v) => change(l, { department_id: v ? Number(v) : null }, "Department changed.")} />
                          </div>
                        ) : (
                          dimensionName(departments, l.department_id)
                        )}
                      </td>
                    )}
                    {showLocation && (
                      <td>
                        {canEdit ? (
                          <div className="ld-pick" onClick={(e) => e.stopPropagation()}>
                            <Picker label={`Location for ${day(l.date)}`} value={l.location_id ? String(l.location_id) : ""} options={locationOptions} placeholder="Select location" onChange={(v) => change(l, { location_id: v ? Number(v) : null }, "Location changed.")} />
                          </div>
                        ) : (
                          dimensionName(locations, l.location_id)
                        )}
                      </td>
                    )}
                    <td className={`num ${l.amount < 0 ? "neg" : ""}`}>
                      <CopyAmount value={l.amount} />
                      {fmtCurrency(l.amount)}
                    </td>
                    <td className="kch-go">
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="kch-nomatch">Nothing here matches “{query}”.</p>
        )}
      </section>
    );
  };

  return (
    <div className={`kch-page ${picked.size ? "bulking" : ""}`}>
      {picked.size > 0 && (
        <div className="kch-bulk" role="toolbar" aria-label="Change the selected transactions">
          <label className="kch-bulk-field">
            Party
            <div className="ld-pick">
              <Picker label="Party for the selected transactions" value={bulkParty || sharedParty || ""} searchable options={partyOptions} placeholder={sharedParty === null ? "Multiple" : "No Party"} onChange={(v) => setBulkParty(v === sharedParty ? "" : v)} />
            </div>
          </label>
          <label className="kch-bulk-field">
            Category
            <div className="ld-pick cat">
              <Picker label="Category for the selected transactions" value={bulkCategory || sharedCategory || ""} searchable options={accountOptions} placeholder={sharedCategory === null ? "Multiple" : "Select category"} onChange={(v) => setBulkCategory(v === sharedCategory ? "" : v)} />
            </div>
          </label>
          <div className="kch-bulk-tools">
            <button type="button" aria-label="Comment on these transactions" title="Comment on these transactions" aria-pressed={bulkPanel === "comment"} onClick={startComment}>
              <MessageSquare size={22} strokeWidth={1.5} />
            </button>
            {pickedLines.length >= 2 && (
              <button
                type="button"
                className={matchProblem ? "off" : ""}
                aria-label="Match"
                aria-disabled={Boolean(matchProblem) || undefined}
                title={matchProblem ? `Match not available: ${matchProblem}` : "Match"}
                onClick={() => !matchProblem && setBulkPanel("match")}
              >
                <LayersTwo01 width={22} height={22} />
              </button>
            )}
            {canUnmatch && (
              <button type="button" aria-label="Unmatch" title="Unmatch" onClick={() => setBulkPanel("unmatch")}>
                <LayersTwo01 width={22} height={22} />
              </button>
            )}
            <button type="button" aria-label="Delete selected transactions" title="Delete selected transactions" aria-pressed={bulkPanel === "delete"} onClick={() => setBulkPanel(bulkPanel === "delete" ? "" : "delete")}>
              <Trash2 size={22} strokeWidth={1.5} />
            </button>
            {bulkPanel === "comment" && (
              <form
                className="kch-bulk-pop comment"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendComments();
                }}
              >
                <input autoFocus value={note} maxLength={2000} aria-label="Message" onChange={(e) => setNote(e.target.value)} />
                <label className="kch-assign">
                  <input
                    type="checkbox"
                    checked={assigning}
                    disabled={!team.length}
                    onChange={(e) => {
                      setAssigning(e.target.checked);
                      if (!e.target.checked) setAssigneeId("");
                    }}
                  />
                  {assigning ? (
                    <select aria-label="Assign to" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                      <option value="">Assign to someone…</option>
                      {team.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span>Assign to someone…</span>
                  )}
                </label>
                <button type="submit" className="kch-bulk-go" disabled={busy || !note.trim() || (assigning && !assignee)}>
                  Send {pickedWholes.length === 1 ? "Message" : `${pickedWholes.length} Messages`}
                </button>
              </form>
            )}
            {bulkPanel === "delete" && (
              <div className="kch-bulk-pop" role="alertdialog" aria-label="Delete transactions">
                <span>Delete {several(pickedWholes.length, "transaction")} for good? This can't be undone.</span>
                <button type="button" className="kch-bulk-go danger" disabled={busy} onClick={deletePicked}>
                  Delete
                </button>
              </div>
            )}
          </div>
          <span className="kch-bulk-total">
            <b>Total:</b> {fmtCurrency(pickedTotal)}
          </span>
          <button type="button" className="kch-bulk-x" aria-label="Cancel transaction updates" title="Cancel" onClick={clearPicked}>
            <X size={22} />
          </button>
          <button type="button" className="kch-bulk-apply" disabled={!bulkChanged || busy} onClick={() => applyBulk()}>
            <Zap size={18} strokeWidth={1.8} /> Apply to {batch.length}
          </button>
          {pickedLines.length > BULK_LIMIT && (
            <p className="kch-bulk-limit" role="status">
              <b>Bulk actions limit reached</b> You can edit up to 200 transactions at a time. Apply this batch, then repeat for the ones still selected.
            </p>
          )}
        </div>
      )}
      {(bulkPanel === "conflict" || heldRow) && (
        <div className="ld-bulk-host ld-dialogs">
          <div
            className="cm-modal-backdrop"
            onMouseDown={(e) => {
              if (e.target !== e.currentTarget || busy) return;
              setBulkPanel("");
              setHeldRow(null);
            }}
          >
            <div className="cm-modal ld-match" role="alertdialog" aria-modal="true" aria-labelledby="kch-conflict-title">
              <div className="ld-match-body">
                <h3 id="kch-conflict-title">Category Conflict</h3>
                <p>
                  This update would cause a category to be used as both debit and credit on {several(heldRow ? 1 : conflicts.length, "transaction")}.
                </p>
              </div>
              <div className="cm-confirm-foot">
                <button
                  type="button"
                  className="cm-btn-ghost"
                  onClick={() => {
                    setBulkPanel("");
                    setHeldRow(null);
                  }}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="cm-btn-warn"
                  onClick={() => (heldRow ? change(heldRow.line, { ...heldRow.body, allow_same_account: true }, heldRow.message) : applyBulk(true))}
                  disabled={busy}
                >
                  Proceed Anyway
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {(bulkPanel === "match" || bulkPanel === "unmatch") && pickedLines.length > 0 && (
        <div className="ld-bulk-host ld-dialogs">
          <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && setBulkPanel("")}>
            <div className="cm-modal ld-match" role="dialog" aria-modal="true" aria-labelledby="kch-match-title">
              <div className="ld-match-body">
                <h3 id="kch-match-title">
                  <LayersTwo01 width={20} height={20} /> {bulkPanel === "match" ? "Match transactions?" : "Unmatch transactions?"}
                </h3>
                {bulkPanel === "match" ? (
                  <>
                    <p>Matching makes these one transaction: the first stays and the duplicates are removed.</p>
                    {daysApart >= 10 && (
                      <p>
                        These transactions are dated up to <b>{daysApart} days apart</b>.
                      </p>
                    )}
                    {pickedLines.map((l) => (
                      <button type="button" key={keyOf(l)} className="ld-match-row" onClick={() => open(l)}>
                        <span className="ld-match-date">{day(l.date)}</span>
                        <span className="ld-match-name">{l.party || l.memo || "No Party"}</span>
                        <b>{fmtCurrency(l.transaction_amount || 0)}</b>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </>
                ) : (
                  <p>The transactions matched together are split apart again, and each is booked on its own.</p>
                )}
              </div>
              <div className="cm-confirm-foot">
                <button type="button" className="cm-btn-ghost" onClick={() => setBulkPanel("")} disabled={busy}>
                  Cancel
                </button>
                <button type="button" className="cm-btn-primary" onClick={bulkPanel === "match" ? matchPicked : unmatchPicked} disabled={busy} autoFocus>
                  {bulkPanel === "match" ? "Match" : "Unmatch"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className={`kch-back-wrap ${pairClass(backLabel, onHome)}`} ref={backMenuRef}>
        <button type="button" className="kch-back" onClick={onBack}>
          <ArrowLeft size={18} /> {backLabel}
        </button>
        <HomeButton backLabel={backLabel} onHome={onHome} />
        {recentViews.length > 0 && (
          <button
            type="button"
            className="kch-back-chevron"
            aria-label="Recent detail views"
            aria-expanded={backMenuOpen}
            onClick={() => setBackMenuOpen((v) => !v)}
          >
            <ChevronDown size={15} />
          </button>
        )}
        {backMenuOpen && (
          <div className="kch-back-menu" role="menu" aria-label="Navigation history">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setBackMenuOpen(false);
                onBack();
              }}
            >
              <b>Dashboard</b>
              <small>Overview</small>
            </button>
            {recentViews.map((item) => (
              <button
                type="button"
                role="menuitem"
                key={item.url}
                onClick={() => {
                  setBackMenuOpen(false);
                  window.history.pushState(null, "", item.url);
                  window.dispatchEvent(new PopStateEvent("popstate"));
                }}
              >
                <b>{item.label}</b>
                {item.sub && <small>{item.sub}</small>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className={`kch-stage ${detailsOpen ? "with-details" : ""}`}>
      {!detailsOpen && (
        <nav className="kch-side" aria-label="Component sidebar">
          <button type="button" aria-label="Details" title="Details" onClick={() => setDetailsOpen(true)}>
            <NotebookText size={26} strokeWidth={1.5} />
          </button>
        </nav>
      )}
      {detailsOpen && chart && (
        <aside className="kch-details">
          <header>
            <span role="tablist" aria-label="Sidebar tabs">
              <i role="tab" aria-selected="true" aria-label="Details">
                <NotebookText size={24} strokeWidth={1.5} />
              </i>
            </span>
            <button type="button" aria-label="Collapse sidebar" title="Collapse sidebar" aria-expanded="true" onClick={() => setDetailsOpen(false)}>
              <Minimize2 size={16} />
            </button>
          </header>
          <div role="tabpanel" aria-label="Details">
            <h3>{chart.title === "Live Runway" ? "Runway" : chart.title}</h3>
            <p>{ABOUT[metric]}</p>
            <div className="kch-terms">
              <b>{chart.title === "Live Runway" ? "Runway" : chart.title}</b>
              <i>=</i>
              {chart.components.map((c) => (
                <React.Fragment key={c.key}>
                  {c.sign && <i>{c.sign === "-" ? "−" : c.sign}</i>}
                  <b>{c.label}</b>
                </React.Fragment>
              ))}
            </div>
          </div>
        </aside>
      )}
      <div className={`kch-panel ${wide ? "wide" : ""}`}>
        <header>
          <h1>{chart?.title || " "}</h1>
          <button type="button" className="kch-round" aria-label={wide ? "Restore" : "Maximize"} title={wide ? "Restore" : "Maximize"} onClick={() => setWide((v) => !v)}>
            {wide ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </header>
        <div className="kch-band">
          <div className="kch-stepper">
            <button
              type="button"
              aria-label="Previous period"
              disabled={Boolean(period.allTime || period.startDay)}
              onClick={() => onChangePeriod(stepPeriod(period, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              <Calendar size={18} strokeWidth={1.7} /> {label}
            </span>
            <button
              type="button"
              aria-label="Next period"
              disabled={Boolean(period.allTime || period.startDay) || comparePeriods(stepPeriod(period, 1), currentPeriod(period.type)) > 0}
              onClick={() => onChangePeriod(stepPeriod(period, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="kch-mode" role="radiogroup" aria-label="Transaction mode">
            <button type="button" role="radio" aria-checked={!editing} className={!editing ? "on" : ""} onClick={() => setEditing(false)}>
              <Eye size={18} strokeWidth={1.7} /> View
            </button>
            <button type="button" role="radio" aria-checked={editing} className={editing ? "on" : ""} onClick={() => setEditing(true)}>
              <Pencil size={16} strokeWidth={1.7} /> Edit
            </button>
          </div>
          <button type="button" className="kch-pill" onClick={onAddTransaction}>
            <Plus size={20} strokeWidth={1.7} /> Add Transaction
          </button>
        </div>

        <div className="kch-body">
          {!editing && (
            <section className="kch-card">
              <div className="kch-card-head">
                <div>
                  <h2>
                    {chart?.title}
                    {metric === "TotalCash" && (
                      <span
                        className="kw-info"
                        tabIndex={0}
                        aria-label="Balances may have variations since fees, dividends, and interest are not accessible through some bank APIs."
                      >
                        <Info size={12} strokeWidth={1.8} />
                        <span className="kw-info-tip" role="tooltip">
                          Balances may have variations since fees, dividends, and interest are not accessible through some bank APIs.
                        </span>
                      </span>
                    )}
                    {chart?.basis && <span className="kch-badge">{chart.basis.toUpperCase()}</span>}
                  </h2>
                  <p>{hovered !== null && points?.[hovered] ? points[hovered].key : label}</p>
                </div>
                {chart && hasActivity && (
                  <strong>
                    <CopyableAmount
                      copyText={
                        hovered !== null && points?.[hovered]
                          ? seriesValues[hovered] !== null
                            ? Number(seriesValues[hovered]).toFixed(2)
                            : undefined
                          : chart.value !== null
                            ? chart.value.toFixed(2)
                            : undefined
                      }
                    >
                      {hovered !== null && points?.[hovered] ? show(seriesValues[hovered]) : show(chart.value)}
                    </CopyableAmount>
                  </strong>
                )}
              </div>
              <div className="kch-chart">
                {!chart || !points ? (
                  metric === "TotalCash" ? (
                    <TimeseriesAreaLoadingSkeleton height={218} />
                  ) : metric === "RunwayChart" ? (
                    <TimeseriesLineLoadingSkeleton height={218} />
                  ) : metric === "CashSummaryChart" ? (
                    <BreakdownChartLoadingSkeleton height={218} />
                  ) : (
                    <TimeseriesBarLoadingSkeleton height={218} />
                  )
                ) : !hasActivity ? (
                  <ChartZeroState
                    variant={metric === "TotalCash" ? "stack" : metric === "CashSummaryChart" ? "flow" : metric === "RunwayChart" ? "line" : "bar"}
                    height={218}
                  />
                ) : (
                  <KiraChart
                    keys={points.map((p) => p.key)}
                    interval={chartInterval}
                    kind={metric === "TotalCash" ? "stack" : metric === "CashSummaryChart" ? "flow" : metric === "RunwayChart" ? "line" : "bar"}
                    unit={months ? "months" : "money"}
                    height={218}
                    values={metric === "TotalCash" || metric === "CashSummaryChart" ? undefined : seriesValues}
                    stacks={
                      metric === "TotalCash"
                        ? (points[0]?.cash_accounts || []).map((a, k) => ({ name: a.name, values: points.map((p) => p.cash_accounts[k]?.amount || 0) }))
                        : undefined
                    }
                    flow={
                      metric === "CashSummaryChart"
                        ? {
                            inflow: points.map((p) => p.cash_in + Math.max(p.financing, 0) + Math.max(p.investing, 0)),
                            outflow: points.map((p) => p.gross_burn + Math.max(-p.financing, 0) + Math.max(-p.investing, 0)),
                            net: points.map((p) => p.net_cash),
                          }
                        : undefined
                    }
                    onHover={setHovered}
                    onClick={(i) => {
                      const pt = points[i];
                      if (pt) onChangePeriod(keyToPeriod(pt.key, chartInterval));
                    }}
                    tooltip={(i) => {
                      const p = points[i];
                      if (!p) return null;
                      if (metric === "TotalCash") {
                        const stackDown = points.length > 1 && (points[0]?.cash || 0) > (points[points.length - 1]?.cash || 0);
                        const pal = stackDown ? STACK_NEGATIVE_COLORS : STACK_COLORS;
                        const rows = p.cash_accounts.map((a, k) => ({ ...a, color: pal[k % pal.length] })).filter((a) => a.amount !== 0).reverse();
                        if (!rows.length) return null;
                        return (
                          <div className="dch-tip-list">
                            {rows.map((a) => (
                              <div key={a.name} className="dch-tip-account">
                                <span>
                                  {a.name} <i style={{ background: a.color }} />
                                </span>
                                <b>{fmtCents(a.amount)}</b>
                              </div>
                            ))}
                          </div>
                        );
                      }
                      if (metric === "CashSummaryChart") {
                        const parts = [
                          { label: "Financing Activities", v: p.financing },
                          { label: "Gross Income", v: p.cash_in },
                          { label: "Investing Activities", v: p.investing },
                          { label: "Gross Burn", v: -p.gross_burn },
                        ];
                        if (parts.every((x) => !x.v) && !p.net_cash) return null;
                        return (
                          <div className="dch-tip-list right">
                            {parts
                              .sort((x, y) => y.v - x.v)
                              .map((x) => (
                                <div key={x.label}>
                                  <small>{x.label}</small>
                                  <b>{fmtCents(x.v)}</b>
                                </div>
                              ))}
                            <hr />
                            <div>
                              <small>Net Cash</small>
                              <b>{fmtCents(p.net_cash)}</b>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div className="dch-tip-list">
                          <div>
                            <small>{p.key}</small>
                            <b>{months ? show(seriesValues[i]) : fmtCents(Number(seriesValues[i] || 0))}</b>
                          </div>
                        </div>
                      );
                    }}
                  />
                )}
              </div>
            </section>
          )}

          <div className="kch-tools">
            <span className="kch-tab">
              <CircleDot size={18} strokeWidth={1.6} /> Transactions
            </span>
            <div className="kch-sort-wrap" ref={sortRef}>
              <button type="button" className="kch-sort" aria-label="Sort" aria-expanded={sortOpen} onClick={() => setSortOpen((v) => !v)}>
                <ArrowDownUp size={18} />
              </button>
              {sortOpen && (
                <div className="kch-sort-box" role="dialog" aria-label="Sort By">
                  <b>Sort By</b>
                  {(["date", "amount"] as SortBy[]).map((by) => (
                    <button
                      key={by}
                      type="button"
                      aria-pressed={sortBy === by}
                      aria-label={`Sort by ${by === "date" ? "Date" : "Amount"}`}
                      className={sortBy === by ? "on" : ""}
                      onClick={() => {
                        // Choosing the one already in use turns it the other way round.
                        if (sortBy === by) setDescending((v) => !v);
                        else {
                          setSortBy(by);
                          setDescending(true);
                        }
                      }}
                    >
                      {by === "date" ? "Date" : "Amount"}
                      {sortBy === by && (descending ? <ArrowDown size={16} /> : <ArrowUp size={16} />)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {chart && (
            <>
              <div className="kch-formula" aria-label="How this figure is worked out">
                <span className="kch-box result">
                  <b>{chart.title === "Live Runway" ? "Runway" : chart.title}</b>
                  {months ? (chart.value === null ? "Cash positive" : `${chart.value} months`) : boxed(chart.value || 0)}
                </span>
                <i>=</i>
                {chart.components.map((c) => (
                  <React.Fragment key={c.key}>
                    {c.sign && <i>{c.sign === "-" ? "−" : c.sign}</i>}
                    <span className="kch-box">
                      <b>{c.label}</b>
                      {boxed(c.total)}
                    </span>
                  </React.Fragment>
                ))}
              </div>
              <label className="kch-search" role="search">
                <Search size={18} strokeWidth={1.6} />
                <input
                  value={query}
                  placeholder="Search transactions"
                  aria-label="Search transactions"
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && query) {
                      e.stopPropagation();
                      setQuery("");
                    }
                  }}
                />
              </label>
              {chart.components.map(group)}
            </>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};
