import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDimensions } from "./DimensionsView";
import { ChevronDown, FileText, Rows2, Rows3, Settings, Square, X } from "lucide-react";
import { api, fmtCents, fmtCurrency, fmtWhole } from "../api";
import { AgingChart, agingTitle } from "../components/AgingChart";
import { ChartZeroState } from "../components/ChartZeroState";
import { CopyableAmount } from "../components/CopyableAmount";
import { Card } from "../components/DashboardCards";
import { KiraChart } from "../components/KiraChart";
import { KiraCheckbox, ToggleButtons } from "../components/KiraUI";
import {
  SkeletonInsightLines,
  SkeletonStatementRows,
  TimeseriesBarLoadingSkeleton,
  TimeseriesLineLoadingSkeleton,
} from "../components/Skeleton";
import { defaultPeriod, Period, periodLabel, periodRange } from "../routing";
import {
  getDashboard,
  getStatement,
  listBills,
  listInvoices,
  profitAndLoss,
} from "../graphql/books";
import { CardHead, ChangeNote, periodName, useWidgetData, Widget } from "../components/DashboardWidgets";
import { DSvgIou, DSvgWallet02 } from "../components/KiraPageIcons";
import type { LayoutWidget } from "../graphql/layout";
import {
  COUNT_CHOICES,
  COUNT_UNIT,
  defaultTableOptions,
  StatementOptionsPanel,
  StatementTable,
  type Interval,
  type StatementTableData,
  type TableOptions,
} from "./StatementParts";

type StatementType = "pnl" | "balance-sheet" | "cash-flow" | "ar-aging" | "ap-aging";
type Density = "summary" | "sections" | "detail";

interface ReportsProps {
  initialMode?: "statements" | "budgets" | "custom";
  /** When set, the statement comes from the URL and the header shows the tabs. */
  statement?: StatementType;
  period?: Period | null;
  companyName?: string;
  /** Incremented by the header's Download Statements button. */
  downloadSignal?: number;
  onDrilldown: (accountId: number, label?: string, start?: string, end?: string) => void;
  onAskKira?: (q: string) => void;
}

