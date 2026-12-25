// Every widget the dashboard can show, as Kira offers them in its Edit page's side panel
// (Metrics, Statements, Lists, Custom, and Dimensions once there are departments or
// locations), what each one draws, and the dashboard drawn from the saved layout.
import React, { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarClock, CalendarDays, CalendarRange, ChartColumnBig, ChevronRight, CircleDollarSign, Info, ReceiptText, Settings } from "lucide-react";
import { fmtCents, fmtCurrency, fmtWhole, getKiraAvatarColor } from "../api";
import { balanceSheet, cashFlow, listTransactions, partyActivity, profitAndLoss } from "../graphql/books";
import type { DashboardLayout, LayoutRow, LayoutWidget } from "../graphql/layout";
import { dashboardAnalysis, dashboardRunway, dashboardSeries, type AnalysisHover, type DashboardAnalysis, type DashboardRunway, type SeriesPoint } from "../graphql/metrics";
import { glyphFor, groupGlyph, type GroupKey } from "../views/CategoriesView";
import { KiraChart, mixAlong, moneyFormat, STACK_COLORS, STACK_NEGATIVE_COLORS, ticks, useWidth, type Interval } from "./KiraChart";
import { AgingChart, agingTitle } from "./AgingChart";
import { ChartZeroState } from "./ChartZeroState";
import { agingAsOf, longDate } from "../views/AgingPage";
import { agingReport, type Aging } from "../graphql/metrics";
import { Period, periodLabel, periodRange } from "../routing";
import { Card, chartGradient } from "./DashboardCards";
import {
  BreakdownChartLoadingSkeleton,
  SkeletonBar,
  SkeletonDashboardGrid,
  SkeletonInsightLines,
  SkeletonListRows,
  SkeletonPill,
  SkeletonStatementRows,
  TimeseriesAreaLoadingSkeleton,
  TimeseriesBarLoadingSkeleton,
  TimeseriesLineLoadingSkeleton,
} from "./Skeleton";

export type WidgetTab = "metrics" | "statements" | "lists" | "custom" | "dimensions";
type Spec = { type: string; tab: WidgetTab; title: string };

/** Every widget, in the order the side panel lists it. */
export const WIDGETS: Spec[] = [
  { type: "CashSummaryChart", tab: "metrics", title: "Cash Flow" },
  { type: "TotalCash", tab: "metrics", title: "Total Cash" },
  { type: "RunwayChart", tab: "metrics", title: "Runway" },
  { type: "NetBurn", tab: "metrics", title: "Net Burn" },
  { type: "GrossBurn", tab: "metrics", title: "Gross Burn" },
  { type: "GrossIncome", tab: "metrics", title: "Gross Income" },
  { type: "GrossProfit", tab: "metrics", title: "Gross Profit" },
  { type: "NetIncome", tab: "metrics", title: "Net Income" },
  { type: "NetOtherIncome", tab: "metrics", title: "Net Other Income" },
  { type: "NetOperatingIncome", tab: "metrics", title: "Net Operating Income" },
  { type: "ARAging", tab: "metrics", title: "AR Aging Summary" },
  { type: "APAging", tab: "metrics", title: "AP Aging Summary" },
  { type: "ProfitAndLoss", tab: "statements", title: "Profit & Loss" },
  { type: "BalanceSheet", tab: "statements", title: "Balance Sheet" },
  { type: "CashFlowStatement", tab: "statements", title: "Cash Flow" },
  { type: "TopExpenseCategories", tab: "lists", title: "Top Expense Categories" },
  { type: "TopVendors", tab: "lists", title: "Top Vendors" },
  { type: "TopIncomeCategories", tab: "lists", title: "Top Income Categories" },
  { type: "TopCustomers", tab: "lists", title: "Top Customers" },
  { type: "ShrinkingExpenseCategories", tab: "lists", title: "Top Shrinking Expense Categories" },
  { type: "GrowingIncomeCategories", tab: "lists", title: "Top Growing Income Categories" },
  { type: "GrowingExpenseCategories", tab: "lists", title: "Top Growing Expense Categories" },
  { type: "ShrinkingIncomeCategories", tab: "lists", title: "Top Shrinking Income Categories" },
  { type: "TopExpenseTransactions", tab: "lists", title: "Top Expense Transactions" },
  { type: "TopIncomeTransactions", tab: "lists", title: "Top Income Transactions" },
  { type: "RevenueAnalysis", tab: "custom", title: "Revenue Analysis" },
  { type: "ExpensesAnalysis", tab: "custom", title: "Expenses Analysis" },
  { type: "Text", tab: "custom", title: "Text" },
  { type: "ByDepartment", tab: "dimensions", title: "Revenue & Expenses by Department" },
  { type: "ByLocation", tab: "dimensions", title: "Revenue & Expenses by Location" },
];
export const specOf = (type: string) => WIDGETS.find((w) => w.type === type);

/** A widget's size follows how many share its row, as on Kira: alone Large, two or three Medium, four Small. */
export const sizeFor = (count: number) => (count <= 1 ? "l" : count >= 4 ? "s" : "m");

const TOOLTIP_STYLE = { backgroundColor: "#fff", borderColor: "#d6dbe5", borderRadius: 8, fontSize: 12 };
const monthsIn = (p: Period) => {
  if (p.allTime) return 120;
  if (p.startDay && p.endDay) {
    const s = new Date(`${p.startDay}T00:00:00`);
    const e = new Date(`${p.endDay}T00:00:00`);
    return Math.max(1, (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth()) + 1);
  }
  const unit = p.type === "month" ? 1 : p.type === "quarter" ? 3 : 12;
  return unit * (p.count && p.count > 1 ? p.count : 1);
};
/** How many months the charts span: 12 months, 4 quarters (12m), or 6 years (72m), or explicit custom count. */
const seriesCountFor = (p: Period) => (p.allTime ? 10 : p.count && p.count > 1 ? p.count : p.type === "quarter" ? 4 : p.type === "year" ? 6 : 12);
const spanMonths = (p: Period) => {
  if (p.allTime) return 120;
  const cnt = seriesCountFor(p);
  return Math.max(12, cnt * (p.type === "month" ? 1 : p.type === "quarter" ? 3 : 12));
};
function spanStart(p: Period) {
  const end = periodRange(p).end;
  const [y, m] = end.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - spanMonths(p), 1));
  return first.toISOString().slice(0, 10);
}
const round = (v: number) => Math.round(v * 100) / 100;
const sumLast = (values: number[] | undefined, n: number) => round((values || []).slice(-n).reduce((s, v) => s + (v || 0), 0));
const sumPrior = (values: number[] | undefined, n: number) => round((values || []).slice(-2 * n, -n).reduce((s, v) => s + (v || 0), 0));

// ---------------------------------------------------------------- the data behind the widgets
const NEEDS: Record<string, string[]> = {
  series: ["CashSummaryChart", "TotalCash", "RunwayChart", "NetBurn", "GrossBurn", "GrossIncome", "GrossProfit", "NetIncome", "NetOtherIncome", "NetOperatingIncome"],
  pnl: ["ProfitAndLoss", "TopExpenseCategories", "TopIncomeCategories", "ShrinkingExpenseCategories", "GrowingIncomeCategories", "GrowingExpenseCategories", "ShrinkingIncomeCategories"],
  bs: ["BalanceSheet"],
  cf: ["CashFlowStatement"],
  vendors: ["TopVendors"],
  customers: ["TopCustomers"],
  txns: ["TopExpenseTransactions", "TopIncomeTransactions"],
};

export type WidgetData = { series?: SeriesPoint[]; pnl?: any; bs?: any; cf?: any; vendors?: any; customers?: any; txns?: any[] };

/** Fetches, for the period, only what the given widgets draw from. */
export function useWidgetData(period: Period, types: string[]): WidgetData {
  const { start, end } = periodRange(period);
  const n = monthsIn(period);
  const seriesInterval: Interval = period.allTime ? "year" : period.type;
  const seriesCount = seriesCountFor(period);
  const wanted = (key: string) => NEEDS[key].some((t) => types.includes(t));
  const flags = Object.keys(NEEDS).filter(wanted).join(",");
  const [data, setData] = useState<WidgetData>({});
  useEffect(() => {
    let live = true;
    const set = (key: keyof WidgetData) => (value: any) => live && setData((d) => ({ ...d, [key]: value }));
    const empty = { blocks: [], periods: [], rows: [] };
    setData({});
    if (flags.includes("series")) dashboardSeries(seriesInterval, end, seriesCount).then(set("series")).catch(() => set("series")([]));
    const span = spanMonths(period);
    if (flags.includes("pnl")) profitAndLoss(`months=${span}&end=${end}`).then(set("pnl")).catch(() => set("pnl")(empty));
    if (flags.includes("bs")) balanceSheet(`months=1&as_of=${end}`).then(set("bs")).catch(() => set("bs")(empty));
    if (flags.includes("cf")) cashFlow(`months=${n}&end=${end}`).then(set("cf")).catch(() => set("cf")(empty));
    if (flags.includes("vendors")) partyActivity(`kind=vendor&months=${span}&end=${end}`).then(set("vendors")).catch(() => set("vendors")(empty));
    if (flags.includes("customers")) partyActivity(`kind=customer&months=${span}&end=${end}`).then(set("customers")).catch(() => set("customers")(empty));
    if (flags.includes("txns"))
      listTransactions(`start=${spanStart(period)}&end=${end}&limit=500`)
        .then((r: any) => set("txns")(r.items || []))
        .catch(() => set("txns")([]));
    return () => {
      live = false;
    };
  }, [flags, start, end, n, seriesInterval, seriesCount]);
  return data;
}

/** The dashboard's twelve months, each with the figures the metric widgets chart. */
export function monthlySeries(data: any, period: Period) {
  const endKey = periodRange(period).end;
  return (data?.series || [])
    .map((m: any, i: number, arr: any[]) => {
      const recent = arr.slice(Math.max(0, i - 3), i);
      const avgBurn = recent.length ? recent.reduce((s: number, x: any) => s + x.burn, 0) / recent.length : 0;
      return {
        ...m,
        runway: avgBurn > 0 ? Math.round((m.cash / avgBurn) * 10) / 10 : null,
        income: round(m.revenue - (m.receivables || 0)),
        cashFlow: i > 0 ? round(m.cash - arr[i - 1].cash) : -m.burn,
      };
    })
    .filter((m: any) => m.key <= endKey);
}

// ---------------------------------------------------------------- the widgets
type Metric = { title: string; badge?: string; kind: "bar" | "line" | "stack" | "flow"; value: (p: SeriesPoint) => number | null; page?: string };
const METRICS: Record<string, Metric> = {
  TotalCash: { title: "Total Cash", kind: "stack", value: (p) => p.cash, page: "TotalCash" },
  GrossIncome: { title: "Gross Income", badge: "CASH", kind: "bar", value: (p) => p.income, page: "GrossIncome" },
  NetBurn: { title: "Net Burn", badge: "CASH", kind: "bar", value: (p) => p.burn, page: "NetBurn" },
  RunwayChart: { title: "Live Runway", kind: "line", value: (p) => p.runway, page: "RunwayChart" },
  CashSummaryChart: { title: "Cash Flow", badge: "CASH", kind: "flow", value: (p) => p.net_cash, page: "CashSummaryChart" },
  GrossBurn: { title: "Gross Burn", badge: "CASH", kind: "bar", value: (p) => p.gross_burn },
  GrossProfit: { title: "Gross Profit", kind: "bar", value: (p) => p.gross_profit },
  NetIncome: { title: "Net Income", kind: "bar", value: (p) => p.net_income },
  NetOtherIncome: { title: "Net Other Income", kind: "bar", value: (p) => p.net_other_income },
  NetOperatingIncome: { title: "Net Operating Income", kind: "bar", value: (p) => p.net_operating_income },
};

export type WidgetProps = {
  widget: LayoutWidget;
  period: Period;
  data: any;
  extra: WidgetData;
  size: "l" | "m" | "s";
  /** Opens a figure's page, for a period when one was clicked (and, for Runway, its net-burn lookback). */
  onOpenChart?: (metric: string, period?: Period, search?: string) => void;
  onNavigate?: (tab: string) => void;
  onDrilldown?: (accountId: number, label?: string) => void;
  onInspectTxn?: (id: number) => void;
  /** Saves a change to a widget's settings (Runway's lookback); only for whoever may edit the layout. */
  onWidgetChange?: (widget: LayoutWidget) => void;
  /** Opens a category's page (an account id or a group key) or a vendor's / customer's, for a period. */
  onOpenEntity?: (kind: "category" | "party", id: string, role: string, period: Period) => void;
  /** Set on the Edit page: a Text widget is written in place. */
  onTextChange?: (text: string) => void;
  /** Kira' Statements page: the analyses name the business ("Acme spent…") instead of "You spent…". */
  subject?: string;
  /** Kira' Statements page: the card's subtitle is the period's name. */
  subtitle?: string;
  /** On the Edit page the cards are shorter and name the period instead of "as of Today". */
  editing?: boolean;
  /** A card in the Edit page's side panel: the chart without its axes. */
  preview?: boolean;
};

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A period's name as Kira writes it: "November 2026", "Q3 2025", "2025". */
export function periodName(key: string, interval: Interval) {
  const [y, m] = key.split("-").map(Number);
  return interval === "year" ? String(y) : interval === "quarter" ? `Q${Math.floor((m - 1) / 3) + 1} ${y}` : `${FULL_MONTHS[m - 1]} ${y}`;
}
const isCurrent = (period: Period) => {
  const { start, end } = periodRange(period);
  const today = new Date().toISOString().slice(0, 10);
  return start <= today && today <= end;
};

/** A period as Kira' charts count it, from its first day. */
export function periodOf(key: string, interval: Interval): Period {
  const [y, m] = key.split("-").map(Number);
  return interval === "month" ? { type: "month", year: y, value: m } : interval === "quarter" ? { type: "quarter", year: y, value: Math.floor((m - 1) / 3) + 1 } : { type: "year", year: y, value: y };
}
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The period before, as Kira names it beside a change: "Oct '26", "Q3 '26", "'25". */
function previousName(key: string, interval: Interval) {
  const [y, m] = key.split("-").map(Number);
  const back = new Date(Date.UTC(y, m - 1 - (interval === "month" ? 1 : interval === "quarter" ? 3 : 12), 1));
  const yy = `'${String(back.getUTCFullYear()).slice(2)}`;
  if (interval === "year") return yy;
  if (interval === "quarter") return `Q${Math.floor(back.getUTCMonth() / 3) + 1} ${yy}`;
  return `${SHORT_MONTHS[back.getUTCMonth()]} ${yy}`;
}
const UP = "#00D3C7";
const DOWN = "#dc812d";
const NEUTRAL = "#5B6D99";

/** The change since the previous period, as Kira writes it beside the date: an arrow, "12%"
 * ("Over 1000%", "Under 1%", "Stable") and "vs Q3 '26". Nothing when the period before had nothing.
 * Spending figures are inverted: more is bad. */
export function ChangeNote({ current, previous, inverted, prevKey, interval }: { current: number | null | undefined; previous: number | null | undefined; inverted?: boolean; prevKey: string; interval: Interval }) {
  if (current === null || current === undefined || !previous) return null;
  const delta = current - previous;
  const pct = (delta / Math.abs(previous)) * 100;
  const abs = Math.abs(pct);
  const text = abs > 1000 ? "Over 1000%" : abs > 0 && abs < 1 ? "Under 1%" : abs === 0 ? "Stable" : new Intl.NumberFormat("en-MY", { style: "percent", maximumFractionDigits: 0 }).format(abs / 100);
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "none";
  const color = direction === "none" ? NEUTRAL : (direction === "up") !== !!inverted ? UP : DOWN;
  return (
    <span className="kw-change" style={{ color }}>
      {direction !== "none" && <span className={`kw-change-caret ${direction}`} aria-hidden="true" />}
      <b>{text}</b>
      <span className="kw-change-vs">vs {previousName(prevKey, interval)}</span>
    </span>
  );
}

/** A card's header as on Kira: the title (a link to the figure's page, with a chevron on hover)
 * and its badge on the left, the value on the right, and the period under the title, with the
 * change since the period before. */
export function CardHead({
  title,
  icon,
  badge,
  value,
  subtitle,
  onOpen,
  info,
  note,
  menu,
  loading,
}: {
  title: string;
  icon?: React.ReactNode;
  badge?: string;
  value?: React.ReactNode;
  subtitle: string;
  onOpen?: () => void;
  info?: string;
  note?: React.ReactNode;
  menu?: React.ReactNode;
  loading?: boolean;
}) {
  return (
    <div className="kw-head">
      <div className="kw-head-row">
        <span className="kw-title">
          {icon && <span className="kw-title-icon" aria-hidden="true">{icon}</span>}
          {onOpen ? (
            <button type="button" className="kw-title-link" onClick={onOpen}>
              {title}
            </button>
          ) : (
            <span className="kw-title-text">{title}</span>
          )}
          {info && (
            <span className="kw-info" tabIndex={0} aria-label={info}>
              <Info size={12} strokeWidth={1.8} />
              <span className="kw-info-tip" role="tooltip">
                {info}
              </span>
            </span>
          )}
          {badge && <span className="kd-badge">{badge}</span>}
          {onOpen && <ChevronRight className="kw-chev" size={16} strokeWidth={1.8} aria-hidden="true" />}
        </span>
        <span className="kw-value-wrap">
          {loading ? (
            <SkeletonPill width={76} height={20} color="#EAEDF2" />
          ) : (
            value !== undefined && <span className="kw-value kira-data-fade">{value}</span>
          )}
          {menu}
        </span>
      </div>
      <div className="kd-sub kw-sub-line">
        <span>{subtitle}</span>
        {note}
      </div>
    </div>
  );
}