const TITLES: Record<string, string> = {
  pnl: "Profit & Loss",
  "balance-sheet": "Balance Sheet",
  "cash-flow": "Cash Flow",
};
const AGING_BUCKETS = ["Current", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

function columnLabel(key: string): string {
  const d = new Date(`${key}T00:00:00`);
  const month = d.toLocaleDateString("en-US", { month: "short" });
  return `${month} '${String(d.getFullYear()).slice(2)}`;
}

function lastDayOfMonth(isoMonthStart: string): string {
  const [y, m] = isoMonthStart.split("-").map(Number);
  const last = new Date(y, m, 0);
  return `${y}-${String(m).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
}

/** Format percentage delta cleanly with Kira' extreme bounds clamping. */
function formatDeltaPct(raw: number): string {
  const abs = Math.abs(raw);
  if (abs === 0) return "Stable";
  if (abs > 1000) return raw > 0 ? "Over 1000%" : "Over -1000%";
  if (abs < 1) return raw > 0 ? "Under 1%" : "Under -1%";
  const pct = Math.round(raw);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

/** Latest column against the average of the earlier columns. */
function deltaAvg(values: (number | null)[]): string {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return "-";
  const latest = nums[nums.length - 1];
  const prior = nums.slice(0, -1);
  const avg = prior.reduce((s, v) => s + v, 0) / prior.length;
  if (!avg) return "-";
  return formatDeltaPct(((latest - avg) / Math.abs(avg)) * 100);
}

/** Latest column against the immediately preceding column. */
function deltaMoM(values: (number | null)[]): string {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return "-";
  const latest = nums[nums.length - 1];
  const prev = nums[nums.length - 2];
  if (!prev) return "-";
  return formatDeltaPct(((latest - prev) / Math.abs(prev)) * 100);
}

function daysPastDue(dueDate: string, asOf: string): number {
  const ms = new Date(`${asOf}T00:00:00`).getTime() - new Date(`${dueDate}T00:00:00`).getTime();
  return Math.round(ms / 86400000);
}

function agingBucket(days: number): string {
  if (days <= 0) return AGING_BUCKETS[0];
  if (days <= 30) return AGING_BUCKETS[1];
  if (days <= 60) return AGING_BUCKETS[2];
  if (days <= 90) return AGING_BUCKETS[3];
  return AGING_BUCKETS[4];
}

const AnalysisCard: React.FC<{
  title: string;
  subtitle: string;
  company: string;
  verb: string;
  noun: string;
  month: string;
  priorMonth: string;
  rows: any[];
  onRow: (row: any) => void;
}> = ({ title, subtitle, company, verb, noun, month, priorMonth, rows, onRow }) => {
  const current = rows.reduce((s, r) => s + (r.values[r.values.length - 1] || 0), 0);
  const prior = rows.reduce((s, r) => s + (r.values[r.values.length - 2] || 0), 0);
  const top = rows
    .map((r) => ({ ...r, latest: r.values[r.values.length - 1] || 0 }))
    .filter((r) => r.latest > 0)
    .sort((a, b) => b.latest - a.latest)
    .slice(0, 5);
  const max = top[0]?.latest || 1;
  const change = prior ? Math.round(((current - prior) / Math.abs(prior)) * 100) : null;

  return (
    <div className="kd-card st-analysis">
      <div className="kd-head">
        <div className="kd-title">{title}</div>
        <div className="kd-sub">{subtitle}</div>
      </div>
      {current === 0 && prior === 0 ? (
        <p className="st-sentence">
          <b>{company}</b> had no {noun} in {month} or the prior month.
        </p>
      ) : (
        <>
          <p className="st-sentence">
            <b>{company}</b> {verb} <b>{fmtWhole(current)}</b> in {month}
            {change !== null && (
              <>
                , {change >= 0 ? "up" : "down"} {Math.abs(change)}% from {priorMonth}
              </>
            )}
            .
          </p>
          <div className="st-lines">
            {top.map((r) => (
              <button type="button" key={r.account_id} className="st-line" onClick={() => onRow(r)}>
                <span className="st-line-text">
                  <span>{r.name}</span>
                  <b>{fmtWhole(r.latest)}</b>
                </span>
                <span className="kd-list-bar" style={{ width: `${(r.latest / max) * 100}%` }} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const StatementToolbar: React.FC<{
  months?: number;
  setMonths?: (m: number) => void;
  /** Kira' period buttons: 1mo 3mo 6mo 12mo, 1qtr 2qtr 4qtr 8qtr, … */
  counts?: number[];
  unit?: string;
  density: Density;
  setDensity: (d: Density) => void;
  optionsOpen: boolean;
  setOptionsOpen: (fn: (v: boolean) => boolean) => void;
  onDownload: () => void;
  /** Kira' Download ▾: PDF / XLS. */
  onDownloadAs?: (format: "pdf" | "xlsx") => void;
}> = ({ months, setMonths, counts = [1, 3, 6, 12], unit = "mo", density, setDensity, optionsOpen, setOptionsOpen, onDownload, onDownloadAs }) => (
  <div className="st-tools">
    {setMonths && !optionsOpen && (
      <div className="st-seg">
        {counts.map((m) => (
          <button
            type="button"
            key={m}
            className={months === m ? "active" : ""}
            onClick={() => setMonths(m)}
          >
            {m}
            <small>{unit}</small>
          </button>
        ))}
      </div>
    )}
    <ToggleButtons
      className="st-density-toggle"
      aria-label="Row detail"
      value={density}
      onChange={setDensity}
      options={[
        { value: "summary", icon: <Square size={15} strokeWidth={1.7} />, title: "Summary rows only", "aria-label": "Summary rows only" },
        { value: "sections", icon: <Rows2 size={15} strokeWidth={1.7} />, title: "Section totals", "aria-label": "Section totals" },
        { value: "detail", icon: <Rows3 size={15} strokeWidth={1.7} />, title: "All rows", "aria-label": "All rows" },
      ]}
    />
    <button
      type="button"
      className={`st-btn ${optionsOpen ? "on" : ""}`}
      onClick={() => setOptionsOpen((v) => !v)}
    >
      <Settings size={18} strokeWidth={1.7} /> Options
    </button>
    <DownloadSplit onDownload={onDownloadAs ? () => onDownloadAs("pdf") : onDownload} onDownloadAs={onDownloadAs} />
  </div>
);

/** Kira' "PDF Download" split button; the chevron ("More download options") offers PDF and XLS. */
const DownloadSplit: React.FC<{ onDownload: () => void; onDownloadAs?: (format: "pdf" | "xlsx") => void }> = ({ onDownload, onDownloadAs }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);
  return (
    <div className="st-split" ref={ref}>
      <button type="button" className="st-btn left" aria-label="PDF Download" onClick={onDownload}>
        <FileText size={18} strokeWidth={1.7} /> Download
      </button>
      <button type="button" className="st-btn right" aria-label="More download options" aria-expanded={open} onClick={() => (onDownloadAs ? setOpen((v) => !v) : onDownload())}>
        <ChevronDown size={18} strokeWidth={1.7} />
      </button>
      {open && onDownloadAs && (
        <div className="sp-dlmenu" role="menu">
          <button type="button" role="menuitem" onClick={() => (setOpen(false), onDownloadAs("pdf"))}>
            <span className="sp-fmt">PDF</span> Download PDF
          </button>
          <button type="button" role="menuitem" onClick={() => (setOpen(false), onDownloadAs("xlsx"))}>
            <span className="sp-fmt xls">XLS</span> Download XLS
          </button>
        </div>
      )}
    </div>
  );
};

const BalanceSheetMetricCard: React.FC<{
  title: string;
  metricKey: "assets" | "liabilities";
  period: Period;
  fallbackSubtitle: string;
  keys: string[];
  rawLabels: boolean;
  chartRows: any[];
}> = ({ title, metricKey, period, fallbackSubtitle, keys, rawLabels, chartRows }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const allIso = keys.length > 0 && keys.every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const quarterly = period.type === "quarter" && allIso && keys.length >= 6;
  const indices = quarterly
    ? keys.map((_, i) => i).filter((i) => (keys.length - 1 - i) % 3 === 0)
    : keys.map((_, i) => i);
  const shownKeys = indices.map((i) => keys[i]);
  const shownRows = indices.map((i) => chartRows[i]);
  const chartInterval: Interval = quarterly ? "quarter" : "month";
  const values = shownRows.map((r: any) => Number(r?.[metricKey] || 0));
  const last = Math.max(0, values.length - 1);
  const at = hovered !== null && hovered < values.length ? hovered : last;
  const currentVal = values.length ? values[at] : null;
  const prevVal = at > 0 ? values[at - 1] : null;
  const activeKey = shownKeys[at] || "";
  const isIsoKey = /^\d{4}-\d{2}-\d{2}$/.test(activeKey);
  const subtitle = isIsoKey ? periodName(activeKey, chartInterval) : shownRows[at]?.label || fallbackSubtitle;
  const icon = metricKey === "assets" ? <DSvgWallet02 size={28} /> : <DSvgIou size={28} />;

  return (
    <div className="kd-card kw-metric size-m st-bs-card">
      <CardHead
        title={title}
        icon={icon}
        value={currentVal !== null ? fmtCents(currentVal) : undefined}
        subtitle={subtitle}
        note={
          isIsoKey && at > 0 ? (
            <ChangeNote
              current={currentVal}
              previous={prevVal}
              inverted={metricKey === "liabilities"}
              prevKey={activeKey}
              interval={chartInterval}
            />
          ) : undefined
        }
      />
      <div className="kw-chart">
        <KiraChart
          keys={shownKeys}
          rawLabels={rawLabels}
          interval={chartInterval}
          kind="line"
          height={186}
          values={values}
          onHover={setHovered}
          tooltip={(i) => (
            <div className="dch-tip-list">
              <div>
                <small>{isIsoKey ? periodName(shownKeys[i], chartInterval) : shownRows[i]?.label || shownKeys[i]}</small>
                <b>{fmtCents(Number(shownRows[i]?.[metricKey] || 0))}</b>
              </div>
            </div>
          )}
        />
      </div>
    </div>
  );
};

export const ReportsView: React.FC<ReportsProps> = ({
  initialMode = "statements",
  statement,
  period,
  companyName = "Your company",
  downloadSignal = 0,
  onDrilldown,
}) => {
  const [tab, setTab] = useState<StatementType>(statement || "pnl");
  // The graphs above a statement cover the twelve months to the period, as on Kira.
  const [months] = useState<number>(12);
  const [density, setDensity] = useState<Density>("detail");
  const [report, setReport] = useState<any>(null);
  const [analysis, setAnalysis] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [agingHovered, setAgingHovered] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [showCodes, setShowCodes] = useState(false);
  const [basis, setBasis] = useState<"accrual" | "cash">("accrual");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [numberFormat, setNumberFormat] = useState<"rounded" | "decimal">("rounded");
  const [showTrendline, setShowTrendline] = useState(true);
  const [showTotal, setShowTotal] = useState(false);
  const [showPctOfBase, setShowPctOfBase] = useState(false);
  const [varianceMode, setVarianceMode] = useState<"avg" | "mom" | "none">("avg");
  // Budgets & Insights state (Kira BudgetsScene-D39sN1X4.js & Insights-B6m49_hL.js)
  const [budgets, setBudgets] = useState<any[]>([]);
  const [activeBudgetId, setActiveBudgetId] = useState<string>("");
  const [budgetSubTab, setBudgetSubTab] = useState<"bva" | "budget">("bva");
  const [newBudgetOpen, setNewBudgetOpen] = useState(false);
  const [newBudgetName, setNewBudgetName] = useState("FY 2026 Forecast");
  const [newBudgetYear, setNewBudgetYear] = useState(2026);
  const [aiInsights, setAiInsights] = useState<any[]>([]);
  // P&L drill-down by department or location, as on Kira: one column each instead of months.
  const [drillBy, setDrillBy] = useState<"" | "department" | "location">("");
  const [drillIds, setDrillIds] = useState<number[]>([]);
  const [hideUnassigned, setHideUnassigned] = useState(false);
  const [hideOther, setHideOther] = useState(false);
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const drillRows = drillBy === "department" ? departments : drillBy === "location" ? locations : [];
  const drilling = tab === "pnl" && Boolean(drillBy);

  useEffect(() => {
    if (statement) setTab(statement);
  }, [statement]);

  const activePeriod = period || defaultPeriod();
  const asOf = periodRange(activePeriod).end;
  const [boldLabel, restLabel] = periodLabel(activePeriod);
  const periodText = [boldLabel, restLabel].filter(Boolean).join(" ");
  const asOfText = `as of ${longDate(asOf)}`;

  // Kira' statement table, built by the server for the period's interval, with its Statement Options.
  const interval: Interval = activePeriod.type === "quarter" || activePeriod.type === "year" ? activePeriod.type : "month";
  const lastPeriod = { type: activePeriod.type, year: activePeriod.year, value: activePeriod.value } as Period;
  const lastStart = periodRange(lastPeriod).start;
  const [tableOptsBy, setTableOptsBy] = useState<Record<Interval, TableOptions>>(() => ({
    month: defaultTableOptions("month"),
    quarter: defaultTableOptions("quarter"),
    year: defaultTableOptions("year"),
  }));
  const tableOpts = tableOptsBy[interval];
  const setTableOpts = (patch: Partial<TableOptions>) => setTableOptsBy((m) => ({ ...m, [interval]: { ...m[interval], ...patch } }));
  const [table, setTable] = useState<StatementTableData | null>(null);
  const tableKind = tab === "pnl" ? "profit_and_loss" : tab === "balance-sheet" ? "balance_sheet" : tab === "cash-flow" ? "cash_flow" : null;
  const tableKey = JSON.stringify(tableOpts);
  // A new statement or period starts from the skeleton; a changed option keeps the table (and its Options) while it reloads.
  const tableFor = useRef("");
  useEffect(() => {
    if (!tableKind) return;
    let live = true;
    const what = `${tableKind}|${interval}|${lastStart}`;
    if (tableFor.current !== what) {
      tableFor.current = what;
      setTable(null);
    }
    api<StatementTableData>("/api/statements/table", {
      method: "POST",
      body: JSON.stringify({ kind: tableKind, interval, period_start: lastStart, basis: tableKind === "cash_flow" ? "accrual" : basis, options: tableOpts }),
    }).then(
      (d) => live && setTable(d),
      () => live && setTable(null)
    );
    return () => {
      live = false;
    };
  }, [tableKind, interval, lastStart, basis, tableKey]);
  // "July - September, 2026" / "October 2026" / "as of September 30, 2026", as Kira titles a statement.
  const statementSubtitle = (() => {
    if (tab === "balance-sheet") return asOfText;
    const { start: s0, end: e0 } = periodRange(activePeriod);
    const s1 = new Date(`${s0}T00:00:00`),
      e1 = new Date(`${e0}T00:00:00`);
    if (s1.getMonth() === e1.getMonth() && s1.getFullYear() === e1.getFullYear()) return s1.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const m = (d: Date) => d.toLocaleDateString("en-US", { month: "long" });
    return s1.getFullYear() === e1.getFullYear() ? `${m(s1)} - ${m(e1)}, ${e1.getFullYear()}` : `${m(s1)} ${s1.getFullYear()} - ${m(e1)} ${e1.getFullYear()}`;
  })();
  const downloadAs = (format: "pdf" | "xlsx") => {
    const part = tab === "pnl" ? "profit_and_loss" : tab === "balance-sheet" ? "balance_sheet" : tab === "cash-flow" ? "cash_flows" : tab === "ar-aging" ? "ar_aging" : "ap_aging";
    const { start: s0, end: e0 } = periodRange(activePeriod);
    window.location.href = `/api/ledger/financial-package?${new URLSearchParams({ start: s0, end: e0, format, parts: part })}`;
  };
  // The graphs above a statement are the dashboard's own cards (Kira shows the same ones on both pages).
  const cardTypes = useMemo(() => ["CashSummaryChart"], []);
  const cardExtra = useWidgetData(activePeriod, cardTypes);
  const [dash, setDash] = useState<any>(null);
  useEffect(() => {
    getDashboard().then(setDash, () => setDash({}));
  }, []);
  const card = (type: string) => ({ id: `stmt-${type}`, type, text: "" }) as LayoutWidget;

  useEffect(() => {
    if (tab === "ar-aging") {
      listInvoices().then(setInvoices);
      return;
    }
    if (tab === "ap-aging") {
      listBills().then(setBills);
      return;
    }
    let stale = false;
    setLoading(true);
    const param = tab === "balance-sheet" ? `as_of=${asOf}` : `end=${asOf}`;
    const drill =
      tab === "pnl" && drillBy
        ? `&by=${drillBy}${drillIds.length ? `&ids=${drillIds.join(",")}` : ""}${hideUnassigned ? "&hide_unassigned=true" : ""}${hideOther ? "&hide_other=true" : ""}`
        : "";
    const basisParam = tab === "pnl" || tab === "balance-sheet" ? `&basis=${basis}` : "";
    getStatement(tab, `months=${months}&${param}${drill}${basisParam}`)
      .then((r) => {
        if (!stale) setReport(r);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [tab, months, asOf, drillBy, drillIds, hideUnassigned, hideOther, basis]);

  // The analysis cards compare the selected month with the month before it.
  useEffect(() => {
    if (tab !== "pnl") return;
    profitAndLoss(`months=2&end=${asOf}&basis=${basis}`).then(setAnalysis);
    api("/api/insights")
      .then((res: any) => setAiInsights(Array.isArray(res) ? res : res?.items || []))
      .catch(() => undefined);
  }, [tab, asOf]);

  useEffect(() => {
    if (initialMode !== "budgets") return;
    api("/api/budgets")
      .then((res: any) => {
        const list = Array.isArray(res) ? res : res?.items || [];
        setBudgets(list);
        if (list.length > 0 && !activeBudgetId) {
          setActiveBudgetId(list[0].id);
        }
      })
      .catch(() => undefined);
  }, [initialMode, activeBudgetId]);

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBudgetName.trim()) return;
    const created = await api<any>("/api/budgets", {
      method: "POST",
      body: JSON.stringify({
        name: newBudgetName.trim(),
        fiscalYear: newBudgetYear,
      }),
    });
    setBudgets((prev) => [created, ...prev]);
    setActiveBudgetId(created.id);
    setNewBudgetOpen(false);
  };

  const colLabel = (i: number) => (report?.drill_down ? report.periods[i] : columnLabel(report.keys[i]));

  function handleCellClick(row: any, colIdx?: number) {
    if (!row.account_id) return;
    if (report?.drill_down) {
      onDrilldown(row.account_id, `${row.name} (${colIdx === undefined ? "all" : report.periods[colIdx]})`, report.start, report.end);
      return;
    }
    if (colIdx === undefined || !report?.keys) {
      onDrilldown(row.account_id, `${row.code} ${row.name}`);
      return;
    }
    const key = report.keys[colIdx];
    const label = columnLabel(key);
    if (report.point_in_time) {
      onDrilldown(row.account_id, `${row.name} (through ${label})`, undefined, key);
    } else {
      onDrilldown(row.account_id, `${row.name} (${label})`, key, lastDayOfMonth(key));
    }
  }

  function saveCsv(lines: string[], name: string) {
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportCsv() {
    if (tab === "ar-aging" || tab === "ap-aging") {
      const lines = ["Name,Number,Due Date,Aging,Amount"];
      for (const item of agingRows) {
        lines.push(`"${item.name}",${item.number},${item.due},${item.bucket},${item.amount}`);
      }
      saveCsv(lines, `Kira_${tab}_${asOf}.csv`);
      return;
    }
    if (table) {
      const lines = [["", ...table.columns.map((c) => c.label)].map((c) => `"${c}"`).join(",")];
      for (const b of table.blocks) {
        if (b.type === "section") {
          lines.push(`"${b.title}"`);
          for (const r of b.rows || []) lines.push([`"${r.code ? `${r.code} ` : ""}${r.name}"`, ...r.values.map((v) => v ?? "")].join(","));
          lines.push([`"Total ${b.title}"`, ...b.values.map((v) => v ?? "")].join(","));
        } else lines.push([`"${b.title}"`, ...b.values.map((v) => v ?? "")].join(","));
      }
      saveCsv(lines, `Kira_${tab}_${asOf}.csv`);
      return;
    }
    if (!report) return;
    const sumVals = (vals: (number | null | undefined)[]) =>
      vals.reduce<number>((s, v) => s + (v || 0), 0);
    const lines: string[] = [];
    const headers = ["Category", ...report.keys.map((_: string, i: number) => colLabel(i))];
    if (showTotalCol) headers.push("Total");
    lines.push(headers.map((c) => `"${c}"`).join(","));
    for (const b of report.blocks || []) {
      if (b.type === "summary") {
        const vals = b.values || [];
        lines.push([`"${b.title}"`, ...vals, ...(showTotalCol ? [sumVals(vals)] : [])].join(","));
      } else {
        for (const r of b.rows || []) {
          const vals = r.values || [];
          lines.push(
            [`"${r.code ? `${r.code} ` : ""}${r.name}"`, ...vals, ...(showTotalCol ? [sumVals(vals)] : [])].join(",")
          );
        }
        const totals = b.totals || [];
        lines.push([`"Total ${b.title}"`, ...totals, ...(showTotalCol ? [sumVals(totals)] : [])].join(","));
      }
    }
    saveCsv(lines, `Kira_${tab}_${months}M_${asOf}.csv`);
  }

  // Aging lists items still open on the as-of date, bucketed by days past due.
  const agingSource = tab === "ar-aging" ? invoices : bills;
  const agingRows = agingSource
    .filter((x) => {
      if (tab === "ap-aging" && (x.status === "review" || x.status === "pending_approval")) return false;
      const issued = tab === "ar-aging" ? x.issue_date : x.bill_date;
      return issued <= asOf && (x.status !== "paid" || (x.paid_date && x.paid_date > asOf));
    })
    .map((x) => {
      const days = daysPastDue(x.due_date, asOf);
      return {
        id: x.id,
        name: tab === "ar-aging" ? x.customer : x.vendor,
        number: x.number,
        due: x.due_date,
        days,
        bucket: agingBucket(days),
        amount: x.amount,
      };
    })
    .sort((a, b) => b.days - a.days);
  const agingTotal = agingRows.reduce((s, x) => s + x.amount, 0);
  const agingAmounts = AGING_BUCKETS.map((b) =>
    agingRows.filter((x) => x.bucket === b).reduce((s, x) => s + x.amount, 0)
  );

  useEffect(() => {
    if (downloadSignal > 0) handleExportCsv();
    // Runs only when the header button is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadSignal]);

  const chartRows = report?.keys
    ? report.keys.map((k: string, i: number) => {
        const row: any = { label: colLabel(i) };
        for (const b of report.blocks) {
          row[b.key] = b.type === "summary" ? b.values[i] : b.totals[i];
        }
        return row;
      })
    : [];

  const n = report?.keys?.length || months;
  const showTotalCol = Boolean(showTotal && !report?.drill_down);
  const showVarianceCol = Boolean(!report?.drill_down && varianceMode !== "none");
  const extraCols = report?.drill_down ? 1 : (showTotalCol ? 1 : 0) + (showVarianceCol ? 1 : 0);
  const colW = showPctOfBase ? "112px" : numberFormat === "decimal" ? "92px" : "70px";
  const gridStyle = { "--st-cols": n + extraCols, "--st-col-w": colW } as React.CSSProperties;
  const fmtAmt = (v: number | null | undefined) => {
    if (v === null || v === undefined || Number.isNaN(v)) return "-";
    return numberFormat === "decimal" ? fmtCents(v) : fmtWhole(v);
  };
  const baseBlockKey = tab === "pnl" ? "revenue" : tab === "balance-sheet" ? "assets" : "";
  const baseBlock = (report?.blocks || []).find((b: any) => b.key === baseBlockKey);
  const baseValues: number[] = baseBlock ? (baseBlock.type === "summary" ? baseBlock.values : baseBlock.totals) || [] : [];

  const renderValues = (values: (number | null)[], row?: any) => {
    const rowSum = values.reduce<number>((s, v) => s + (v || 0), 0);
    return (
      <>
        <span />
        {values.map((v, i) => {
          const denom = baseValues[i];
          const pct = showPctOfBase && denom ? Math.round(((v || 0) / Math.abs(denom)) * 100) : null;
          return (
            <span
              key={i}
              className="st-cell"
              onClick={row ? () => handleCellClick(row, i) : undefined}
            >
              {v === null || v === undefined ? (
                fmtAmt(v)
              ) : (
                <CopyableAmount placement="overlay" copyText={v.toFixed(2)}>
                  {fmtAmt(v)}
                  {pct !== null && <small className="ml-1 text-[10px] text-[#7080a5] font-semibold">({pct}%)</small>}
                </CopyableAmount>
              )}
            </span>
          );
        })}
        {report?.drill_down ? (
          <span className="st-cell st-delta">{fmtAmt(rowSum)}</span>
        ) : (
          <>
            {showTotalCol && <span className="st-cell st-delta">{fmtAmt(rowSum)}</span>}
            {showVarianceCol && (
              <span className="st-cell st-delta">
                {varianceMode === "mom" ? deltaMoM(values) : deltaAvg(values)}
              </span>
            )}
          </>
        )}
      </>
    );
  };

  const analysisRows = (keys: string[]) =>
    (analysis?.blocks || [])
      .filter((b: any) => keys.includes(b.key))
      .flatMap((b: any) => b.rows);
  const analysisKeys: string[] = analysis?.keys || [];
  const monthName = (key?: string) =>
    key ? new Date(`${key}T00:00:00`).toLocaleDateString("en-US", { month: "long" }) : "";
  const latestMonth = monthName(analysisKeys[analysisKeys.length - 1]);
  const priorMonth = monthName(analysisKeys[analysisKeys.length - 2]);

  const optionsDrawer = optionsOpen && (
    <aside className="st-options-drawer" aria-label="Statement options">
      <div className="st-options-head">
        <b>Options</b>
        <button type="button" className="st-options-x" aria-label="Close options" onClick={() => setOptionsOpen(false)}>
          <X size={18} strokeWidth={1.8} />
        </button>
      </div>
      <div className="st-options-body">
        <div className="st-options-group">
          <span className="st-options-label">Number Format</span>
          <div className="st-seg">
            <button
              type="button"
              className={numberFormat === "rounded" ? "active" : ""}
              onClick={() => setNumberFormat("rounded")}
            >
              Rounded
            </button>
            <button
              type="button"
              className={numberFormat === "decimal" ? "active" : ""}
              onClick={() => setNumberFormat("decimal")}
            >
              Decimal
            </button>
          </div>
        </div>
        <label className="st-options-check">
          <KiraCheckbox
            checked={showTrendline}
            aria-label="Show trendline"
            onChange={(checked) => setShowTrendline(checked)}
          />
          <span>Show trendline</span>
        </label>
        <label className="st-options-check">
          <KiraCheckbox
            checked={showCodes}
            aria-label="Show account numbers"
            onChange={(checked) => setShowCodes(checked)}
          />
          <span>Show account numbers</span>
        </label>
        {(tab === "pnl" || tab === "balance-sheet") && (
          <div className="st-options-group">
            <span className="st-options-label">Accounting basis</span>
            <div className="st-seg" role="group" aria-label="Accounting basis">
              {(["accrual", "cash"] as const).map((b) => (
                <button
                  type="button"
                  key={b}
                  className={basis === b ? "active" : ""}
                  onClick={() => setBasis(b)}
                >
                  {b === "accrual" ? "Accrual" : "Cash"}
                </button>
              ))}
            </div>
          </div>
        )}
        {(tab === "pnl" || tab === "balance-sheet" || tab === "cash-flow") && (
          <>
            <label className="st-options-check">
              <KiraCheckbox
                checked={showTotal}
                aria-label="Show total"
                onChange={(checked) => setShowTotal(checked)}
              />
              <span>Show total</span>
            </label>
            {(tab === "pnl" || tab === "balance-sheet") && (
              <label className="st-options-check">
                <KiraCheckbox
                  checked={showPctOfBase}
                  aria-label={tab === "pnl" ? "Show % of income" : "Show % of total"}
                  onChange={(checked) => setShowPctOfBase(checked)}
                />
                <span>{tab === "pnl" ? "Show % of income" : "Show % of total"}</span>
              </label>
            )}
            <div className="st-drill st-options-group">
              <label>
                <span className="st-options-label">Variance</span>
                <select
                  aria-label="Variance comparison"
                  value={varianceMode}
                  onChange={(e) => setVarianceMode(e.target.value as "avg" | "mom" | "none")}
                >
                  <option value="avg">Monthly Average (Δ Avg %)</option>
                  <option value="mom">Month over Month (MoM %)</option>
                  <option value="none">None</option>
                </select>
              </label>
            </div>
          </>
        )}
        {tab === "pnl" && (
          <div className="st-drill st-options-group">
            <label>
              <span className="st-options-label">Drill down by</span>
              <select
                value={drillBy}
                onChange={(e) => {
                  setDrillBy(e.target.value as "" | "department" | "location");
                  setDrillIds([]);
                }}
              >
                <option value="">Month</option>
                <option value="department" disabled={!departments.length}>
                  Department
                </option>
                <option value="location" disabled={!locations.length}>
                  Location
                </option>
              </select>
            </label>
            {drilling && (
              <>
                <div className="st-drill-picks" role="group" aria-label={drillBy === "department" ? "Departments" : "Locations"}>
                  <span>Show</span>
                  {drillRows.map((d) => (
                    <label key={d.id} className="st-chip">
                      <KiraCheckbox
                        checked={drillIds.includes(d.id)}
                        aria-label={d.name}
                        onChange={() => setDrillIds((ids) => (ids.includes(d.id) ? ids.filter((x) => x !== d.id) : [...ids, d.id]))}
                      />
                      {d.name}
                    </label>
                  ))}
                  <small>{drillIds.length ? "" : `Showing every ${drillBy === "department" ? "department" : "location"}.`}</small>
                </div>
                <label className={`st-options-check ${drillIds.length ? "" : "is-disabled"}`}>
                  <KiraCheckbox
                    checked={hideOther && drillIds.length > 0}
                    disabled={!drillIds.length}
                    aria-label={`Hide Other ${drillBy === "department" ? "Departments" : "Locations"}`}
                    onChange={(checked) => setHideOther(checked)}
                  />
                  <span>Hide Other {drillBy === "department" ? "Departments" : "Locations"}</span>
                </label>
                <label className="st-options-check">
                  <KiraCheckbox
                    checked={hideUnassigned}
                    aria-label={`Hide Unassigned ${drillBy === "department" ? "Departments" : "Locations"}`}
                    onChange={(checked) => setHideUnassigned(checked)}
                  />
                  <span>Hide Unassigned {drillBy === "department" ? "Departments" : "Locations"}</span>
                </label>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <div className="st-page">
      {initialMode === "budgets" && (
        <div className="kd-card mb-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#eaedf2]">
            <div>
              <div className="kd-title text-base">Budgets</div>
              <div className="kd-sub">Compare actual performance against operating plan targets</div>
            </div>
            <div className="flex items-center gap-2">
              <div className="st-seg">
                <button
                  type="button"
                  className={budgetSubTab === "bva" ? "active" : ""}
                  onClick={() => setBudgetSubTab("bva")}
                >
                  Budget vs. Actuals
                </button>
                <button
                  type="button"
                  className={budgetSubTab === "budget" ? "active" : ""}
                  onClick={() => setBudgetSubTab("budget")}
                >
                  Budget
                </button>
              </div>
              {budgets.length > 0 && (
                <select
                  value={activeBudgetId}
                  onChange={(e) => setActiveBudgetId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#223358] bg-white"
                >
                  {budgets.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.fiscalYear})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => setNewBudgetOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-[#223358] text-white text-xs font-extrabold hover:bg-[#32497f]"
              >
                + New Budget
              </button>
            </div>
          </div>

          {newBudgetOpen && (
            <form onSubmit={handleCreateBudget} className="my-4 p-4 rounded-xl bg-[#f5f6f9] border border-[#eaedf2] flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#7080a5] mb-1">Budget Name</label>
                <input
                  type="text"
                  value={newBudgetName}
                  onChange={(e) => setNewBudgetName(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#223358] bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#7080a5] mb-1">Fiscal Year</label>
                <input
                  type="number"
                  value={newBudgetYear}
                  onChange={(e) => setNewBudgetYear(Number(e.target.value))}
                  className="w-24 px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#223358] bg-white"
                />
              </div>
              <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-[#223358] text-white text-xs font-extrabold">
                Save Budget
              </button>
              <button
                type="button"
                onClick={() => setNewBudgetOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#7080a5]"
              >
                Cancel
              </button>
            </form>
          )}

          {(() => {
            const activeBudget = budgets.find((b) => b.id === activeBudgetId) || budgets[0];
            const lines = activeBudget?.lines || [];
            if (!lines.length) {
              return <div className="kd-empty py-6">No budget lines configured yet.</div>;
            }
            return (
              <div className="overflow-x-auto mt-3">
                <table className="st-aging">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Type</th>
                      <th className="num">Actual ({periodText})</th>
                      <th className="num">Budget ({periodText})</th>
                      {budgetSubTab === "bva" ? (
                        <>
                          <th className="num">Variance (RM)</th>
                          <th className="num">Variance (%)</th>
                        </>
                      ) : (
                        <th className="num">Annual Plan</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line: any, idx: number) => {
                      const actual = Number(line.actualAmount || 0);
                      const budget = Number(line.budgetAmount || 0);
                      const variance = actual - budget;
                      const pctLabel = budget ? formatDeltaPct((variance / Math.abs(budget)) * 100) : "0%";
                      return (
                        <tr key={idx}>
                          <td className="strong">{line.categoryName}</td>
                          <td className="capitalize text-[#7080a5]">{line.categoryType}</td>
                          <td className="num font-mono">{fmtWhole(actual)}</td>
                          <td className="num font-mono">{fmtWhole(budget)}</td>
                          {budgetSubTab === "bva" ? (
                            <>
                              <td className={`num font-mono strong ${variance > 0 && line.categoryType === "expense" ? "text-[#e5484d]" : "text-[#00a69c]"}`}>
                                {variance >= 0 ? "+" : ""}
                                {fmtWhole(variance)}
                              </td>
                              <td className="num font-mono">
                                {pctLabel}
                              </td>
                            </>
                          ) : (
                            <td className="num font-mono strong">{fmtWhole(budget * 12)}</td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {initialMode === "custom" && (
        <div className="kd-card mb-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="kd-title text-base">Custom Report Builder</div>
              <div className="kd-sub">Slice statements by Department, Location, and custom period columns</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={tab}
                onChange={(e) => setTab(e.target.value as StatementType)}
                className="px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#223358] bg-white"
              >
                <option value="pnl">Profit &amp; Loss</option>
                <option value="balance-sheet">Balance Sheet</option>
                <option value="cash-flow">Cash Flow</option>
              </select>
              <select
                value={drillBy}
                onChange={(e) => {
                  setDrillBy(e.target.value as "" | "department" | "location");
                  setDrillIds([]);
                }}
                aria-label="Departments breakdown"
                className="px-3 py-1.5 rounded-lg border border-[#c1c8d9] text-xs font-bold text-[#223358] bg-white"
              >
                <option value="">Columns: By Month</option>
                <option value="department">Columns: By Department</option>
                <option value="location">Columns: By Location</option>
              </select>
              {departments.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {departments.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setDrillBy("department");
                        setDrillIds((ids) => (ids.includes(d.id) ? ids.filter((x) => x !== d.id) : [...ids, d.id]));
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                        drillBy === "department" && drillIds.includes(d.id)
                          ? "bg-[#223358] text-white border-[#223358]"
                          : "bg-[#f5f6f9] text-[#32497f] border-[#c1c8d9]"
                      }`}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "pnl" &&
        (() => {
          const visibleInsights = aiInsights.filter(
            (ins: any) => ins && String(ins.title || "").trim() && String(ins.summary || "").trim()
          );
          if (visibleInsights.length === 0) return null;
          return (
            <div className="mb-3 flex flex-wrap gap-2">
              {visibleInsights.slice(0, 2).map((ins: any, idx: number) => (
                <div
                  key={ins.id ?? idx}
                  className="flex-1 min-w-[260px] px-3.5 py-2 rounded-xl bg-[#f5f6f9] border border-[#eaedf2] text-xs text-[#32497f] flex items-center justify-between gap-2"
                >
                  <span>
                    <b className="font-extrabold text-[#223358]">{ins.title}:</b> {ins.summary}
                  </span>
                  {ins.deltaPercent !== undefined && (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#eaedf2] font-mono font-bold text-[11px] shrink-0">
                      {ins.deltaPercent >= 0 ? "+" : ""}
                      {ins.deltaPercent}%
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        })()}

      {tab === "pnl" && (
        <div className="kd-row two st-analysis-row">
          <Widget widget={card("ExpensesAnalysis")} period={activePeriod} data={dash} extra={cardExtra} size="m" subject={companyName} subtitle={periodText} />
          <Widget widget={card("RevenueAnalysis")} period={activePeriod} data={dash} extra={cardExtra} size="m" subject={companyName} subtitle={periodText} />
        </div>
      )}

      {tab === "balance-sheet" && !report && loading && (
        <div className="kd-row two" aria-busy="true">
          <div className="kd-card kw-metric size-m st-bs-card">
            <CardHead title="Assets" icon={<DSvgWallet02 size={28} />} loading subtitle={periodText} />
            <div className="kw-chart">
              <TimeseriesLineLoadingSkeleton height={186} />
            </div>
          </div>
          <div className="kd-card kw-metric size-m st-bs-card">
            <CardHead title="Liabilities" icon={<DSvgIou size={28} />} loading subtitle={periodText} />
            <div className="kw-chart">
              <TimeseriesLineLoadingSkeleton height={186} />
            </div>
          </div>
        </div>
      )}

      {tab === "balance-sheet" && report && (
        <div className="kd-row two">
          {(
            [
              ["Assets", "assets"],
              ["Liabilities", "liabilities"],
            ] as const
          ).map(([title, key]) => (
            <BalanceSheetMetricCard
              key={key}
              title={title}
              metricKey={key}
              period={period}
              fallbackSubtitle={periodText}
              keys={report.keys || chartRows.map((r: any) => r.label)}
              rawLabels={!report.keys?.length}
              chartRows={chartRows}
            />
          ))}
        </div>
      )}

      {tab === "cash-flow" && (
        <div className="st-flow-card">
          <Widget widget={card("CashSummaryChart")} period={activePeriod} data={dash} extra={cardExtra} size="l" />
        </div>
      )}

      {tab === "ar-aging" || tab === "ap-aging" ? (
        <>
          {(() => {
            const longName = tab === "ar-aging" ? "Accounts Receivable" : "Accounts Payable";
            const activeAmount = agingHovered !== null ? agingAmounts[agingHovered] : agingTotal;
            return (
              <>
                <div className="kd-card st-summary">
                  <div className="st-summary-head">
                    <div className="kd-head">
                      <div className="kd-title">{agingHovered !== null ? agingTitle(agingHovered) : `${longName} Aging Summary`}</div>
                      <div className="kd-sub">{asOfText}</div>
                    </div>
                    <div className="st-summary-total">
                      <CopyableAmount copyText={activeAmount.toFixed(2)}>{fmtCurrency(activeAmount)}</CopyableAmount>
                    </div>
                  </div>
                  <div className="st-summary-chart" style={{ height: "auto", minHeight: 200 }}>
                    {agingRows.length === 0 ? (
                      <ChartZeroState variant="aging" height={200} />
                    ) : (
                      <AgingChart amounts={agingAmounts} hovered={agingHovered} onHover={setAgingHovered} height={200} />
                    )}
                  </div>
                </div>

                <div className="st-layout">
                  <div className="kd-card st-table-card">
                    <div className="st-table-head">
                      <div className="kd-head">
                        <div className="kd-title">{longName} Aging Detail</div>
                        <div className="kd-sub">{asOfText}</div>
                      </div>
                      <StatementToolbar
                        density={density}
                        setDensity={setDensity}
                        optionsOpen={optionsOpen}
                        setOptionsOpen={setOptionsOpen}
                        onDownload={handleExportCsv}
                      />
                    </div>
                    {agingRows.length === 0 ? (
                      <ChartZeroState variant="list" height={210} />
                    ) : (
                      <table className="st-aging">
                        <thead>
                          <tr>
                            <th>{tab === "ar-aging" ? "Customer" : "Vendor"}</th>
                            <th>{tab === "ar-aging" ? "Invoice" : "Bill"}</th>
                            <th>Due Date</th>
                            <th>Aging</th>
                            <th className="num">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {agingRows.map((x) => (
                            <tr key={x.id}>
                              <td className="strong">{x.name}</td>
                              <td>{x.number}</td>
                              <td>{x.due}</td>
                              <td>{x.bucket}</td>
                              <td className="num strong">{fmtCurrency(x.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {optionsDrawer}
                </div>
              </>
            );
          })()}
        </>
      ) : (
        <div className="st-layout">
          <div className="kd-card st-table-card">
            <div className="st-table-head">
              <div className="kd-head">
                <div className="kd-title">{TITLES[tab]}</div>
                <div className="kd-sub">{statementSubtitle}</div>
              </div>
              <StatementToolbar
                months={tableOpts.breakdown ? tableOpts.count : 1}
                setMonths={tableOpts.drill_by ? undefined : (n) => setTableOpts(n === 1 ? { breakdown: false } : { breakdown: true, count: n })}
                counts={COUNT_CHOICES[interval]}
                unit={COUNT_UNIT[interval]}
                density={density}
                setDensity={setDensity}
                optionsOpen={optionsOpen}
                setOptionsOpen={setOptionsOpen}
                onDownload={handleExportCsv}
                onDownloadAs={downloadAs}
              />
            </div>

            {!table ? (
              <div className="p-4" aria-busy="true">
                <SkeletonStatementRows rows={8} />
              </div>
            ) : (
              <StatementTable
                data={table}
                density={density}
                decimal={tableOpts.number_format === "decimal"}
                trendline={tableOpts.trendline}
                showCodes
                onCell={(id, label, s0, e0) => onDrilldown(id, label, s0, e0)}
              />
            )}
          </div>
          {optionsOpen && tableKind && table && (
            <StatementOptionsPanel
              kind={tableKind}
              options={tableOpts}
              labels={table.labels}
              hasDimensions={{ department: departments.length > 0, location: locations.length > 0 }}
              basis={basis}
              onBasis={setBasis}
              onChange={setTableOpts}
              onClose={() => setOptionsOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
};