function ChartSkeleton({ kind, height }: { kind: "bar" | "line" | "stack" | "flow"; height: number }) {
  if (kind === "line") return <TimeseriesLineLoadingSkeleton height={height} />;
  if (kind === "stack") return <TimeseriesAreaLoadingSkeleton height={height} />;
  if (kind === "flow") return <BreakdownChartLoadingSkeleton height={height} />;
  return <TimeseriesBarLoadingSkeleton height={height} />;
}

function MetricWidget({ widget, period, extra, size, onOpenChart, editing, preview }: WidgetProps) {
  const m = METRICS[widget.type];
  const interval: Interval = period.allTime ? "year" : period.type;
  const points = extra.series;
  const [hovered, setHovered] = useState<number | null>(null);
  const keys = (points || []).map((p) => p.key);
  const last = keys.length - 1;
  const values = (points || []).map(m.value);
  const empty = !!points && values.every((v) => !v);
  const at = hovered ?? last;
  const shown = points && points[at] ? m.value(points[at]) : null;
  // Kira draws a bar chart with more periods than its card can hold (over 12 on a small card, 16
  // on a medium one, 20 on a large one) as a line instead; on a small card, as a 78px line with no
  // axes or tooltip. Its dashboard charts 12 months, 10 quarters or 10 years, so this only shows on
  // longer spans.
  const asLine = m.kind === "bar" && keys.length > ({ s: 12, m: 16, l: 20 } as const)[size];
  const tile = asLine && size === "s" && !preview;
  const value =
    !points || empty
      ? undefined
      : widget.type === "RunwayChart"
      ? shown === null
        ? "Cash positive"
        : `${shown} months`
      : fmtCents(shown || 0);
  const subtitle =
    hovered !== null && hovered !== last
      ? periodName(keys[hovered], interval)
      : isCurrent(period) && !editing && !preview
      ? "as of Today"
      : keys.length
      ? periodName(keys[last], interval)
      : periodLabel(period).filter(Boolean).join(" ");
  const tooltip = (i: number) => {
    const p = points?.[i];
    if (!p) return null;
    if (widget.type === "TotalCash") {
      const pts = points || [];
      const stackDown = pts.length > 1 && (pts[0]?.cash || 0) > (pts[pts.length - 1]?.cash || 0);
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
    if (widget.type === "CashSummaryChart") {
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
                <b>{fmtCents(x.v)}</b>
                <small>{x.label}</small>
              </div>
            ))}
          <hr />
          <div>
            <b>{fmtCents(p.net_cash)}</b>
            <small>Net Cash</small>
          </div>
        </div>
      );
    }
    return null;
  };
  const chartHeight = preview ? 120 : editing ? 126 : 168;
  return (
    <div className={`kd-card kw-metric size-${size}`}>
      <CardHead
        title={preview && widget.type === "RunwayChart" ? "Runway" : m.title}
        badge={m.badge}
        value={value}
        loading={!points}
        subtitle={subtitle}
        note={
          points && !empty && at > 0 ? (
            <ChangeNote current={values[at]} previous={values[at - 1]} inverted={widget.type === "NetBurn" || widget.type === "GrossBurn"} prevKey={keys[at]} interval={interval} />
          ) : undefined
        }
        info={
          widget.type === "TotalCash" && !preview
            ? "Balances may have variations since fees, dividends, and interest are not accessible through some bank APIs."
            : undefined
        }
        onOpen={m.page && onOpenChart ? () => onOpenChart(m.page as string) : undefined}
      />
      <div className="kw-chart">
        {!points ? (
          <ChartSkeleton kind={tile || asLine ? "line" : m.kind} height={tile ? 78 : chartHeight} />
        ) : empty ? (
          <ChartZeroState variant={tile || asLine ? "line" : m.kind} height={tile ? 78 : chartHeight} />
        ) : (
          <KiraChart
            keys={keys}
            interval={interval}
            kind={tile || asLine ? "line" : m.kind}
            unit={widget.type === "RunwayChart" ? "months" : "money"}
            height={tile ? 78 : chartHeight}
            hideAxis={preview || tile}
            tooltip={tile || preview ? undefined : tooltip}
            values={m.kind === "bar" || m.kind === "line" ? values : undefined}
            stacks={m.kind === "stack" ? (points[0]?.cash_accounts || []).map((a, k) => ({ name: a.name, values: points.map((p) => p.cash_accounts[k]?.amount || 0) })) : undefined}
            flow={
              m.kind === "flow"
                ? {
                    inflow: points.map((p) => p.cash_in + Math.max(p.financing, 0) + Math.max(p.investing, 0)),
                    outflow: points.map((p) => p.gross_burn + Math.max(-p.financing, 0) + Math.max(-p.investing, 0)),
                    net: points.map((p) => p.net_cash),
                  }
                : undefined
            }
            onHover={setHovered}
            onClick={!preview && !editing && m.page && onOpenChart ? (i) => onOpenChart(m.page as string, periodOf(keys[i], interval)) : undefined}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Runway, as Kira draws it
const RUNWAY_GRADIENT = ["#ea3396", "#ff6675", "#ff9b6b", "#f8c980", "#f8c980", "#d9da7f", "#aeea94", "#72f6bc"];
const RUNWAY_WARNING = "#f8c980";
const RUNWAY_CRITICAL = "#ea3396";
const RUNWAY_PROFITABLE = "#72f6bc";
const LOOKBACKS = [
  { label: "Last Month", count: 1, Icon: CalendarClock },
  { label: "3 Month Average", count: 3, Icon: CalendarDays },
  { label: "6 Month Average", count: 6, Icon: CalendarRange },
];

const monthsDiff = (from: Date, to: Date) => {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return months;
};
const titleCase = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase());

/** How long the cash lasts, as Kira words it: "18 Months", "2.5 Years", "10+ Years", "<1 Month",
 * "Profitable!"; nothing when the cash is gone and there is no date to run out on. */
function runwayTitle(r: DashboardRunway, reference: Date) {
  const current = r.current;
  if (!current.length) return {};
  const lastCash = current[current.length - 1].cash;
  if (!r.cash_out_date) return lastCash <= 0 ? {} : { title: "Profitable!", profitable: true };
  const out = new Date(`${r.cash_out_date}T00:00:00Z`);
  let count = monthsDiff(reference, out);
  let unit: "month" | "year" = "month";
  if (count > 60) {
    count = Math.round(((out.getTime() - reference.getTime()) / (365.25 * 24 * 3600 * 1000)) * 10) / 10;
    unit = "year";
  }
  const shown = Math.max(0, count);
  let title: string;
  if (unit === "year" && count > 10) title = "10+ years";
  else if (out >= reference && count === 0) title = `<1 ${unit}`;
  else title = `${shown} ${shown === 1 ? unit : `${unit}s`}`;
  let deltaMonths: number | undefined;
  if (r.previous_cash_out_date) deltaMonths = monthsDiff(new Date(`${r.previous_cash_out_date}T00:00:00Z`), out);
  return { title: titleCase(title), count: unit === "year" ? shown * 12 : shown, deltaMonths, profitable: false };
}

/** The change in months of runway since the period before: "↗ 3 Months", "↙ 1.5 Years". */
function RunwayChange({ months }: { months?: number }) {
  if (months === undefined) return null;
  const abs = Math.abs(months);
  if (abs < 1) return null;
  const color = months >= 0 ? UP : DOWN;
  let amount: string;
  let label: string;
  if (abs > 12) {
    const years = Math.round((abs / 12) * 10) / 10;
    amount = years > 10 ? "10+" : String(years);
    label = abs === 12 ? "Year" : "Years";
  } else {
    amount = String(abs);
    label = abs === 1 ? "Month" : "Months";
  }
  return (
    <span className="kw-change" style={{ color }}>
      {months >= 0 ? <ArrowUpRight size={12} strokeWidth={2.4} /> : <ArrowDownLeft size={12} strokeWidth={2.4} />}
      <b>
        {amount} {label}
      </b>
    </span>
  );
}

/** Runway's gear: which months of net burn the projection averages. Kept with the card. */
function LookbackMenu({ widget, onChange }: { widget: LayoutWidget; onChange: (widget: LayoutWidget) => void }) {
  const [open, setOpen] = useState(false);
  const current = widget.lookback ?? 3;
  const ref = React.useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <span className="kw-menu" ref={ref}>
      <button type="button" className="kw-gear" aria-label="Runway settings" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Settings size={16} strokeWidth={1.7} />
      </button>
      {open && (
        <div className="kw-menu-list" role="menu">
          <div className="kw-menu-head">Based on net burn from…</div>
          {LOOKBACKS.map(({ label, count, Icon }) => (
            <button
              key={count}
              type="button"
              role="menuitemradio"
              aria-checked={current === count}
              className={current === count ? "on" : ""}
              onClick={() => {
                setOpen(false);
                if (count !== current) onChange({ ...widget, lookback: count });
              }}
            >
              <Icon size={16} strokeWidth={1.7} /> {label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** The small card's gauge: how much of three years (or thirty-six years) of runway is left. */
function RunwayGauge({ count, profitable, unitYears, title, outDate }: { count?: number; profitable?: boolean; unitYears: boolean; title?: string; outDate?: string | null }) {
  const id = React.useId().replace(/:/g, "");
  const top = 106 - Math.sqrt(106 ** 2 - 8281) + 18;
  const d = `M9,${top - 9}a106,106 0 0,1 182,0`;
  const max = unitYears ? 3 : 36;
  const share = profitable ? 1 : count === undefined ? 0.01 : Math.max(Math.min(count / max, 1), 0.01);
  const blank = count === undefined && profitable === undefined;
  const out = outDate ? new Date(`${outDate}T00:00:00Z`) : null;
  if (!profitable && !out) return <ChartZeroState variant="line" height={128} />;
  return (
    <div className="kw-gauge">
      <div className="kw-gauge-title">{title}</div>
      <div className="kw-gauge-dial">
        <svg viewBox={`0 0 200 ${top}`}>
          <mask id={`g${id}`}>
            <path d={d} stroke={blank ? "black" : "white"} strokeWidth={18} strokeDasharray={218} strokeDashoffset={(1 - share) * 218} fill="none" strokeLinecap="round" />
          </mask>
          <path d={d} stroke="rgba(0,0,0,0.1)" strokeWidth={18} fill="none" strokeLinecap="round" />
          <foreignObject x={0} y={0} width={200} height={200} mask={`url(#g${id})`}>
            <div className="kw-gauge-fill" style={{ background: profitable ? RUNWAY_PROFITABLE : `conic-gradient(from 270deg, ${RUNWAY_GRADIENT.join(", ")} 35%)` }} />
          </foreignObject>
        </svg>
        <div className={`kw-gauge-date ${profitable ? "big" : ""}`}>
          {profitable ? "🎉" : out ? (
            <>
              <span>{FULL_MONTHS[out.getUTCMonth()]}</span>
              <span>{out.getUTCFullYear()}</span>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RunwayWidget({ widget, period, size, editing, preview, onOpenChart, onWidgetChange }: WidgetProps) {
  const interval: Interval = period.allTime ? "year" : period.type;
  const seriesCount = seriesCountFor(period);
  const { end } = periodRange(period);
  const lookback = widget.lookback ?? 3;
  const [r, setR] = useState<DashboardRunway | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setR(null);
    dashboardRunway(interval, end, lookback, seriesCount)
      .then((x) => live && setR(x))
      .catch(() => live && setR({ current: [], future: [], cash_out_date: null, previous_cash_out_date: null, burn: 0, lookback }));
    return () => {
      live = false;
    };
  }, [interval, end, lookback, seriesCount]);
  const current = r?.current || [];
  const all = current.concat(r?.future || []);
  const keys = all.map((p) => p.key);
  const values = all.map((p) => p.cash);
  const last = current.length - 1;
  const empty = !!r && current.every((p) => !p.cash);
  const live = isCurrent(period);
  const reference = live ? new Date() : new Date(`${end}T00:00:00Z`);
  const { title, count, deltaMonths, profitable } = r ? runwayTitle(r, reference) : ({} as ReturnType<typeof runwayTitle>);
  // The line's colours: amber to pink when the cash is gone; mint when nothing is burning; else
  // each point coloured by how many months of cash it holds (pink near none, mint at two years).
  let stops: string[] | undefined;
  if (r && current.length) {
    if ((r.cash_out_date && count === 0) || (!r.cash_out_date && !profitable)) stops = [RUNWAY_WARNING, RUNWAY_CRITICAL];
    else if (!r.cash_out_date || !count) stops = [RUNWAY_PROFITABLE, RUNWAY_PROFITABLE];
    else {
      const perMonth = current[last].cash / count;
      stops = values.map((v) => mixAlong(RUNWAY_GRADIENT, Math.min(1, v / perMonth / 24)));
    }
  }
  const heading = preview ? "Runway" : live ? "Live Runway" : "Runway";
  const estimate = hovered !== null && hovered > last;
  const value =
    !r || empty ? undefined : hovered === null ? title ?? fmtCents(current[last].cash) : `${estimate ? "~" : ""}${fmtCents(values[hovered])}`;
  const at = hovered ?? last;
  const subtitle =
    hovered !== null && hovered !== last ? periodName(keys[hovered], interval) : live && !editing && !preview ? "as of Today" : keys.length ? periodName(keys[last], interval) : periodLabel(period).filter(Boolean).join(" ");
  const note =
    !r || empty || preview ? undefined : hovered === null && title !== undefined ? (
      <RunwayChange months={deltaMonths} />
    ) : at > 0 ? (
      <ChangeNote current={values[at]} previous={values[at - 1]} prevKey={keys[at]} interval={interval} />
    ) : undefined;
  const menu = !editing && !preview && !empty && r && onWidgetChange ? <LookbackMenu widget={widget} onChange={onWidgetChange} /> : undefined;
  const search = `?burnIntervalCount=${lookback}`;
  const chartHeight = preview ? 120 : editing ? 126 : 168;
  return (
    <div className={`kd-card kw-metric kw-runway size-${size}`}>
      <CardHead
        title={heading}
        value={size === "s" && !preview ? (r && !empty ? fmtCents(values[at] ?? 0) : undefined) : value}
        loading={!r}
        subtitle={subtitle}
        note={size === "s" ? undefined : note}
        menu={menu}
        onOpen={onOpenChart ? () => onOpenChart("RunwayChart", undefined, search) : undefined}
      />
      <div className="kw-chart">
        {!r ? (
          <TimeseriesLineLoadingSkeleton height={chartHeight} />
        ) : empty ? (
          <ChartZeroState variant="line" height={chartHeight} />
        ) : size === "s" && !preview ? (
          <RunwayGauge count={count} profitable={profitable} unitYears={false} title={title} outDate={r.cash_out_date} />
        ) : (
          <KiraChart
            keys={keys}
            interval={interval}
            kind="line"
            values={values}
            lineStops={stops}
            projectionAfter={last}
            height={chartHeight}
            hideAxis={preview}
            onHover={setHovered}
            onClick={!preview && !editing && onOpenChart ? (i) => i <= last && onOpenChart("RunwayChart", periodOf(keys[i], interval), search) : undefined}
          />
        )}
      </div>
    </div>
  );
}

const block = (statement: any, key: string) => (statement?.blocks || []).find((b: any) => b.key === key);
const blockValues = (b: any) => b?.totals || b?.values || [];

function StatementWidget({ widget, period, extra, size }: WidgetProps) {
  const n = monthsIn(period);
  const label = periodLabel(period).filter(Boolean).join(" ");
  let lines: [string, number][] | null = null;
  if (widget.type === "ProfitAndLoss" && extra.pnl) {
    const at = (key: string) => sumLast(blockValues(block(extra.pnl, key)), n);
    const otherIn = at("other");
    const otherNet = round(otherIn - at("other_expense"));
    const all: [string, number][] = [
      ["Total Revenue", at("revenue")],
      ["Gross Profit", at("gross_profit")],
      ["Total Operating Expenses", at("opex")],
      ["Net Operating Income", at("operating_income")],
      ["Total Other Income", otherIn],
      ["Net Other Income", otherNet],
    ];
    // As on Kira, a line that comes to nothing is left out; Net Income always shows.
    lines = [...all.filter(([, v]) => v !== 0), ["Net Income", at("net_income")]];
  } else if (widget.type === "BalanceSheet" && extra.bs) {
    const last = (key: string) => {
      const v = blockValues(block(extra.bs, key));
      return v.length ? v[v.length - 1] : 0;
    };
    lines = [
      ["Total Assets", last("assets")],
      ["Total Liabilities", last("liabilities")],
      ["Total Equity", last("equity")],
      ["Total Liabilities and Equity", last("liabilities_equity")],
    ];
  } else if (widget.type === "CashFlowStatement" && extra.cf) {
    const at = (key: string) => sumLast(blockValues(block(extra.cf, key)), n);
    lines = [
      ["Net Cash Provided by Operating Activities", at("operating")],
      ["Net Cash Provided by Investing Activities", at("investing")],
      ["Net Cash Provided by Financing Activities", at("financing")],
      ["Net Change in Cash", at("net_change")],
    ];
  }
  return (
    <div className={`kd-card kw-statement size-${size}`}>
      <CardHead title={specOf(widget.type)?.title || ""} subtitle={label} />
      {lines === null ? (
        <SkeletonStatementRows rows={4} />
      ) : (
        <dl className="kw-lines kira-data-fade">
          {lines.map(([name, v]) => (
            <div key={name} className={name.startsWith("Net Income") || name.startsWith("Total Liabilities and") || name === "Net Change in Cash" ? "total" : ""}>
              <dt>{name}</dt>
              <dd className={v < 0 ? "neg" : ""}>{fmtWhole(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

type ListRow = { key: string; name: string; sub?: string; amount: number; tag?: string; open?: () => void; color?: string; icon?: "expense" | "income" };

function clampPct(current: number, prior: number): string {
  const raw = ((current - prior) / Math.abs(prior)) * 100;
  const abs = Math.abs(raw);
  if (abs === 0) return "Stable";
  if (abs > 1000) return raw > 0 ? "Over 1000%" : "Over -1000%";
  if (abs < 1) return raw > 0 ? "Under 1%" : "Under -1%";
  const pct = Math.round(raw);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

function changeTag(current: number, prior: number) {
  if (!prior) return "New";
  return clampPct(current, prior);
}
const sumAll = (values: number[] | undefined) => round((values || []).reduce((s, v) => s + (v || 0), 0));

/** What a list shows, over the whole span of the charts (Kira' "All Time"); its tag compares
 * the chosen period with the one before it. */
function listRows(p: WidgetProps): ListRow[] | null {
  const { widget, period, extra, onDrilldown, onInspectTxn } = p;
  const n = monthsIn(period);
  const t = widget.type;
  if (t.endsWith("Categories")) {
    if (!extra.pnl) return null;
    const income = t.includes("Income");
    const keys = income ? ["revenue", "other"] : ["cogs", "opex", "other_expense"];
    const rows = (extra.pnl.blocks || []).filter((b: any) => keys.includes(b.key)).flatMap((b: any) => b.rows || []);
    const seen = rows.map((r: any) => ({ r, all: sumAll(r.values), now: sumLast(r.values, n), before: sumPrior(r.values, n) }));
    let picked = seen.filter((x: any) => x.all !== 0).sort((a: any, b: any) => b.all - a.all);
    if (t.startsWith("Growing")) picked = seen.filter((x: any) => x.now - x.before > 0).sort((a: any, b: any) => b.now - b.before - (a.now - a.before));
    if (t.startsWith("Shrinking")) picked = seen.filter((x: any) => x.now - x.before < 0).sort((a: any, b: any) => a.now - a.before - (b.now - b.before));
    return picked.slice(0, 5).map((x: any) => ({
      key: String(x.r.account_id),
      name: x.r.name,
      amount: x.all,
      tag: changeTag(x.now, x.before),
      icon: income ? "income" : "expense",
      open: onDrilldown ? () => onDrilldown(x.r.account_id, x.r.name) : undefined,
    }));
  }
  if (t === "TopVendors" || t === "TopCustomers") {
    const source = t === "TopVendors" ? extra.vendors : extra.customers;
    if (!source) return null;
    return (source.rows || [])
      .filter((r: any) => r.party_id && r.total !== 0)
      .slice(0, 5)
      .map((r: any) => ({ key: String(r.party_id), name: r.name, amount: r.total, color: r.color || undefined, tag: changeTag(sumLast(r.values, n), sumPrior(r.values, n)) }));
  }
  if (t === "TopExpenseTransactions" || t === "TopIncomeTransactions") {
    if (!extra.txns) return null;
    const out = t === "TopExpenseTransactions";
    return extra.txns
      .filter((x: any) => (out ? x.amount < 0 : x.amount > 0))
      .sort((a: any, b: any) => Math.abs(b.amount) - Math.abs(a.amount))
      .slice(0, 5)
      .map((x: any) => ({
        key: String(x.id),
        name: x.party?.name || x.description || x.raw_description,
        sub: x.category?.name || "Uncategorized",
        amount: Math.abs(x.amount),
        color: x.party?.color || undefined,
        open: onInspectTxn ? () => onInspectTxn(x.id) : undefined,
      }));
  }
  return [];
}

/** "All Time" on the dashboard; the span itself ("Q3 2024 - Q4 2026") in the side panel. */
function spanLabel(p: WidgetProps) {
  if (!p.preview) {
    return p.period.allTime || (p.period.count && p.period.count > 1) || p.period.startDay
      ? periodLabel(p.period).filter(Boolean).join(" ")
      : "All Time";
  }
  const interval: Interval = p.period.allTime ? "year" : p.period.type;
  const keys = (p.extra.series || []).map((x) => x.key);
  if (!keys.length) return periodLabel(p.period).filter(Boolean).join(" ") || "All Time";
  return `${periodName(keys[0], interval)} - ${periodName(keys[keys.length - 1], interval)}`;
}

function ListWidget(p: WidgetProps) {
  const rows = listRows(p);
  const label = spanLabel(p);
  return (
    <div className={`kd-card kw-listcard size-${p.size}`}>
      <CardHead title={specOf(p.widget.type)?.title || ""} subtitle={label} />
      <div className="kd-body">
        {rows === null ? (
          <SkeletonListRows rows={5} />
        ) : rows.length === 0 ? (
          <ChartZeroState variant="list" height={180} />
        ) : (
          <div className="kw-list kira-data-fade">
            {rows.map((row) => {
              const inner = (
                <>
                  {row.icon ? (
                    <span className="kw-list-glyph">{row.icon === "income" ? <CircleDollarSign size={20} strokeWidth={1.4} /> : <ReceiptText size={20} strokeWidth={1.4} />}</span>
                  ) : (
                    <span className="kw-list-icon" style={row.color ? { background: row.color } : undefined}>
                      {row.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="kw-list-name">
                    {row.name}
                    {row.sub && <small>{row.sub}</small>}
                  </span>
                  <span className="kw-list-amount">
                    {fmtWhole(row.amount)}
                    {row.tag && <small>{row.tag}</small>}
                  </span>
                </>
              );
              return row.open ? (
                <button type="button" key={row.key} className="kw-list-row" onClick={row.open}>
                  {inner}
                </button>
              ) : (
                <div key={row.key} className="kw-list-row">
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Expenses / Revenue Analysis, as Kira shows them
// Kira' server writes the sentence from a fixed template and marks its amounts and names; the
// page turns the marks into coloured figures and links, and lists "Notable changes" under it.
const MARK = /<span class="(dollar-value|percentage) (outbound|inbound)"([^>]*)>([^<]*)<\/span>|<(Category|Vendor|Customer)\|([^|>]+)\|([^>]+)>/g;
const FLOW_COLOR = { outbound: "#fb902f", inbound: "#00a69c" };
const HOVER_OPEN_MS = 700;
const HOVER_CLOSE_MS = 300;

type Piece = string | { flow: "outbound" | "inbound"; text: string; amount?: number; percent?: number } | { kind: string; id: string; name: string };

const myr = (digits: number) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: digits, maximumFractionDigits: digits });

/** An amount in a sentence: whole dollars (cut, not rounded) under
 * $10,000; above, standard full-height capital K, M, B or T ("$242K", "$2.05M"). */
export function summaryMoney(value: number) {
  const l = Math.abs(value);
  const whole = l === 0 || (l >= 1 && l < 1e6) || (l >= 1e8 && l <= 1e9);
  let u = whole ? Math.trunc(value) : value;
  if (u === 0) u = value;
  if (l < 1e4) return myr(whole ? 0 : 2).format(u);
  const [scale, suffix] = l >= 1e12 ? [1e12, "T"] : l >= 1e9 ? [1e9, "B"] : l >= 1e6 ? [1e6, "M"] : [1e3, "K"];
  const mantissa = Math.round((u / scale) * 1000) / 1000;
  const k = whole ? Math.trunc(mantissa) : mantissa;
  let f = myr(whole ? 0 : 2).format(k);
  if (!whole) f = f.replace(/\.?0+$/, "");
  return `${f}${suffix}`;
}
/** A percentage as Kira shows one: to two places up to 10%, whole above; from 400% as "13.4x". */
export function summaryPercent(value: number) {
  const e = Number(new Intl.NumberFormat("en-MY", { maximumFractionDigits: Math.abs(value) <= 10 ? 2 : 0, minimumFractionDigits: 0, useGrouping: false }).format(Object.is(value, -0) ? 0 : value));
  if (e >= 400) {
    const t = e / 100 + 1;
    return e % 100 === 0 ? `${Math.trunc(t)}x` : `${t.toFixed(1)}x`;
  }
  return `${e}%`;
}

function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  MARK.lastIndex = 0;
  for (let m = MARK.exec(text); m; m = MARK.exec(text)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1]) {
      const amount = /data-amount="(\d+)"/.exec(m[3]);
      const percent = /data-value="([\d.]+)"/.exec(m[3]);
      out.push({
        flow: m[2] as "outbound" | "inbound",
        text: m[4],
        amount: amount ? Number(amount[1]) / 1e6 : undefined,
        percent: m[1] === "percentage" && percent ? Number(percent[1]) : undefined,
      });
    }
    else out.push({ kind: m[5], id: m[6], name: m[7] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const avatarLetter = (name: string) => (name.trim().charAt(0) || "?").toUpperCase();

function EntityGlyph({ hover, size }: { hover?: AnalysisHover; size: "inline" | "card" }) {
  if (!hover) return null;
  if (hover.kind === "party") {
    const bg = getKiraAvatarColor(hover.name || hover.color);
    return (
      <div className={`kw-avatar is-${size}`} style={{ background: bg }}>
        {avatarLetter(hover.name)}
      </div>
    );
  }
  const Glyph = /^\d+$/.test(hover.id)
    ? glyphFor({ icon: hover.icon, type: hover.account_type, subtype: hover.account_subtype } as any)
    : groupGlyph(hover.id as GroupKey, hover.icon ? ({ icon: hover.icon } as any) : undefined);
  return <Glyph className={`kw-entity-glyph is-${size}`} width={15} height={15} />;
}

const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortPeriod = (key: string, interval: Interval) => {
  const [y, m] = key.split("-").map(Number);
  return interval === "year" ? String(y) : interval === "quarter" ? `Q${Math.floor((m - 1) / 3) + 1}` : SHORT_MONTH[m - 1];
};

/** The card that opens over a name: its total period by period, its top vendors and transactions. */
function EntityCard({
  hover,
  interval,
  anchor,
  onEnter,
  onLeave,
  onOpen,
  onInspectTxn,
}: {
  hover: AnalysisHover;
  interval: Interval;
  anchor: DOMRect;
  onEnter: () => void;
  onLeave: () => void;
  onOpen: () => void;
  onInspectTxn?: (id: number) => void;
}) {
  const tabs = ["Overview", ...(hover.parties.length ? [hover.role === "Customer" || hover.account_type === "revenue" ? "Top Customers" : "Top Vendors"] : []), ...(hover.transactions.length ? ["Top Transactions"] : [])];
  const [tab, setTab] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  // Placed once as it opens: above the name, its foot just over the name's top (kept on screen).
  // Switching tabs keeps its top where it is, as Kira does.
  React.useLayoutEffect(() => {
    const h = ref.current?.offsetHeight || 0;
    setTop(Math.max(8, anchor.top + 8 - h));
  }, [anchor]);
  const history = hover.history;
  const last = history.length - 1;
  const i = at ?? last;
  const point = history[i];
  const before = i > 0 ? history[i - 1] : undefined;
  const delta = point && before ? point.amount - before.amount : 0;
  const expenseLike = hover.account_type !== "revenue" && hover.role !== "Customer";
  const flow = (delta > 0) === expenseLike ? "outbound" : "inbound";
  const name = tabs[tab];
  return (
    <div
      ref={ref}
      className="kw-hovercard"
      style={{ left: Math.min(anchor.left + 10, window.innerWidth - 430), top: top ?? -9999 }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      role="dialog"
      aria-label={hover.name}
    >
      <div className="kw-hc-head">
        <button type="button" className="kw-hc-name" onClick={onOpen}>
          {hover.kind === "party" ? (
            <div className="kw-avatar is-card" style={{ background: getKiraAvatarColor(hover.name || hover.color) }}>
              {avatarLetter(hover.name)}
            </div>
          ) : (
            <EntityGlyph hover={hover} size="card" />
          )}
          <span>{hover.name}</span>
        </button>
        <div className="kw-hc-actions">
          <button type="button" className="kw-hc-details" onClick={onOpen}>
            View Details
          </button>
        </div>
      </div>
      {tabs.length > 1 && (
        <div className="kw-hc-tabs" role="tablist">
          {tabs.map((t, k) => (
            <div key={t} role="tab" aria-selected={k === tab} className={`kw-hc-tab ${k === tab ? "active" : ""}`} onClick={() => setTab(k)}>
              {t}
            </div>
          ))}
        </div>
      )}
      {name === "Overview" && (
        <div className="kw-hc-overview">
          <div className="kw-hc-summary">
            <span className="kw-hc-period">{point ? periodName(point.key, interval) : ""}</span>
            <div className="kw-hc-figure">
              <div className="kw-hc-value">{fmtCents(point?.amount ?? 0)}</div>
              {before && before.amount !== 0 && delta !== 0 && (
                <div className="kw-hc-change">
                  <span style={{ color: FLOW_COLOR[flow] }}>
                    {fmtCents(delta)} (
                    {(() => {
                      const abs = Math.abs((delta / before.amount) * 100);
                      if (abs > 1000) return "Over 1000%";
                      if (abs > 0 && abs < 1) return "Under 1%";
                      return `${delta < 0 ? "-" : ""}${Math.round(abs)}%`;
                    })()}
                    )
                  </span>{" "}
                  vs {shortPeriod(before.key, interval)}
                </div>
              )}
            </div>
          </div>
          <KiraChart keys={history.map((h) => h.key)} interval={interval} kind="bar" values={history.map((h) => h.amount)} selected={last} height={155} onHover={setAt} />
        </div>
      )}
      {(name === "Top Vendors" || name === "Top Customers") && (
        <div className="kw-hc-parties">
          {hover.parties.map((x) => (
            <div key={x.id} className="kw-hc-party">
              <div className="kw-avatar is-card" style={{ background: getKiraAvatarColor(x.name || x.color) }}>
                {avatarLetter(x.name)}
              </div>
              <div className="kw-hc-text">
                <div className="kw-hc-title black">{x.name}</div>
                <div className="kw-hc-sub">{hover.name}</div>
              </div>
              <div className="kw-hc-right">
                <div className="kw-hc-amount">{fmtCents(x.amount)}</div>
                <div className="kw-hc-sub">
                  {x.count} {x.count === 1 ? "Transaction" : "Transactions"}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {name === "Top Transactions" && (
        <div className="kw-hc-txns">
          {hover.transactions.map((t) => {
            const [, m, d] = t.date.split("-").map(Number);
            return (
              <div
                key={t.line_id}
                className={`kw-hc-txn ${t.transaction_id ? "link" : ""}`}
                onClick={() => t.transaction_id && onInspectTxn?.(t.transaction_id)}
              >
                <div className="kw-hc-date">
                  {SHORT_MONTH[m - 1]} {String(d).padStart(2, "0")}
                </div>
                <div className="kw-hc-who">
                  {t.party && (
                    <div className="kw-avatar is-card" style={{ background: getKiraAvatarColor(t.title || t.party_color) }}>
                      {avatarLetter(t.title)}
                    </div>
                  )}
                  <div className="kw-hc-text">
                    {t.title && <div className="kw-hc-title">{t.title}</div>}
                    <div className="kw-hc-sub">{t.category}</div>
                  </div>
                </div>
                <div className="kw-hc-amount right">{fmtCents(t.amount)}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A name in the sentence: its icon and name in bold, a link; hovering it opens its card. */
function EntityLink({
  piece,
  hover,
  interval,
  onOpen,
  onInspectTxn,
}: {
  piece: { kind: string; id: string; name: string };
  hover?: AnalysisHover;
  interval: Interval;
  onOpen: () => void;
  onInspectTxn?: (id: number) => void;
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const ref = React.useRef<HTMLAnchorElement>(null);
  const timer = React.useRef<number>();
  const open = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => ref.current && setAnchor(ref.current.getBoundingClientRect()), HOVER_OPEN_MS);
  };
  const stay = () => window.clearTimeout(timer.current);
  const close = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(null), HOVER_CLOSE_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!anchor) return;
    // The page scrolling moves the name away; scrolling inside the card (its tabs) doesn't.
    const hide = (e: Event) => !(e.target instanceof Element && e.target.closest(".kw-hovercard")) && setAnchor(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [anchor]);
  return (
    <>
      <a
        ref={ref}
        href="#"
        className="kw-entity"
        onMouseEnter={open}
        onMouseLeave={close}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpen();
        }}
      >
        <span className="kw-entity-inner">
          <div className="kw-avatar-container">
            <EntityGlyph hover={hover || ({ kind: piece.kind === "Category" ? "category" : "party", id: piece.id, name: piece.name, icon: "", color: "" } as AnalysisHover)} size="inline" />
          </div>
          <span className="kw-entity-name">{piece.name}</span>
        </span>
      </a>
      {anchor &&
        hover &&
        ReactDOM.createPortal(
          <EntityCard hover={hover} interval={interval} anchor={anchor} onEnter={stay} onLeave={close} onOpen={onOpen} onInspectTxn={onInspectTxn} />,
          document.body
        )}
    </>
  );
}

function AnalysisWidget({ widget, period, size, editing, preview, onOpenEntity, onInspectTxn, subject, subtitle: subtitleOverride }: WidgetProps) {
  const revenue = widget.type === "RevenueAnalysis";
  const interval = period.type as Interval;
  const { start, end } = periodRange(period);
  const [a, setA] = useState<DashboardAnalysis | null>(null);
  useEffect(() => {
    let live = true;
    setA(null);
    dashboardAnalysis(revenue ? "revenue" : "expenses", interval, end)
      .then((x) => live && setA(x))
      .catch(() => live && setA({ sentence: "", in_flight: false, hovers: [] }));
    return () => {
      live = false;
    };
  }, [revenue, interval, end]);
  // "All Time" while the period is still going on, its name once it has ended (or not begun).
  const subtitle = subtitleOverride || (isCurrent(period) ? "All Time" : periodName(start, interval));
  const sentence = subject ? (a?.sentence || "").replace(/^You /, `${subject} `) : a?.sentence || "";
  const [head, tail] = sentence.split(" Notable changes include ");
  // As Kira splits them: each item runs up to and including its name's tag ("a $X increase in
  // <Category|…>"), so a comma or "and" inside a name never splits it.
  const items = tail ? (tail.match(/(.+?[^<]+?<[^|>]+\|[^>]+>)/g) || []).map((x) => x.replace(/^, /, "").replace(/^ and /, " ").trim()) : [];
  const hoverFor = (id: string) => a?.hovers.find((h) => h.id === id);
  const render = (text: string, inList: boolean) =>
    pieces(text).map((x, k) => {
      if (typeof x === "string") return <React.Fragment key={k}>{x}</React.Fragment>;
      if ("flow" in x)
        return (
          <span key={k} className={`kw-amount ${x.flow} dollar-value`}>
            {/* Kira formats the sentence's own figures; those inside the list keep the server's text. */}
            {inList ? x.text : x.percent !== undefined ? summaryPercent(x.percent) : x.amount !== undefined ? summaryMoney(x.amount) : x.text}
          </span>
        );
      return (
        <EntityLink
          key={k}
          piece={x}
          hover={hoverFor(x.id)}
          interval={interval}
          onInspectTxn={onInspectTxn}
          onOpen={() => onOpenEntity?.(x.kind === "Category" ? "category" : "party", x.id, x.kind, period)}
        />
      );
    });
  return (
    <div className={`kd-card st-analysis size-${size}`}>
      <CardHead title={revenue ? "Revenue Analysis" : "Expenses Analysis"} subtitle={subtitle} />
      <div className={`kw-analysis ${editing || preview ? "static" : ""}`}>
        {!a ? (
          <SkeletonInsightLines />
        ) : (
          <>
            {a.in_flight && (
              <p className="kw-inflight">
                <AlertTriangle size={14} strokeWidth={1.6} /> This month is in-flight so insights may change
              </p>
            )}
            {head && (
              <div className="kw-sentence">
                {subject && head.startsWith(`${subject} `) ? (
                  <>
                    <b className="kw-subject">{subject}</b>
                    {render(head.slice(subject.length), false)}
                  </>
                ) : (
                  render(head, false)
                )}
                {tail && (
                  <>
                    <br />
                    Notable changes include:
                    <ol>
                      {items.map((item, k) => (
                        <li key={k}>{render(item, true)}</li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function TextWidget({ widget, size, onTextChange }: WidgetProps) {
  return (
    <div className={`kd-card kw-text size-${size}`}>
      {onTextChange ? (
        <textarea
          aria-label="Text"
          value={widget.text}
          maxLength={4000}
          placeholder="Write something…"
          onChange={(e) => onTextChange(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          draggable={false}
          onDragStart={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      ) : widget.text ? (
        <p>{widget.text}</p>
      ) : (
        <p className="kw-muted">Empty text</p>
      )}
    </div>
  );
}

function DimensionSvgChart({ rows, height = 224, onOpen }: { rows: { name: string; revenue: number; expenses: number }[]; height?: number; onOpen: () => void }) {
  const [ref, width] = useWidth();
  const id = useMemo(() => `dim${Math.random().toString(36).slice(2, 7)}`, []);
  const [hovered, setHovered] = useState<number | null>(null);
  const [mouse, setMouse] = useState<{ cx: number; cy: number; relX: number } | null>(null);
  useEffect(() => {
    if (hovered === null) return;
    const dismiss = () => {
      setHovered(null);
      setMouse(null);
    };
    window.addEventListener("wheel", dismiss, { passive: true });
    window.addEventListener("scroll", dismiss, { passive: true, capture: true });
    return () => {
      window.removeEventListener("wheel", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [hovered !== null]);

  const max = Math.max(0, ...rows.flatMap((r) => [Math.max(0, r.revenue), Math.max(0, r.expenses)]));
  const yTicks = max > 0 ? ticks(0, max, 4) : [0];
  const step = yTicks.length > 1 ? yTicks[1] - yTicks[0] : max || 1;
  while (yTicks[yTicks.length - 1] < max) yTicks.push(Math.round((yTicks[yTicks.length - 1] + step) * 1e6) / 1e6);
  const top = yTicks[yTicks.length - 1] || 1;
  const fmt = moneyFormat(top, "money");
  const axisW = 36;
  const bottom = 26;
  const plotH = Math.max(10, height - bottom);
  const y = (v: number) => 6 + plotH - (Math.max(0, v) / top) * (plotH - 6);
  const slot = width > axisW ? (width - axisW) / Math.max(1, rows.length) : 0;
  const pairGap = Math.max(2, Math.min(6, slot * 0.08));
  const barW = Math.max(3, Math.min(22, (slot * 0.62 - pairGap) / 2));
  const groupW = barW * 2 + pairGap;
  const maxChars = Math.max(4, Math.floor((slot - 6) / 6));
  const trim = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);

  const row = hovered !== null ? rows[hovered] : null;
  const net = row ? row.revenue - row.expenses : 0;

  return (
    <div ref={ref} className="dch" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Revenue and Expenses breakdown"
          style={{ fontFamily: "'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif" }}
          onMouseLeave={() => {
            setHovered(null);
            setMouse(null);
          }}
        >
          <defs>
            <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={2.5} result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id={`${id}-rev`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#AEF2D6" />
              <stop offset="100%" stopColor="#89E3E9" />
            </linearGradient>
            <linearGradient id={`${id}-rev-sel`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#71F5BB" />
              <stop offset="100%" stopColor="#33E4C5" />
            </linearGradient>
            <linearGradient id={`${id}-exp`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#FDB9AB" />
              <stop offset="100%" stopColor="#F6DFAC" />
            </linearGradient>
            <linearGradient id={`${id}-exp-sel`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#FF997A" />
              <stop offset="100%" stopColor="#FCE6B6" />
            </linearGradient>
          </defs>
          {yTicks.map((t) => (
            <g key={`g${t}`}>
              <line x1={axisW} x2={width} y1={y(t)} y2={y(t)} stroke="#D6DBE5" strokeWidth={1} />
              <text x={axisW - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fontWeight={500} fill="#32497f">
                {fmt(t)}
              </text>
            </g>
          ))}
          {hovered !== null && (
            <line
              x1={axisW + hovered * slot + slot / 2}
              x2={axisW + hovered * slot + slot / 2}
              y1={6}
              y2={plotH}
              stroke="#98A4BF"
              strokeWidth={1}
              strokeDasharray="2,2"
              pointerEvents="none"
            />
          )}
          {rows.map((r, i) => {
            const cx = axisW + i * slot + slot / 2;
            const x1 = cx - groupW / 2;
            const x2 = x1 + barW + pairGap;
            const zero = y(0);
            const h1 = Math.max(r.revenue > 0 ? 1 : 0, zero - y(r.revenue));
            const h2 = Math.max(r.expenses > 0 ? 1 : 0, zero - y(r.expenses));
            const isHovered = hovered === i;
            const dimmed = hovered !== null && !isHovered;
            return (
              <g key={r.name}>
                {h1 > 0 && (
                  <rect
                    x={x1}
                    y={zero - h1}
                    width={barW}
                    height={h1}
                    rx={2}
                    fill={dimmed ? "#D6DBE5" : isHovered ? `url(#${id}-rev-sel)` : `url(#${id}-rev)`}
                    filter={isHovered ? `url(#${id}-glow)` : undefined}
                    className="dch-bar"
                    style={{ transformOrigin: `${x1 + barW / 2}px ${zero}px`, animationDelay: `${Math.min(i * 25, 220)}ms` }}
                  />
                )}
                {h2 > 0 && (
                  <rect
                    x={x2}
                    y={zero - h2}
                    width={barW}
                    height={h2}
                    rx={2}
                    fill={dimmed ? "#D6DBE5" : isHovered ? `url(#${id}-exp-sel)` : `url(#${id}-exp)`}
                    filter={isHovered ? `url(#${id}-glow)` : undefined}
                    className="dch-bar"
                    style={{ transformOrigin: `${x2 + barW / 2}px ${zero}px`, animationDelay: `${Math.min(i * 25 + 15, 240)}ms` }}
                  />
                )}
                <text x={cx} y={plotH + 16} textAnchor="middle" fontSize={10} fontWeight={isHovered ? 800 : 600} fill="#32497f">
                  {trim(r.name)}
                </text>
                <rect
                  x={axisW + i * slot}
                  y={0}
                  width={slot}
                  height={height}
                  fill="transparent"
                  style={{ cursor: "pointer" }}
                  onMouseMove={(e) => {
                    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHovered(i);
                    setMouse({ cx: box.left + cx, cy: e.clientY, relX: cx });
                  }}
                  onClick={onOpen}
                />
              </g>
            );
          })}
        </svg>
      )}
      {row &&
        mouse &&
        ReactDOM.createPortal(
          <div
            className="dch-tip"
            style={{
              left: mouse.relX > width / 2 ? Math.max(12, mouse.cx - 12) : Math.min(window.innerWidth - 240, mouse.cx + 12),
              top: Math.max(12, Math.min(window.innerHeight - 160, mouse.cy - 16)),
              transform: mouse.relX > width / 2 ? "translateX(-100%)" : undefined,
            }}
          >
            <div className="dch-tip-list">
              <div>
                <small>{row.name}</small>
              </div>
              <div className="dch-tip-account">
                <span>
                  Revenue <i style={{ background: "linear-gradient(180deg, #89E3E9, #AEF2D6)" }} />
                </span>
                <b>{fmtCents(row.revenue)}</b>
              </div>
              <div className="dch-tip-account">
                <span>
                  Expenses <i style={{ background: "linear-gradient(180deg, #F6DFAC, #FDB9AB)" }} />
                </span>
                <b>{fmtCents(row.expenses)}</b>
              </div>
              <hr />
              <div>
                <small>Net</small>
                <b>{fmtCents(net)}</b>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/** Revenue and expenses for each top-level department or location over the last 12 months. */
export function DimensionChart({ kind, customizing, onOpen }: { kind: "department" | "location"; customizing: boolean; onOpen: () => void }) {
  const [rows, setRows] = useState<{ name: string; revenue: number; expenses: number }[] | null>(null);
  useEffect(() => {
    let live = true;
    profitAndLoss(`months=12&by=${kind}`)
      .then((pnl) => {
        const blk = (key: string) => pnl.blocks.find((b: any) => b.key === key);
        const totals = (key: string): number[] => blk(key)?.totals || pnl.periods.map(() => 0);
        const revenue = totals("revenue");
        const spend = ["cogs", "opex", "other_expense"].map(totals);
        const out = pnl.periods.map((name: string, i: number) => ({
          name,
          revenue: revenue[i],
          expenses: Math.round(spend.reduce((s, t) => s + (t[i] || 0), 0) * 100) / 100,
        }));
        // Unassigned only earns a bar when something is tagged; otherwise it is the whole P&L.
        if (live) setRows(out.length > 1 ? out : []);
      })
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [kind]);
  const one = kind === "department" ? "Department" : "Location";
  if (rows === null) {
    return (
      <div className="kd-card kw-metric kw-dimension" aria-busy="true">
        <div className="kw-head">
          <div className="kw-head-row">
            <SkeletonBar width={190} height={18} color="#EAEDF2" radius={6} />
            <SkeletonPill width={120} height={14} color="#EAEDF2" />
          </div>
          <div className="kd-sub">
            <SkeletonBar width={96} height={13} color="#F5F6F9" radius={6} />
          </div>
        </div>
        <div className="kw-chart">
          <TimeseriesBarLoadingSkeleton height={224} />
        </div>
      </div>
    );
  }
  // With nothing set up there's nothing to chart; say so only while widgets are being chosen.
  if (rows.length === 0) {
    if (!customizing) return null;
    return (
      <div className="kd-card kw-metric kw-dimension empty">
        <div className="kw-head">
          <div className="kw-head-row">
            <div className="kw-title">
              <span className="kw-title-text">Revenue &amp; Expenses by {one}</span>
            </div>
          </div>
          <p className="kd-sub">No {one.toLowerCase()}s yet. Add some and tag transactions to see them here.</p>
        </div>
        <button type="button" onClick={onOpen} className="kd-dim-setup">
          Set up {one.toLowerCase()}s
        </button>
      </div>
    );
  }
  return (
    <div className="kd-card kw-metric kw-dimension">
      <div className="kw-head">
        <div className="kw-head-row">
          <div className="kw-title">
            <button type="button" className="kw-title-link" onClick={onOpen}>
              Revenue &amp; Expenses by {one}
            </button>
            <ChevronRight size={14} className="kw-chev" />
          </div>
          <div className="kw-dim-legend">
            <span>
              <i style={{ background: "linear-gradient(180deg, #89E3E9, #AEF2D6)" }} /> Revenue
            </span>
            <span>
              <i style={{ background: "linear-gradient(180deg, #F6DFAC, #FDB9AB)" }} /> Expenses
            </span>
          </div>
        </div>
        <div className="kd-sub">Last 12 months</div>
      </div>
      <div className="kw-chart">
        <DimensionSvgChart rows={rows} height={224} onOpen={onOpen} />
      </div>
    </div>
  );
}

/** One widget, whatever its kind. */
/** AR / AP Aging on the dashboard, as Kira draws it: "AR Aging Summary", the total outstanding,
 * "as of" the day, five bars by days overdue; hovering one names it ("1-30 Days Overdue") and
 * gives its amount. No change against the period before. */
function AgingWidget({ widget, period, size, editing, preview, onOpenChart }: WidgetProps) {
  const kind = widget.type === "APAging" ? "ap" : "ar";
  const asOf = agingAsOf(period);
  const [data, setData] = useState<Aging | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    agingReport(kind, asOf)
      .then((a) => live && setData(a))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [kind, asOf]);
  const name = kind === "ap" ? "AP Aging Summary" : "AR Aging Summary";
  const amounts = data ? data.buckets.map((b) => b.amount) : [];
  const shown = data ? (hovered === null ? data.total : amounts[hovered]) : undefined;
  const value = shown === undefined ? undefined : size === "s" ? summaryMoney(shown) : fmtCents(shown);
  const height = preview ? 120 : editing ? 126 : 168;
  return (
    <div className={`kd-card kw-metric kw-aging size-${size}`}>
      <CardHead
        title={hovered === null ? name : agingTitle(hovered)}
        value={value}
        loading={!data}
        subtitle={`as of ${longDate(asOf)}`}
        onOpen={!preview && onOpenChart ? () => onOpenChart(widget.type, period) : undefined}
      />
      <div className="kw-chart">
        {!data ? (
          <TimeseriesBarLoadingSkeleton height={height} />
        ) : data.total === 0 ? (
          <ChartZeroState variant="aging" height={height} />
        ) : (
          <AgingChart
            amounts={amounts}
            size={size}
            height={height}
            hideAxis={preview}
            hovered={hovered}
            onHover={preview ? undefined : setHovered}
            onClick={!preview && !editing && onOpenChart ? () => onOpenChart(widget.type, period) : undefined}
          />
        )}
      </div>
    </div>
  );
}

export function Widget(p: WidgetProps) {
  const t = p.widget.type;
  if (t === "ARAging" || t === "APAging") return <AgingWidget {...p} />;
  if (t === "RunwayChart") return <RunwayWidget {...p} />;
  if (METRICS[t]) return <MetricWidget {...p} />;
  if (t === "ProfitAndLoss" || t === "BalanceSheet" || t === "CashFlowStatement") return <StatementWidget {...p} />;
  if (t === "RevenueAnalysis" || t === "ExpensesAnalysis") return <AnalysisWidget {...p} />;
  if (t === "Text") return <TextWidget {...p} />;
  if (t === "ByDepartment" || t === "ByLocation")
    return (
      <div className={`kw-dimension size-${p.size}`}>
        <DimensionChart kind={t === "ByDepartment" ? "department" : "location"} customizing onOpen={() => p.onNavigate?.(t === "ByDepartment" ? "departments" : "locations")} />
      </div>
    );
  return <ListWidget {...p} />;
}

export const rowColumns = (row: LayoutRow) => ({ gridTemplateColumns: `repeat(${row.widgets.length}, minmax(0, 1fr))` });

/** The dashboard as its layout says: the first section's rows, one to four widgets each. */
export function DashboardGrid({
  layout,
  period,
  data,
  canEdit,
  onEdit,
  ...rest
}: {
  layout: DashboardLayout | null;
  period: Period;
  data: any;
  canEdit: boolean;
  onEdit?: () => void;
  onOpenChart?: (metric: string, period?: Period, search?: string) => void;
  onNavigate?: (tab: string) => void;
  onDrilldown?: (accountId: number, label?: string) => void;
  onInspectTxn?: (id: number) => void;
  onWidgetChange?: (widget: LayoutWidget) => void;
  onOpenEntity?: (kind: "category" | "party", id: string, role: string, period: Period) => void;
}) {
  const section = layout?.sections?.[0];
  const types = useMemo(() => (section?.rows || []).flatMap((r) => r.widgets.map((w) => w.type)), [section]);
  const extra = useWidgetData(period, types);
  if (!layout) return <SkeletonDashboardGrid />;
  if (!section || section.rows.length === 0) {
    return (
      <div className="kw-none">
        <ChartColumnBig size={40} strokeWidth={1.4} aria-hidden="true" />
        <h2>No charts or lists yet</h2>
        <p>{canEdit ? "Add charts, financial statements, and insights to your dashboard." : "Ask a business admin to add charts and lists to this dashboard."}</p>
        {canEdit && onEdit && (
          <button type="button" className="kw-none-btn" onClick={onEdit}>
            Edit dashboard
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="kd-grid kw-grid">
      {section.rows.map((row) => (
        <div key={row.id} className="kd-row" style={rowColumns(row)}>
          {row.widgets.map((w) => (
            <Widget key={w.id} widget={w} period={period} data={data} extra={extra} size={sizeFor(row.widgets.length)} {...rest} />
          ))}
        </div>
      ))}
    </div>
  );
}
