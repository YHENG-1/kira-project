import { NavCategories, NavDepartments, NavHome, NavLocations } from "../components/NavIcons";
import { Change, monthName, TrendChart, useTrend, type TrendWho } from "../components/TrendChart";
import { PeriodBarChart } from "../components/PeriodBarChart";
import { DimensionChart } from "../components/DimensionChart";
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowCircleDown,
  ArrowCircleUp,
  ArrowLeft,
  Bank,
  Building02,
  Calendar,
  CurrencyDollarCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  DotsVertical,
  Download01,
  Edit03,
  Eye,
  File06,
  FileLock03,
  FilterFunnel01,
  Folder,
  Dataflow04,
  MarkerPin01,
  Tag01,
  FolderDownload,
  Activity,
  Type01,
  Home03,
  Link01,
  List,
  BarChartSquare02,
  Maximize01,
  MessageSquare01,
  MessageTextSquare01,
  Minimize01,
  Pencil01,
  Plus,
  Receipt,
  SearchSm,
  Send01,
  SwitchVertical01,
  Tag03,
  Trash01,
  UserPlus01,
  XClose,
  Expand06,
} from "@untitled-ui/icons-react";
import { KiraCheckbox, ToggleButtons } from "../components/KiraUI";
import { api, fmtCents, fmtCurrency } from "../api";
import { addCategoryComment, categoryActivity, listCategoryComments } from "../graphql/categories";
import { ChartZeroState } from "../components/ChartZeroState";
import { CopyableAmount } from "../components/CopyableAmount";
import { KiraChart } from "../components/KiraChart";
import { KiraMark } from "../components/KiraMark";
import { SkeletonListRows, SkeletonPill } from "../components/Skeleton";
import {
  DSvgDataflow04,
  DSvgFile02,
  DSvgMarkerPin02,
  DSvgMessageSquare02,
  DSvgTag01,
  DSvgUserPlus01,
} from "../components/KiraPageIcons";
import { ThreadPanel } from "../components/Threads";
import { SvgDataflow04, SvgMarkerPin02 } from "../components/CategoryIcons";
import {
  WORKSPACE_SLUG,
  comparePeriods,
  currentPeriod,
  periodLabel,
  periodRange,
  stepPeriod,
  type CategoryView,
  type Period,
} from "../routing";
import {
  CONNECTION_NAME,
  ConfirmDialog,
  GROUP,
  Picker,
  TypeIcon,
  csvCell,
  glyphFor,
  groupGlyph,
  groupOf,
  toBase64,
  useGroupSettings,
  useOutside,
  type CategoryAccount,
  type GroupKey,
  type PickOption,
} from "./CategoriesView";
import { dimensionOptions, useDimensions, type Dimension, type DimensionKind } from "./DimensionsView";
import { useExpandedView, useTransactionColumns } from "../components/transactionColumns";
import "../categories.css";
import {
  commentOnTransaction,
  deleteJournalEntry,
  deleteTransaction,
  listDimensions,
  listParties,
  updateJournalLine,
  updateTransaction,
} from "../graphql/books";
import { uploadToVault } from "../graphql/statements";

interface Line {
  line_id: number;
  entry_id: number;
  date: string;
  memo: string;
  description: string;
  reference: string;
  kind: string;
  created_by: string;
  party: string | null;
  party_id: number | null;
  source: string;
  transaction_id: number | null;
  account_id: number;
  account_name: string;
  account_icon: string;
  account_type: string;
  account_subtype: string;
  amount: number;
  /** The other side of the transaction: a bank line's category or account, or a two-line entry's other line. */
  counter_account_id: number | null;
  counter_account_name: string | null;
  counter_line_id: number | null;
  department_id: number | null;
  location_id: number | null;
}

interface Comment {
  id: number;
  by: string;
  at: string;
  text: string;
}

type SideTab = "details" | "comments" | "invite";
type SortKey = "date" | "amount";

const SOURCE_LABELS: Record<string, string> = {
  bank: "Bank feed",
  manual: "Added by hand",
  invoice: "Invoice",
  bill: "Bill",
  seed: "Opening entry",
  rule: "Rule",
  history: "History",
  drafted: "Drafted by Kira",
};
const sourceLabel = (s: string) => SOURCE_LABELS[s] || s.charAt(0).toUpperCase() + s.slice(1);
const NO_PARTY = "No Party";
const GREEN = "#12A594";
/** Kira' location page writes a line that cut profit (and the period's loss) in orange (measured 2026-11-27). */
const LOSS = "#D76800";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (s: string) => new Date(`${s}T00:00:00`);
const addDays = (s: string, n: number) => {
  const d = day(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const shortDate = (s: string) => day(s).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
const longDate = (s: string) => day(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

interface Span {
  start: string; // "" means from the beginning
  end: string;
  bold: string;
  rest: string;
  prev: { start: string; end: string } | null;
}

/** The dates a page covers: its month, quarter or year, or a preset range like Last 3 Months. */
function spanOf(range: string, period: Period): Span {
  const today = iso(new Date());
  const firstOfMonth = (back: number) => {
    const d = new Date();
    return iso(new Date(d.getFullYear(), d.getMonth() - back, 1));
  };
  const before = (start: string, end: string) => {
    const len = Math.round((day(end).getTime() - day(start).getTime()) / 86400000);
    return { start: addDays(start, -len - 1), end: addDays(start, -1) };
  };
  const yearStart = (back: number) => `${new Date().getFullYear() - back}-01-01`;
  if (range === "last3m") return { start: firstOfMonth(2), end: today, bold: "Last 3 Months", rest: "", prev: before(firstOfMonth(2), today) };
  if (range === "last12m") return { start: firstOfMonth(11), end: today, bold: "Last 12 Months", rest: "", prev: before(firstOfMonth(11), today) };
  if (range === "ytd") return { start: yearStart(0), end: today, bold: "Year to Date", rest: "", prev: before(yearStart(0), today) };
  if (range === "last10y") return { start: yearStart(9), end: today, bold: "Last 10 Years", rest: "", prev: before(yearStart(9), today) };
  if (range === "all") return { start: "", end: today, bold: "All Time", rest: "", prev: null };
  if (range.startsWith("custom:")) {
    const [, start, end] = range.split(":");
    return { start, end, bold: `${longDate(start)} – ${longDate(end)}`, rest: "", prev: before(start, end) };
  }
  const { start, end } = periodRange(period);
  const [bold, rest] = periodLabel(period);
  return { start, end, bold, rest, prev: periodRange(stepPeriod(period, -1)) };
}

/** Running total by day across the span, drawn with KiraChart axes, wipe reveal, and frosted portal tooltip. */
function AreaChart({ lines, start, end, color, label }: { lines: Line[]; start: string; end: string; color: string; label: string }) {
  // A span still under way is drawn up to today, not flat to its end.
  const today = iso(new Date());
  const last = today >= start && today < end ? today : end;
  const days = Math.max(1, Math.round((day(last).getTime() - day(start).getTime()) / 86400000) + 1);
  const daily = new Array(days).fill(0);
  const keys: string[] = [];
  const startMs = day(start).getTime();
  for (let i = 0; i < days; i++) {
    const d = new Date(startMs + i * 86400000);
    keys.push(d.toLocaleDateString("en-US", { month: "short", day: "numeric" }));
  }
  for (const l of lines) {
    const i = Math.round((day(l.date).getTime() - startMs) / 86400000);
    if (i >= 0 && i < days) daily[i] += l.amount;
  }
  let run = 0;
  const points = daily.map((v) => (run += v));
  return (
    <div aria-label={label}>
      <KiraChart
        keys={keys}
        interval="month"
        kind="line"
        values={points}
        lineStops={[color, color]}
        height={186}
        rawLabels
        tooltip={(i) => (
          <div className="dch-tip-list">
            <div>
              <small>{keys[i]}</small>
              <b>{fmtCents(points[i] || 0)}</b>
            </div>
            {daily[i] !== 0 && (
              <div>
                <small>Day Activity</small>
                <b>{fmtCents(daily[i])}</b>
              </div>
            )}
          </div>
        )}
      />
    </div>
  );
}

/** Grey stand-in bars, so an empty or loading chart still looks like a chart. */
/** Kira' category page chart: twelve months ending with the period shown (balances, or monthly totals for income
 * and expenses), the selected month marked with a dashed line; the heading shows that month and its change. */
function PageTrend({ who, end, name, goodWhenUp }: { who: TrendWho; end?: string; name: string; goodWhenUp: boolean }) {
  const trend = useTrend(who, end);
  const pts = trend?.points || [];
  const last = pts[pts.length - 1];
  return (
    <div className="cp-chart-card">
      <div className="cp-chart-head">
        <div>
          <h2>{name}</h2>
          <div className="cp-chart-sub">{last ? monthName(last.month) : ""}</div>
        </div>
        {last && (
          <div className="cp-chart-right">
            <div className="cp-chart-total">
              <CopyableAmount copyText={last.value.toFixed(2)}>{fmtCurrency(last.value)}</CopyableAmount>
            </div>
            {trend && <Change all={trend.all} i={trend.all.length - 1} goodWhenUp={goodWhenUp} />}
          </div>
        )}
      </div>
      {trend === null ? (
        <GhostChart busy />
      ) : pts.length && pts.some((p) => p.value !== 0) ? (
        <div className="cp-trend">
          <TrendChart trend={trend} variant="page" goodWhenUp={goodWhenUp} label={`${name}, last 12 months`} />
        </div>
      ) : (
        <GhostChart label="No Activity" />
      )}
    </div>
  );
}

function GhostChart({ label, busy }: { label?: string; busy?: boolean }) {
  return <ChartZeroState variant="bar" label={label} busy={busy} height={190} className="cp-ghost-zero" />;
}

/** Who or what made a line: a person's initial, the bank feed, a document, or Kira itself. */
function SourceBadge({ line }: { line: Line }) {
  if (line.source === "manual") {
    const who = line.created_by || "Someone";
    return (
      <span className="cp-src person" data-tip={who} aria-label={`Added by ${who}`}>
        {who.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  const Icon = line.source === "bank" ? Bank : line.source === "invoice" || line.source === "bill" ? Receipt : null;
  return (
    <span className="cp-src" data-tip={sourceLabel(line.source)} aria-label={sourceLabel(line.source)}>
      {Icon ? <Icon width={14} height={14} /> : <KiraMark size={13} />}
    </span>
  );
}

export function Check({ checked, mixed, onChange, label }: { checked: boolean; mixed?: boolean; onChange: () => void; label: string }) {
  return (
    <span className="cp-check" onClick={(e) => e.stopPropagation()}>
      <KiraCheckbox
        checked={checked}
        indeterminate={Boolean(mixed && !checked)}
        aria-label={label}
        onChange={() => onChange()}
      />
    </span>
  );
}

const COLUMN_CHOICES = [
  { key: "category" as const, label: "Category", Icon: DSvgTag01 },
  { key: "department" as const, label: "Department", Icon: DSvgDataflow04 },
  { key: "location" as const, label: "Location", Icon: DSvgMarkerPin02 },
];

/** Kira' "Choose transaction columns": the column shows Category, Department or Location; Show All maximizes the
 * panel (offered only while it isn't maximized), where the three sit side by side when there's room. */
export function ColumnSwitch({
  value,
  hasDepartments,
  hasLocations,
  onChange,
  onShowAll,
  expanded = false,
}: {
  value: "category" | "department" | "location" | "all";
  hasDepartments: boolean;
  hasLocations: boolean;
  onChange: (v: "category" | "department" | "location") => void;
  onShowAll?: () => void;
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useOutside(open, [ref as React.RefObject<HTMLElement>], () => setOpen(false));
  const current = value === "all" ? "Category" : COLUMN_CHOICES.find((c) => c.key === value)!.label;
  // Like Kira, a dimension with nothing set up can't be picked.
  const usable = { category: true, department: hasDepartments, location: hasLocations, all: hasDepartments || hasLocations };
  const offerShowAll = !!onShowAll && !expanded;
  return (
    <span className="cp-colswitch" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label="Choose transaction columns" onClick={() => setOpen((v) => !v)}>
        {current} <ChevronDown width={12} height={12} />
      </button>
      {open && (
        <div className="cm-menu cp-colmenu" role="menu">
          {COLUMN_CHOICES.map((c) => (
            <button
              type="button"
              role="menuitemradio"
              key={c.key}
              aria-checked={value === c.key}
              disabled={!usable[c.key]}
              onClick={() => {
                onChange(c.key);
                setOpen(false);
              }}
            >
              <c.Icon size={16} /> {c.label}
            </button>
          ))}
          {offerShowAll && <div className="cp-menu-sep" role="separator" />}
          {offerShowAll && (
            <button
              type="button"
              role="menuitem"
              disabled={!usable.all}
              className="cp-colmenu-all"
              onClick={() => {
                onShowAll?.();
                setOpen(false);
              }}
            >
              <Expand06 width={16} height={16} /> Show All
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/** A department or location in a row: its name, or a picker in Edit mode. */
function TagCell({
  kind,
  line,
  rows,
  editable,
  onChange,
}: {
  kind: DimensionKind;
  line: Line;
  rows: Dimension[];
  editable: boolean;
  onChange: (value: number | null) => void;
}) {
  const value = kind === "department" ? line.department_id : line.location_id;
  const Icon = kind === "department" ? Dataflow04 : MarkerPin01;
  if (editable) {
    return (
      <div className="cp-row-pick" onClick={(e) => e.stopPropagation()}>
        <Picker
          label={`${kind === "department" ? "Department" : "Location"} for ${shortDate(line.date)}`}
          value={value ? String(value) : ""}
          options={dimensionOptions(rows, kind, undefined, { keep: value })}
          placeholder={kind === "department" ? "Department…" : "Location…"}
          onChange={(v) => (v ? Number(v) : null) !== value && onChange(v ? Number(v) : null)}
        />
      </div>
    );
  }
  const name = rows.find((r) => r.id === value)?.name;
  return (
    <span className={`cp-row-cat ${name ? "" : "none"}`}>
      <Icon width={16} height={16} />
      <span>{name || "—"}</span>
    </span>
  );
}

interface Props {
  categoryKey: string;
  period: Period;
  view: CategoryView;
  accounts: CategoryAccount[];
  /** Opened from the category manager, so Back returns there. */
  fromManager: boolean;
  onNavigate: (period: Period | null, view: Partial<CategoryView>) => void;
  onBackToCategories: () => void;
  onCategories: () => void;
  onDashboard: () => void;
  /** "Back to <page you came from>", as Kira labels it; "Back to Dashboard" when opened directly. */
  backLabel?: string;
  /** Sections visited before (latest first), listed between Categories and Dashboard in the back menu. */
  backTrail?: { label: string; Icon: React.FC<{ size?: number; strokeWidth?: number }>; onGo: () => void }[];
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  onEdit: () => void;
  onInvite: () => void;
  onAddTransaction: () => void;
  onOpenTransaction: (id: number, from: string) => void;
  onOpenJournal: (id: number, from: string) => void;
  onOpenCategory: (key: string) => void;
  onChanged: (message?: string) => Promise<void> | void;
  onError: (message: string) => void;
  onMissing: () => void;
  /** Kira' department / location page (/department/<id>, /location/<id>), which is laid out like a category's:
   * its tagged P&L lines (with everything nested under it), chart, Subdepartments / Sublocations and comments.
   * `categoryKey` is then "<kind>:<id>". */
  dimension?: { kind: DimensionKind; id: string };
  /** Opens another department / location page (a row on Subdepartments / Sublocations). */
  onOpenDimension?: (id: string) => void;
}

export function CategoryPage({
  categoryKey,
  period,
  view,
  accounts,
  fromManager,
  onNavigate,
  onBackToCategories,
  onCategories,
  onDashboard,
  backLabel = "Back to Dashboard",
  backTrail = [],
  onHome,
  onEdit,
  onInvite,
  onAddTransaction,
  onOpenTransaction,
  onOpenJournal,
  onOpenCategory,
  onChanged,
  onError,
  onMissing,
  dimension,
  onOpenDimension,
}: Props) {
  const [groupSettings] = useGroupSettings(accounts);
  // A department's or location's page: its list, to name it and find what sits under it.
  const [dimList, setDimList] = useState<Dimension[] | null>(null);
  useEffect(() => {
    if (!dimension) return;
    let live = true;
    listDimensions(dimension.kind)
      .then((r: Dimension[]) => live && setDimList(r))
      .catch(() => live && setDimList([]));
    return () => {
      live = false;
    };
  }, [dimension?.kind, dimension?.id]);
  const dimKind = dimension?.kind;
  const dimRoot = dimension?.id === "root";
  const dim = dimension && !dimRoot ? dimList?.find((d) => String(d.id) === dimension.id) : undefined;
  const dimOne = dimKind === "department" ? "Department" : "Location";
  const dimMany = dimKind === "department" ? "Departments" : "Locations";
  const isGroup = !/^\d+$/.test(categoryKey);
  const acct = isGroup ? undefined : accounts.find((a) => String(a.id) === categoryKey);
  const groupKey: GroupKey | undefined = isGroup
    ? categoryKey in GROUP
      ? (categoryKey as GroupKey)
      : undefined
    : acct
    ? groupOf(acct)
    : undefined;
  // A department's figures are what it spent (a rise is bad news, as for expenses); a location's are its profit.
  const g = dimension ? GROUP[dimKind === "department" ? "opex" : "revenue"] : groupKey ? GROUP[groupKey] : undefined;
  const gs = groupKey ? groupSettings[groupKey] : undefined;
  const name = dimension ? (dimRoot ? dimMany : dim?.name || "") : acct ? acct.name : g?.name || "";
  const code = dimension ? "" : acct ? acct.code : gs?.code || "";
  const description = dimension ? dim?.description || "" : acct ? acct.description : gs?.description || "";
  const Glyph = dimension ? (dimKind === "department" ? SvgDataflow04 : SvgMarkerPin02) : acct ? glyphFor(acct) : groupKey ? groupGlyph(groupKey, gs) : Tag03;
  // Kira' department / location page has the blue band; its icon keeps the kind's colour.
  const color = dimension ? "#2490CE" : g?.color || "#2490CE";
  const iconColor = dimension ? (dim && dim.active === false ? "#98A4BF" : dimKind === "department" ? "#2C9D80" : "#33BDD0") : color;
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  useEffect(() => {
    if (dimension) {
      if (dimList && !dimRoot && !dim) onMissing();
      return;
    }
    if ((isGroup && !groupKey) || (!isGroup && accounts.length && !acct)) onMissing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGroup, groupKey, accounts.length, acct, dimList, dim]);

  const span = spanOf(view.range, period);
  const spanText = [span.bold, span.rest].filter(Boolean).join(" ");
  const canStepForward = !view.range && comparePeriods(period, currentPeriod(period.type)) < 0;

  // ---------------------------------------------------------------- data
  const [lines, setLines] = useState<Line[] | null>(null);
  const [prevLines, setPrevLines] = useState<Line[] | null>(null);
  const [reload, setReload] = useState(0);
  const who: TrendWho = dimension
    ? dimRoot
      ? { dimension: dimension.kind }
      : dimension.kind === "department"
      ? { department_id: Number(dimension.id) }
      : { location_id: Number(dimension.id) }
    : isGroup
    ? { group: categoryKey }
    : { account_id: Number(categoryKey) };
  useEffect(() => {
    let live = true;
    setLines(null);
    categoryActivity(who, span.start, span.end)
      .then((r) => live && setLines(r.lines))
      .catch((e) => {
        if (!live) return;
        setLines([]);
        onError(e instanceof Error ? e.message : "Couldn't load this category's activity.");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryKey, span.start, span.end, reload, accounts]);
  // The period before, for the change column on Subcategories.
  useEffect(() => {
    if (view.tab !== "subcategories" || !span.prev) {
      setPrevLines(span.prev ? null : []);
      return;
    }
    let live = true;
    categoryActivity(who, span.prev.start, span.prev.end)
      .then((r) => live && setPrevLines(r.lines))
      .catch(() => live && setPrevLines([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryKey, view.tab, span.prev?.start, span.prev?.end, reload, accounts]);

  const [parties, setParties] = useState<string[]>([]);
  useEffect(() => {
    listParties()
      .then((rows: { name: string }[]) => setParties(rows.map((r) => r.name).sort((a, b) => a.localeCompare(b))))
      .catch(() => undefined);
  }, [reload]);

  // ---------------------------------------------------------------- page state
  const [editing, setEditing] = useState(false);
  // The panel's Maximize, kept and shared as on Kira (Show All maximizes it).
  const [wide, setExpanded] = useExpandedView();
  const [side, setSide] = useState<SideTab | null>(null);
  const [menu, setMenu] = useState<"back" | "period" | "custom" | "more" | "filter" | "sort" | "subfilter" | "subsort" | null>(null);
  // Subcategories: which ones show, and in what order (Kira shows only active ones, largest first).
  const [subActivity, setSubActivity] = useState<"all" | "active" | "growing" | "shrinking">("active");
  const [subSort, setSubSort] = useState<{ key: "amount" | "name"; desc: boolean }>({ key: "amount", desc: true });
  const [filterSection, setFilterSection] = useState<"party" | "amount" | null>(null);
  const [query, setQuery] = useState("");
  const [partyFilter, setPartyFilter] = useState<Set<string>>(new Set());
  const [minAmount, setMinAmount] = useState<number | null>(null);
  const [maxAmount, setMaxAmount] = useState<number | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "date", desc: true });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const departments = useDimensions("department", reload);
  const locations = useDimensions("location", reload);
  // As on Kira, the Category column can show Department or Location instead, or all three when maximized.
  const cols = useTransactionColumns<HTMLDivElement>(departments.length + locations.length > 0);
  const columns = cols.columns;
  const [customFrom, setCustomFrom] = useState(span.start || iso(new Date()));
  const [customTo, setCustomTo] = useState(span.end);
  const menuRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  useOutside(menu !== null, [menuRef, backRef, toolsRef], () => setMenu(null));

  // As on Kira, Escape leaves for the dashboard, V/E toggle View vs. Edit mode.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onDashboard();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (!el || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      if (document.querySelector(".cm-modal")) return;
      if (e.key.toLowerCase() === "v") setEditing(false);
      else if (e.key.toLowerCase() === "e") setEditing(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDashboard]);

  useEffect(() => setSelected(new Set()), [categoryKey, span.start, span.end, editing, reload]);

  const amountBounds = useMemo(() => {
    const abs = (lines || []).map((l) => Math.abs(l.amount));
    return abs.length ? { lo: Math.min(...abs), hi: Math.max(...abs) } : { lo: 0, hi: 0 };
  }, [lines]);
  const presentParties = useMemo(
    () => [...new Set((lines || []).map((l) => l.party || NO_PARTY))].sort((a, b) => (a === NO_PARTY ? -1 : b === NO_PARTY ? 1 : a.localeCompare(b))),
    [lines]
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = (lines || []).filter((l) => {
      if (partyFilter.size && !partyFilter.has(l.party || NO_PARTY)) return false;
      const a = Math.abs(l.amount);
      if (minAmount != null && a < minAmount) return false;
      if (maxAmount != null && a > maxAmount) return false;
      if (q && ![l.memo, l.description, l.party || "", l.account_name, l.reference].some((t) => t.toLowerCase().includes(q))) return false;
      return true;
    });
    const dir = sort.desc ? -1 : 1;
    return out.sort((a, b) =>
      sort.key === "date"
        ? dir * (a.date.localeCompare(b.date) || a.entry_id - b.entry_id)
        : dir * (Math.abs(a.amount) - Math.abs(b.amount)) || b.date.localeCompare(a.date)
    );
  }, [lines, query, partyFilter, minAmount, maxAmount, sort]);
  const total = (lines || []).reduce((s, l) => s + l.amount, 0);
  const shownTotal = shown.reduce((s, l) => s + l.amount, 0);
  const filtering = partyFilter.size > 0 || minAmount != null || maxAmount != null;
  const resetFilters = () => {
    setPartyFilter(new Set());
    setMinAmount(null);
    setMaxAmount(null);
    setQuery("");
  };

  // ---------------------------------------------------------------- editing lines
  const categoryOptions: PickOption[] = useMemo(
    () =>
      accounts
        .filter((a) => a.active !== false)
        .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
        .map((a) => {
          const ag = GROUP[groupOf(a)];
          const G = glyphFor(a);
          return { value: String(a.id), label: a.name, sub: `${a.code} - ${ag.name}`, icon: <TypeIcon color={ag.color} Icon={G} size={24} glyph={16} /> };
        }),
    [accounts]
  );
  // Kira's party list only holds parties with bank transactions, so add the ones on this page's lines.
  const partyOptions: PickOption[] = useMemo(() => {
    const names = new Set(parties);
    (lines || []).forEach((l) => l.party && names.add(l.party));
    return [NO_PARTY, ...[...names].sort((a, b) => a.localeCompare(b))].map((p) => ({
      value: p,
      label: p,
      icon: <Building02 width={18} height={18} className="cm-pick-glyph" />,
    }));
  }, [parties, lines]);
  // In a row there's only room for the name.
  const rowCategoryOptions: PickOption[] = useMemo(() => categoryOptions.map((o) => ({ ...o, sub: undefined })), [categoryOptions]);
  // A bank line's category is the other side of the transaction, so only its category side can move.
  const canMove = (l: Line) =>
    l.source === "manual" || (Boolean(l.transaction_id) && l.account_subtype !== "bank" && l.account_subtype !== "credit_card");
  const canSetParty = (l: Line) => l.source === "manual" || Boolean(l.transaction_id);

  type Change = { accountId?: number; party?: string; department?: number | null; location?: number | null };
  // Tags sit on a bank transaction's category side, so its bank or card line can't take them here.
  const canTag = (l: Line) => l.source === "manual" || canMove(l);
  async function changeLine(l: Line, change: Change) {
    const partyName = change.party === undefined ? undefined : change.party === NO_PARTY ? "" : change.party;
    const tags = {
      ...(change.department !== undefined && canTag(l) ? { department_id: change.department } : {}),
      ...(change.location !== undefined && canTag(l) ? { location_id: change.location } : {}),
    };
    if (l.source === "manual") {
      await updateJournalLine(l.line_id, {
          ...(change.accountId !== undefined ? { account_id: change.accountId } : {}),
          ...(partyName !== undefined ? { party_name: partyName } : {}),
          ...tags,
        });
    } else if (l.transaction_id) {
      await updateTransaction(l.transaction_id, {
          ...(change.accountId !== undefined && canMove(l) ? { category_account_id: change.accountId } : {}),
          ...(partyName !== undefined ? { party_name: partyName } : {}),
          ...tags,
          ...(Object.keys(tags).length && change.accountId === undefined ? { confirm: false } : {}),
        });
    }
  }
  async function editOne(l: Line, change: Change) {
    try {
      await changeLine(l, change);
      await onChanged("Transaction updated");
      setReload((n) => n + 1);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't change the transaction.");
    }
  }

  const picked = shown.filter((l) => selected.has(l.line_id));
  const [bulkParty, setBulkParty] = useState("");
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkMove, setBulkMove] = useState("");
  const [moveOpen, setMoveOpen] = useState(false);
  // "" means not changing it; "none" clears it.
  const [bulkDept, setBulkDept] = useState("");
  const [bulkLoc, setBulkLoc] = useState("");
  const [deptOpen, setDeptOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [bulkNote, setBulkNote] = useState("");
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!picked.length) {
      setBulkParty("");
      setBulkCategory("");
      setBulkMove("");
      setMoveOpen(false);
      setBulkDept("");
      setBulkLoc("");
      setDeptOpen(false);
      setLocOpen(false);
      setCommenting(false);
    }
  }, [picked.length]);

  async function applyBulk() {
    setBulkBusy(true);
    let done = 0;
    let skipped = 0;
    try {
      for (const l of picked) {
        const change: Change = {};
        if (bulkCategory && canMove(l)) change.accountId = Number(bulkCategory);
        if (bulkParty && canSetParty(l)) change.party = bulkParty;
        if (bulkDept && canTag(l)) change.department = bulkDept === "none" ? null : Number(bulkDept);
        if (bulkLoc && canTag(l)) change.location = bulkLoc === "none" ? null : Number(bulkLoc);
        const moving = Boolean(bulkMove) && Number(bulkMove) !== l.counter_account_id && canMoveOther(l);
        if (Object.keys(change).length === 0 && !moving) {
          skipped++;
          continue;
        }
        if (Object.keys(change).length) await changeLine(l, change);
        if (moving) await moveOther(l, Number(bulkMove));
        done++;
      }
      await onChanged(
        `Updated ${done} ${done === 1 ? "transaction" : "transactions"}${skipped ? `; ${skipped} can't be changed here` : ""}`
      );
      setReload((n) => n + 1);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't update the transactions.");
      if (done) setReload((n) => n + 1);
    } finally {
      setBulkBusy(false);
    }
  }
  // "Move to" changes the other side of each transaction: the account a bank line went through,
  // or the other line of a two-line entry made by hand.
  const canMoveOther = (l: Line) => (l.source === "manual" && Boolean(l.counter_line_id)) || Boolean(l.transaction_id);
  async function moveOther(l: Line, accountId: number) {
    if (l.source === "manual" && l.counter_line_id) {
      await updateJournalLine(l.counter_line_id, { account_id: accountId });
    } else if (l.transaction_id) {
      const lineIsCash = l.account_subtype === "bank" || l.account_subtype === "credit_card";
      await updateTransaction(l.transaction_id, lineIsCash ? { category_account_id: accountId } : { source_account_id: accountId });
    }
  }
  function openMove() {
    // Starts from the other side the selected transactions share, if they share one.
    const others = new Set(picked.map((l) => l.counter_account_id));
    setBulkMove(others.size === 1 && [...others][0] ? String([...others][0]) : "");
    setMoveOpen((v) => !v);
  }

  async function commentBulk() {
    const text = bulkNote.trim();
    const ids = [...new Set(picked.map((l) => l.transaction_id).filter((x): x is number => Boolean(x)))];
    if (!text || !ids.length) return;
    setBulkBusy(true);
    try {
      for (const id of ids) {
        await commentOnTransaction(id, { text });
      }
      setBulkNote("");
      setCommenting(false);
      await onChanged(`Commented on ${ids.length} ${ids.length === 1 ? "transaction" : "transactions"}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't post the comment.");
    } finally {
      setBulkBusy(false);
    }
  }
  const bankIds = [...new Set(picked.map((l) => l.transaction_id).filter((x): x is number => Boolean(x)))];
  const manualIds = [...new Set(picked.filter((l) => l.source === "manual").map((l) => l.entry_id))];
  async function deleteBulk() {
    setBulkBusy(true);
    try {
      for (const id of bankIds) await deleteTransaction(id);
      for (const id of manualIds) await deleteJournalEntry(id);
      const n = bankIds.length + manualIds.length;
      setDeleting(false);
      await onChanged(`Deleted ${n} ${n === 1 ? "transaction" : "transactions"}`);
      setReload((x) => x + 1);
    } catch (e) {
      setDeleting(false);
      onError(e instanceof Error ? e.message : "Couldn't delete the transactions.");
      setReload((x) => x + 1);
    } finally {
      setBulkBusy(false);
    }
  }

  // ---------------------------------------------------------------- Subcategories and Vendors
  const subtree = useMemo(() => {
    // Rows: this category (or group), then what sits directly under it, each counting everything below.
    const kids = new Map<number | string, CategoryAccount[]>();
    for (const a of accounts) {
      const parentKey = a.parent_id ?? groupOf(a);
      if (!kids.has(parentKey)) kids.set(parentKey, []);
      kids.get(parentKey)!.push(a);
    }
    kids.forEach((list) => list.sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true })));
    const idsUnder = (key: number | string): number[] => {
      const out: number[] = typeof key === "number" ? [key] : [];
      for (const c of kids.get(key) || []) out.push(...idsUnder(c.id));
      return out;
    };
    return { kids, idsUnder };
  }, [accounts]);
  const sumFor = (ls: Line[] | null, ids: Set<number>) => {
    let sum = 0;
    let n = 0;
    for (const l of ls || []) {
      if (ids.has(l.account_id)) {
        sum += l.amount;
        n++;
      }
    }
    return { sum: Math.round(sum * 100) / 100, n };
  };
  const subStat = (ids: number[]) => {
    const set = new Set(ids);
    return { cur: sumFor(lines, set), prev: prevLines ? sumFor(prevLines, set).sum : 0 };
  };
  const keepSub = (a: CategoryAccount): boolean => {
    const { cur, prev } = subStat(subtree.idsUnder(a.id));
    const own =
      subActivity === "all" ? true : subActivity === "active" ? cur.n > 0 : subActivity === "growing" ? cur.sum > prev : cur.sum < prev;
    return own || (subtree.kids.get(a.id) || []).some(keepSub);
  };
  const arrangeSubs = (list: CategoryAccount[]) => {
    const dir = subSort.desc ? -1 : 1;
    return list.filter(keepSub).sort((x, y) =>
      subSort.key === "name"
        ? dir * y.name.localeCompare(x.name)
        : dir * (Math.abs(subStat(subtree.idsUnder(x.id)).cur.sum) - Math.abs(subStat(subtree.idsUnder(y.id)).cur.sum))
    );
  };
  const [openSub, setOpenSub] = useState<Set<string>>(new Set([categoryKey]));
  useEffect(() => setOpenSub(new Set([categoryKey])), [categoryKey]);

  const vendors = useMemo(() => {
    const m = new Map<string, { name: string; total: number; n: number }>();
    for (const l of shown) {
      if (!l.party) continue;
      const v = m.get(l.party) || { name: l.party, total: 0, n: 0 };
      v.total += l.amount;
      v.n++;
      m.set(l.party, v);
    }
    return [...m.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  }, [shown]);

  // ---------------------------------------------------------------- CSV
  function buildCsv(): string {
    const rows = [["Date", "Party", "Description", "Category", "Source", "Reference", "Amount"]];
    shown.forEach((l) =>
      rows.push([l.date, l.party || "", l.description || l.memo, l.account_name, sourceLabel(l.source), l.reference, l.amount.toFixed(2)])
    );
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  const csvName = () => `${name} ${spanText}.csv`.replace(/[\\/:*?"<>|–]/g, "-");
  function downloadCsv() {
    setMenu(null);
    const url = URL.createObjectURL(new Blob([buildCsv()], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = csvName();
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportToVault() {
    setMenu(null);
    try {
      await uploadToVault({ filename: csvName(), file_base64: toBase64(buildCsv()) });
      await onChanged(`Saved ${csvName()} to the Vault`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save the CSV to the Vault.");
    }
  }

  // ---------------------------------------------------------------- comments
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (side !== "comments") return;
    let live = true;
    listCategoryComments(categoryKey)
      .then((c) => live && setComments(c))
      .catch(() => live && setComments([]));
    return () => {
      live = false;
    };
  }, [side, categoryKey]);
  async function postComment() {
    const text = draft.trim();
    if (!text) return;
    try {
      const c: Comment = await addCategoryComment(categoryKey, text);
      setComments((cs) => [...(cs || []), c]);
      setDraft("");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't post the comment.");
    }
  }

  const sideTabs: { key: SideTab; label: string; Icon: typeof DSvgFile02 }[] = [
    { key: "details", label: "Details", Icon: DSvgFile02 },
    { key: "comments", label: "Comments", Icon: DSvgMessageSquare02 },
    { key: "invite", label: "Invite a teammate", Icon: DSvgUserPlus01 },
  ];

  // ---------------------------------------------------------------- period menu
  const thisMonth = currentPeriod("month");
  const thisQuarter = currentPeriod("quarter");
  const thisYear = currentPeriod("year");
  const samePeriod = (p: Period) => !view.range && p.type === period.type && comparePeriods(p, period) === 0;
  const presets: ({ label: string; period?: Period; range?: string } | null)[] = [
    { label: "This Month", period: thisMonth },
    { label: "Last Month", period: stepPeriod(thisMonth, -1) },
    { label: "Last 3 Months", range: "last3m" },
    { label: "Last 12 Months", range: "last12m" },
    null,
    { label: "This Quarter", period: thisQuarter },
    { label: "Last Quarter", period: stepPeriod(thisQuarter, -1) },
    null,
    { label: "This Year", period: thisYear },
    { label: "Last Year", period: stepPeriod(thisYear, -1) },
    { label: "Year to Date", range: "ytd" },
    { label: "Last 10 Years", range: "last10y" },
    null,
    { label: "All Time", range: "all" },
  ];

  if (!g) return <div className="cm-page cp-page" />;

  // A department / location: what sits directly under it, for Subdepartments / Sublocations.
  const dimKids = (id: string) =>
    (dimList || []).filter((d) => (id === "root" ? d.parent_id === null : String(d.parent_id) === id)).sort((a, b) => a.name.localeCompare(b.name));
  const dimUnder = (id: string): Set<number> => {
    const out = new Set<number>(id === "root" ? (dimList || []).map((d) => d.id) : [Number(id)]);
    if (id !== "root") dimKids(id).forEach((c) => dimUnder(String(c.id)).forEach((x) => out.add(x)));
    return out;
  };
  const tabs = dimension
    ? [
        { key: "transactions" as const, label: "Transactions", Icon: Link01 },
        ...(dimKids(dimension.id).length
          ? [{ key: "subcategories" as const, label: dimKind === "department" ? "Subdepartments" : "Sublocations", Icon: Folder }]
          : []),
      ]
    : [
        { key: "transactions" as const, label: "Transactions", Icon: Link01 },
        { key: "subcategories" as const, label: "Subcategories", Icon: Folder },
        { key: "vendors" as const, label: "Vendors", Icon: Building02 },
      ];
  const dimSum = (ls: Line[] | null, ids: Set<number>) => {
    let sum = 0;
    let n = 0;
    for (const l of ls || []) {
      const tag = dimKind === "department" ? l.department_id : l.location_id;
      if (tag != null && ids.has(tag)) {
        sum += l.amount;
        n++;
      }
    }
    return { sum: Math.round(sum * 100) / 100, n };
  };
  const dimSubRow = (id: string, label: string, depth: number): React.ReactNode => {
    // Kira: the page's own row counts only what's booked to it directly; the rows under it carry their own.
    const ids = id === dimension?.id && dimKids(id).length ? new Set([Number(id)]) : dimUnder(id);
    const cur = dimSum(lines, ids);
    const prev = prevLines ? dimSum(prevLines, ids).sum : null;
    const kids = dimKids(id);
    // The page's own row starts open (Kira' caret folds it); rows under it start shut.
    const open = id === dimension?.id ? !openSub.has(id) : openSub.has(id);
    const parentTotal = Math.abs(dimSum(lines, dimUnder(dimension!.id)).sum) || 1;
    const share = Math.min(1, Math.abs(cur.sum) / parentTotal);
    const SubIcon = Glyph;
    return (
      <React.Fragment key={id}>
        <div
          className={`cp-sub ${depth ? "child" : ""}`}
          style={{ marginLeft: depth * 26 }}
          role="button"
          tabIndex={0}
          onClick={() => id !== dimension?.id && onOpenDimension?.(id)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && id !== dimension?.id) {
              e.preventDefault();
              onOpenDimension?.(id);
            }
          }}
        >
          <span className="cp-sub-caret">
            {kids.length > 0 && (depth > 0 || dimKind === "location") && (
              <button
                type="button"
                aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenSub((s) => {
                    const next = new Set(s);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                }}
              >
                <ChevronDown width={14} height={14} className={open ? "" : "shut"} />
              </button>
            )}
          </span>
          <SubIcon width={20} height={20} className="cp-sub-icon" />
          <span className="cp-sub-name">{label}</span>
          {(depth > 0 || dimKind === "location") && (
            <span
              className="cp-sub-share"
              style={{
                height: `${Math.max(8, share * 26)}px`,
                // A location's row that lost money takes Kira' "inverted" bar fill (orange).
                background: dimKind === "location" && cur.sum < 0 ? "linear-gradient(0deg, #FDB9AB, #F6DFAC)" : iconColor,
              }}
            />
          )}
          {changeCell(cur.sum, prev, g!.type)}
          <span className="cp-sub-total">
            {fmtCurrency(cur.sum).replace(/\.00$/, "")}
            <small>
              {cur.n} {cur.n === 1 ? "TRANSACTION" : "TRANSACTIONS"}
            </small>
          </span>
          <ChevronRight width={18} height={18} className="cp-sub-go" />
        </div>
        {open && kids.map((c) => dimSubRow(String(c.id), c.name, depth + 1))}
      </React.Fragment>
    );
  };
  // Hierarchy: the names above this department / location, from the kind's top down.
  const dimPath: string[] = [];
  if (dimension && !dimRoot) {
    dimPath.push(dimMany);
    const chain: string[] = [];
    for (let p = dim?.parent_id ?? null; p != null; ) {
      const parent = (dimList || []).find((d) => d.id === p);
      if (!parent) break;
      chain.unshift(parent.name);
      p = parent.parent_id;
    }
    dimPath.push(...chain);
  }
  const allShownPicked = shown.length > 0 && shown.every((l) => selected.has(l.line_id));
  const togglePick = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const pickAll = () => setSelected(allShownPicked ? new Set() : new Set(shown.map((l) => l.line_id)));
  // Every row opens: bank-feed lines on the transaction page, hand-made ones on their own page.
  const rowOpens = (l: Line) => Boolean(l.transaction_id) || l.source === "manual";
  const openRow = (l: Line) => (l.transaction_id ? onOpenTransaction(l.transaction_id, name) : onOpenJournal(l.entry_id, name));

  const changeCell = (cur: number, prev: number | null, kind: string) => {
    if (prev == null) return <span className="cp-chg">…</span>;
    if (!cur && !prev) return <span className="cp-chg">--<small>NEW</small></span>;
    const delta = Math.round((cur - prev) * 100) / 100;
    // More spending is bad news; more of anything else is good news.
    const bad = kind === "expense" ? delta > 0 : delta < 0;
    const amount = fmtCurrency(Math.abs(prev ? delta : cur)).replace(/\.00$/, "");
    return (
      <span className={`cp-chg ${delta === 0 ? "" : bad ? "up" : "down"}`}>
        {delta === 0 ? "RM 0" : amount}
        <small>{prev ? (delta >= 0 ? "MORE" : "LESS") : "NEW"}</small>
      </span>
    );
  };

  const subRow = (key: string, label: string, Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>, ids: number[], depth: number, childKeys: CategoryAccount[]) => {
    const set = new Set(ids);
    const cur = sumFor(lines, set);
    const prev = prevLines ? sumFor(prevLines, set).sum : null;
    const open = openSub.has(key);
    const parentTotal = Math.abs(sumFor(lines, new Set(subtree.idsUnder(isGroup ? categoryKey : Number(categoryKey)))).sum) || 1;
    const share = Math.min(1, Math.abs(cur.sum) / parentTotal);
    return (
      <React.Fragment key={key}>
        <div
          className={`cp-sub ${depth ? "child" : ""}`}
          style={{ marginLeft: depth * 26 }}
          role="button"
          tabIndex={0}
          onClick={() => key !== categoryKey && onOpenCategory(key)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && key !== categoryKey) {
              e.preventDefault();
              onOpenCategory(key);
            }
          }}
        >
          <span className="cp-sub-caret">
            {childKeys.length > 0 && (
              <button
                type="button"
                aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenSub((s) => {
                    const next = new Set(s);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  });
                }}
              >
                <ChevronDown width={14} height={14} className={open ? "" : "shut"} />
              </button>
            )}
          </span>
          <Icon width={20} height={20} className="cp-sub-icon" />
          <span className="cp-sub-name">{label}</span>
          {depth > 0 && <span className="cp-sub-share" style={{ height: `${Math.max(8, share * 26)}px`, background: color }} />}
          {changeCell(cur.sum, prev, g.type)}
          <span className="cp-sub-total">
            {fmtCurrency(cur.sum).replace(/\.00$/, "")}
            <small>
              {cur.n} {cur.n === 1 ? "TRANSACTION" : "TRANSACTIONS"}
            </small>
          </span>
          <ChevronRight width={18} height={18} className="cp-sub-go" />
        </div>
        {open &&
          arrangeSubs(childKeys).map((c) =>
            subRow(String(c.id), c.name, glyphFor(c), subtree.idsUnder(c.id), depth + 1, subtree.kids.get(c.id) || [])
          )}
      </React.Fragment>
    );
  };

  return (
    <div className="cm-page cp-page" style={{ ["--cm-accent" as string]: color }}>
      {editing && picked.length > 0 ? (
        <header className="cp-bulk" role="toolbar" aria-label="Change the selected transactions">
          <div className="cp-bulk-inner">
            <label className="cp-bulk-field">
              <span>Party</span>
              <Picker label="Party" value={bulkParty} options={partyOptions} placeholder={NO_PARTY} onChange={setBulkParty} />
            </label>
            <label className="cp-bulk-field">
              <span>Category</span>
              <Picker label="Category" value={bulkCategory} options={categoryOptions} placeholder="Category…" onChange={setBulkCategory} />
            </label>
            {deptOpen && (
              <label className="cp-bulk-field">
                <span>Department</span>
                <Picker
                  label="Department"
                  value={bulkDept === "none" ? "" : bulkDept}
                  options={dimensionOptions(departments, "department", undefined, {})}
                  placeholder="Department…"
                  onChange={(v) => setBulkDept(v || "none")}
                />
              </label>
            )}
            {locOpen && (
              <label className="cp-bulk-field">
                <span>Location</span>
                <Picker
                  label="Location"
                  value={bulkLoc === "none" ? "" : bulkLoc}
                  options={dimensionOptions(locations, "location", undefined, {})}
                  placeholder="Location…"
                  onChange={(v) => setBulkLoc(v || "none")}
                />
              </label>
            )}
            {moveOpen && (
              <label className="cp-bulk-field">
                <span>Move to</span>
                <Picker label="Move to" value={bulkMove} options={categoryOptions} placeholder="Category…" onChange={setBulkMove} />
              </label>
            )}
            <div className="cp-bulk-icons">
              <button
                type="button"
                className="cp-tool"
                data-tip="Department"
                aria-label="Department"
                aria-pressed={deptOpen}
                disabled={!departments.length || !picked.some(canTag)}
                onClick={() => setDeptOpen((v) => !v)}
              >
                <Dataflow04 width={20} height={20} />
              </button>
              <button
                type="button"
                className="cp-tool"
                data-tip="Location"
                aria-label="Location"
                aria-pressed={locOpen}
                disabled={!locations.length || !picked.some(canTag)}
                onClick={() => setLocOpen((v) => !v)}
              >
                <MarkerPin01 width={20} height={20} />
              </button>
              <button
                type="button"
                className="cp-tool"
                data-tip="Move to"
                aria-label="Move to"
                aria-pressed={moveOpen}
                disabled={!picked.some(canMoveOther)}
                onClick={openMove}
              >
                <FolderDownload width={20} height={20} />
              </button>
              <div className="cp-bulk-pop-wrap">
                <button
                  type="button"
                  className="cp-tool"
                  data-tip="Comment on these transactions"
                  aria-label="Comment on these transactions"
                  disabled={!bankIds.length}
                  onClick={() => setCommenting((v) => !v)}
                >
                  <MessageTextSquare01 width={20} height={20} />
                </button>
                {commenting && (
                  <form
                    className="cp-bulk-pop"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commentBulk();
                    }}
                  >
                    <textarea
                      autoFocus
                      rows={3}
                      value={bulkNote}
                      maxLength={2000}
                      placeholder="Write a comment…"
                      aria-label="Comment"
                      onChange={(e) => setBulkNote(e.target.value)}
                    />
                    <button type="submit" className="cm-btn-primary" disabled={!bulkNote.trim() || bulkBusy}>
                      Comment
                    </button>
                  </form>
                )}
              </div>
              <button
                type="button"
                className="cp-tool"
                data-tip="Delete"
                aria-label="Delete the selected transactions"
                disabled={!bankIds.length && !manualIds.length}
                onClick={() => setDeleting(true)}
              >
                <Trash01 width={20} height={20} />
              </button>
            </div>
            <span className="cp-bulk-total">
              Total: <b>{fmtCurrency(picked.reduce((s, l) => s + l.amount, 0))}</b>
            </span>
            <button type="button" className="cp-bulk-x" aria-label="Clear the selection" onClick={() => setSelected(new Set())}>
              <XClose width={20} height={20} />
            </button>
            <button type="button" className="cm-btn-primary cp-bulk-apply" disabled={(!bulkParty && !bulkCategory && !bulkMove && !bulkDept && !bulkLoc) || bulkBusy} onClick={applyBulk}>
              Apply to {picked.length}
            </button>
          </div>
        </header>
      ) : (
        <header className="cm-topbar">
          <div className="cm-topbar-inner cp-topbar-inner">
            {fromManager ? (
              <div className="cp-back" ref={backRef}>
                <button type="button" className="cp-back-main" onClick={onBackToCategories}>
                  <ArrowLeft width={20} height={20} /> Back to {dimension ? dimMany : "Categories"}
                </button>
                <button
                  type="button"
                  className="cp-back-caret"
                  aria-label="Go somewhere else"
                  aria-expanded={menu === "back"}
                  onClick={() => setMenu((m) => (m === "back" ? null : "back"))}
                >
                  <ChevronDown width={20} height={20} className={menu === "back" ? "flip" : ""} />
                </button>
                {menu === "back" && (
                  <div className="cm-menu cp-menu-back" role="menu">
                    <button type="button" role="menuitem" onClick={onCategories}>
                      {dimKind === "department" ? (
                        <NavDepartments size={20} strokeWidth={1.6} />
                      ) : dimKind === "location" ? (
                        <NavLocations size={20} strokeWidth={1.6} />
                      ) : (
                        <NavCategories size={20} strokeWidth={1.6} />
                      )}{" "}
                      {dimension ? dimMany : "Categories"}
                    </button>
                    {backTrail.map((b) => (
                      <button key={b.label} type="button" role="menuitem" onClick={b.onGo}>
                        <b.Icon size={20} strokeWidth={1.6} /> {b.label}
                      </button>
                    ))}
                    <button type="button" role="menuitem" onClick={onDashboard}>
                      <NavHome size={20} strokeWidth={1.6} /> Dashboard
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className={pairClass(backLabel, onHome)}>
                <button type="button" className="cm-back" onClick={onDashboard}>
                  <ArrowLeft width={20} height={20} /> {backLabel}
                </button>
                <HomeButton backLabel={backLabel} onHome={onHome} />
              </div>
            )}
          </div>
        </header>
      )}

      <div className={`cp-stage ${wide ? "wide" : ""} ${side && !wide ? "with-side" : ""}`}>
        <section className="cp-main" aria-label={name}>
          <div className="cp-card">
            <div className={`cp-band ${editing ? "editing" : ""}`}>
              <div className="cp-title">
                <Glyph width={24} height={24} />
                <h1>{name}</h1>
                {code && <span className="cp-code">{code}</span>}
                <button
                  type="button"
                  className="cp-round"
                  data-tip={wide ? "Exit full width" : "Full width"}
                  aria-label={wide ? "Exit full width" : "Full width"}
                  onClick={() => setExpanded(!wide)}
                >
                  {wide ? <Minimize01 width={20} height={20} /> : <Maximize01 width={20} height={20} />}
                </button>
              </div>
              <div className="cp-toolbar" ref={menuRef}>
                <div className="cp-period">
                  <button
                    type="button"
                    aria-label="Previous period"
                    disabled={Boolean(view.range)}
                    onClick={() => onNavigate(stepPeriod(period, -1), { range: "" })}
                  >
                    <ChevronLeft width={20} height={20} />
                  </button>
                  <button
                    type="button"
                    className="cp-period-label"
                    aria-label="Period Selector"
                    aria-expanded={menu === "period" || menu === "custom"}
                    onClick={() => setMenu((m) => (m === "period" || m === "custom" ? null : "period"))}
                  >
                    <Calendar width={20} height={20} />
                    <b>{span.bold}</b> {span.rest}
                  </button>
                  <button type="button" aria-label="Next period" disabled={!canStepForward} onClick={() => onNavigate(stepPeriod(period, 1), { range: "" })}>
                    <ChevronRight width={20} height={20} />
                  </button>
                  {(menu === "period" || menu === "custom") && (
                    <div className="cm-menu cp-menu-period" role="menu">
                      {presets.map((p, i) =>
                        p === null ? (
                          <div key={i} className="cp-menu-sep" role="separator" />
                        ) : (
                          <button
                            type="button"
                            role="menuitemradio"
                            key={p.label}
                            aria-checked={p.range ? view.range === p.range : samePeriod(p.period!)}
                            onClick={() => {
                              setMenu(null);
                              if (p.range) onNavigate(null, { range: p.range });
                              else onNavigate(p.period!, { range: "" });
                            }}
                          >
                            {p.label}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={view.range.startsWith("custom:")}
                        aria-expanded={menu === "custom"}
                        onClick={() => setMenu((m) => (m === "custom" ? "period" : "custom"))}
                      >
                        Custom <ChevronRight width={16} height={16} className="cp-tick" />
                      </button>
                      {menu === "custom" && (
                        <form
                          className="cp-custom"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (customFrom && customTo && customFrom <= customTo) {
                              setMenu(null);
                              onNavigate(null, { range: `custom:${customFrom}:${customTo}` });
                            }
                          }}
                        >
                          <label>
                            <span>From</span>
                            <input type="date" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} />
                          </label>
                          <label>
                            <span>To</span>
                            <input type="date" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} />
                          </label>
                          <button type="submit" className="cm-btn-primary" disabled={!customFrom || !customTo || customFrom > customTo}>
                            Apply
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                <ToggleButtons
                  className="cp-toggle-dgt"
                  aria-label="Mode"
                  value={editing ? "edit" : "view"}
                  onChange={(v) => setEditing(v === "edit")}
                  options={[
                    { value: "view", label: "View", icon: <Eye width={18} height={18} /> },
                    { value: "edit", label: "Edit", icon: <Edit03 width={18} height={18} /> },
                  ]}
                />

                <div className="cp-right-tools">
                  <button type="button" className="cp-pill-btn" onClick={onAddTransaction}>
                    <Plus width={20} height={20} /> Add Transaction
                  </button>
                  <div className="cp-more">
                    <button
                      type="button"
                      className="cp-round"
                      aria-label="More options"
                      aria-expanded={menu === "more"}
                      onClick={() => setMenu((m) => (m === "more" ? null : "more"))}
                    >
                      <DotsVertical width={20} height={20} />
                    </button>
                    {menu === "more" && (
                      <div className="cm-menu cp-menu-more" role="menu">
                        <button type="button" role="menuitem" onClick={downloadCsv}>
                          <Download01 width={20} height={20} /> Download CSV
                        </button>
                        <button type="button" role="menuitem" onClick={exportToVault}>
                          <FileLock03 width={20} height={20} /> Export CSV to Vault
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className={`cp-body ${editing ? "editing" : ""}`}>
              {/* As on Kira, Edit hides the chart so the list sits right under the toolbar. */}
              {!editing &&
                (view.range ? (
                  <PageTrend
                    who={who}
                    end={(span.end || "").slice(0, 7) || undefined}
                    name={name}
                    goodWhenUp={["asset", "revenue", "equity"].includes(g?.type || "asset")}
                  />
                ) : (
                  // Kira: the chart follows the page's period (a range's own buckets; else 12 months / 10 quarters).
                  dimension ? (
                    // Kira: a location charts income and expenses with its profit line; a department stacks its parts.
                    <DimensionChart kind={dimension.kind} id={dimension.id} who={who} period={period} name={name} onOpenDimension={(did) => onOpenDimension?.(did)} />
                  ) : (
                    <PeriodBarChart who={who} period={period} name={name} goodWhenUp={["asset", "revenue", "equity"].includes(g?.type || "asset")} />
                  )
                ))}

              <div className="cp-tabs-row">
                <div className="cp-tabs" role="tablist" aria-label="Show">
                  {tabs.map((t) => (
                    <button
                      type="button"
                      role="tab"
                      key={t.key}
                      aria-selected={view.tab === t.key}
                      className="cp-tab"
                      onClick={() => onNavigate(view.range ? null : period, { tab: t.key })}
                    >
                      <t.Icon width={18} height={18} /> {t.label}
                    </button>
                  ))}
                </div>
                {view.tab === "subcategories" && !dimension && (
                  <div className="cp-subtools" ref={toolsRef}>
                    <div className="cp-tool-wrap">
                      <button
                        type="button"
                        className="cp-tool"
                        data-solid={subActivity !== "active" || undefined}
                        aria-label="Filter"
                        aria-expanded={menu === "subfilter"}
                        onClick={() => setMenu((m) => (m === "subfilter" ? null : "subfilter"))}
                      >
                        <FilterFunnel01 width={20} height={20} />
                      </button>
                      {menu === "subfilter" && (
                        <div className="cp-panel" role="dialog" aria-label="Filters">
                          <div className="cp-panel-head">
                            <b>Filters</b>
                            <button type="button" aria-label="Close filters" onClick={() => setMenu(null)}>
                              <XClose width={20} height={20} />
                            </button>
                          </div>
                          <div className="cp-panel-title">
                            <Activity width={20} height={20} /> Activity
                          </div>
                          <div className="cp-panel-options" role="radiogroup" aria-label="Activity">
                            {(
                              [
                                { key: "all", label: "All" },
                                { key: "active", label: "Active" },
                                { key: "growing", label: "Growing" },
                                { key: "shrinking", label: "Shrinking" },
                              ] as const
                            ).map((o) => (
                              <label key={o.key} className="cm-check">
                                <span className="cm-check-label">{o.label}</span>
                                <KiraCheckbox checked={subActivity === o.key} aria-label={o.label} onChange={() => setSubActivity(o.key)} />
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="cp-tool-wrap">
                      <button
                        type="button"
                        className="cp-tool"
                        aria-label="Sort"
                        aria-expanded={menu === "subsort"}
                        onClick={() => setMenu((m) => (m === "subsort" ? null : "subsort"))}
                      >
                        <SwitchVertical01 width={20} height={20} />
                      </button>
                      {menu === "subsort" && (
                        <div className="cp-panel cp-sort" role="dialog" aria-label="Sort By">
                          <div className="cp-panel-head">
                            <b>Sort By</b>
                            <button type="button" aria-label="Close sorting" onClick={() => setMenu(null)}>
                              <XClose width={20} height={20} />
                            </button>
                          </div>
                          <div className="cp-sort-options">
                            {(
                              [
                                { key: "amount", label: "Amount", Icon: CurrencyDollarCircle, first: true },
                                { key: "name", label: "Name", Icon: Type01, first: false },
                              ] as const
                            ).map((o) => {
                              const on = subSort.key === o.key;
                              return (
                                <button
                                  type="button"
                                  key={o.key}
                                  aria-pressed={on}
                                  onClick={() => setSubSort((s) => (s.key === o.key ? { key: o.key, desc: !s.desc } : { key: o.key, desc: o.first }))}
                                >
                                  <o.Icon width={20} height={20} />
                                  {o.label}
                                  {on && (subSort.desc ? <ArrowCircleDown width={20} height={20} className="cp-tick" /> : <ArrowCircleUp width={20} height={20} className="cp-tick" />)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {view.tab === "vendors" && (
                  <div className="cp-viewswitch" role="group" aria-label="Vendor view">
                    <button
                      type="button"
                      aria-pressed={view.vendorView === "waterfall"}
                      aria-label="Waterfall"
                      data-tip="Waterfall"
                      onClick={() => onNavigate(view.range ? null : period, { vendorView: "waterfall" })}
                    >
                      <BarChartSquare02 width={18} height={18} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={view.vendorView === "list"}
                      aria-label="List"
                      data-tip="List"
                      onClick={() => onNavigate(view.range ? null : period, { vendorView: "list" })}
                    >
                      <List width={18} height={18} />
                    </button>
                  </div>
                )}
              </div>

              {view.tab === "transactions" && (
                <>
                  <div className="cp-searchrow" ref={toolsRef}>
                    {editing && <Check checked={allShownPicked} mixed={selected.size > 0} onChange={pickAll} label="Select all transactions" />}
                    <label className="cp-search">
                      <SearchSm width={18} height={18} />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={`${(lines || []).length} Transactions`}
                        aria-label="Search transactions"
                      />
                    </label>
                    <div className="cp-tool-wrap">
                      <button
                        type="button"
                        className="cp-tool"
                        data-solid={filtering || undefined}
                        aria-label="Filter"
                        aria-expanded={menu === "filter"}
                        onClick={() => setMenu((m) => (m === "filter" ? null : "filter"))}
                      >
                        <FilterFunnel01 width={20} height={20} />
                      </button>
                      {menu === "filter" && (
                        <div className="cp-panel" role="dialog" aria-label="Filters">
                          <div className="cp-panel-head">
                            <b>Filters</b>
                            <button type="button" aria-label="Close filters" onClick={() => setMenu(null)}>
                              <XClose width={20} height={20} />
                            </button>
                          </div>
                          <button
                            type="button"
                            className="cp-panel-section"
                            aria-expanded={filterSection === "party"}
                            onClick={() => setFilterSection((s) => (s === "party" ? null : "party"))}
                          >
                            {filterSection === "party" ? <span className="cp-caret-dot"><ChevronDown width={14} height={14} /></span> : <Building02 width={22} height={22} />}
                            Party
                            {partyFilter.size > 0 && <span className="cm-count">{partyFilter.size}</span>}
                          </button>
                          {filterSection === "party" && (
                            <div className="cp-panel-options">
                              {presentParties.map((p) => (
                                <label key={p} className="cm-check">
                                  <span className="cp-party-box"><Building02 width={14} height={14} /></span>
                                  <span className="cm-check-label">{p}</span>
                                  <KiraCheckbox
                                    checked={partyFilter.has(p)}
                                    aria-label={p}
                                    onChange={() =>
                                      setPartyFilter((cur) => {
                                        const next = new Set(cur);
                                        if (next.has(p)) next.delete(p);
                                        else next.add(p);
                                        return next;
                                      })
                                    }
                                  />
                                </label>
                              ))}
                              {presentParties.filter((p) => p !== NO_PARTY).length === 0 && <div className="cp-menu-note">No parties found</div>}
                            </div>
                          )}
                          <button
                            type="button"
                            className="cp-panel-section"
                            aria-expanded={filterSection === "amount"}
                            onClick={() => setFilterSection((s) => (s === "amount" ? null : "amount"))}
                          >
                            {filterSection === "amount" ? <span className="cp-caret-dot"><ChevronDown width={14} height={14} /></span> : <CurrencyDollarCircle width={22} height={22} />}
                            Amount
                            {(minAmount != null || maxAmount != null) && <span className="cm-count">1</span>}
                          </button>
                          {filterSection === "amount" && (
                            <div className="cp-amount">
                              <div className="cp-amount-inputs">
                                <label>
                                  <span>Min</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    placeholder={fmtCurrency(amountBounds.lo)}
                                    value={minAmount ?? ""}
                                    onChange={(e) => setMinAmount(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                                  />
                                </label>
                                <span className="cp-amount-dash">—</span>
                                <label>
                                  <span>Max</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    placeholder={fmtCurrency(amountBounds.hi)}
                                    value={maxAmount ?? ""}
                                    onChange={(e) => setMaxAmount(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                                  />
                                </label>
                              </div>
                              <div className="cp-range" style={{ ["--lo" as string]: 0, ["--hi" as string]: 1 }}>
                                <input
                                  type="range"
                                  aria-label="Smallest amount"
                                  min={amountBounds.lo}
                                  max={amountBounds.hi}
                                  step="0.01"
                                  value={minAmount ?? amountBounds.lo}
                                  onChange={(e) => setMinAmount(Math.min(Number(e.target.value), maxAmount ?? amountBounds.hi))}
                                />
                                <input
                                  type="range"
                                  aria-label="Largest amount"
                                  min={amountBounds.lo}
                                  max={amountBounds.hi}
                                  step="0.01"
                                  value={maxAmount ?? amountBounds.hi}
                                  onChange={(e) => setMaxAmount(Math.max(Number(e.target.value), minAmount ?? amountBounds.lo))}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="cp-tool-wrap">
                      <button
                        type="button"
                        className="cp-tool"
                        aria-label="Sort"
                        aria-expanded={menu === "sort"}
                        onClick={() => setMenu((m) => (m === "sort" ? null : "sort"))}
                      >
                        <SwitchVertical01 width={20} height={20} />
                      </button>
                      {menu === "sort" && (
                        <div className="cp-panel cp-sort" role="dialog" aria-label="Sort By">
                          <div className="cp-panel-head">
                            <b>Sort By</b>
                            <button type="button" aria-label="Close sorting" onClick={() => setMenu(null)}>
                              <XClose width={20} height={20} />
                            </button>
                          </div>
                          <div className="cp-sort-options">
                            {(
                              [
                                { key: "date", label: "Date", Icon: Calendar },
                                { key: "amount", label: "Amount", Icon: CurrencyDollarCircle },
                              ] as const
                            ).map((o) => {
                              const on = sort.key === o.key;
                              return (
                                <button
                                  type="button"
                                  key={o.key}
                                  aria-pressed={on}
                                  aria-label={on ? `${o.label}, ${sort.desc ? "highest first" : "lowest first"}` : o.label}
                                  onClick={() => setSort((s) => (s.key === o.key ? { key: o.key, desc: !s.desc } : { key: o.key, desc: true }))}
                                >
                                  <o.Icon width={20} height={20} />
                                  {o.label}
                                  {on && (sort.desc ? <ArrowCircleDown width={20} height={20} className="cp-tick" /> : <ArrowCircleUp width={20} height={20} className="cp-tick" />)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className={`cp-list ${editing ? "editing" : ""}`} ref={cols.ref}>
                    <div className="cp-list-head">
                      {editing && (
                        <Check
                          checked={allShownPicked}
                          mixed={selected.size > 0}
                          onChange={pickAll}
                          label={`Select every transaction in ${spanText}`}
                        />
                      )}
                      <span className="cp-list-period">
                        <b>{span.bold}</b> {span.rest}
                      </span>
                      <span className="cp-list-sum">
                        {lines === null ? (
                          <SkeletonPill width={64} height={14} color="#D6DBE5" />
                        ) : (
                          <>
                            <b style={dimKind === "location" && shownTotal < 0 ? { color: LOSS } : undefined}>{fmtCurrency(shownTotal)}</b>
                            <small>
                              {shown.length} {shown.length === 1 ? "Transaction" : "Transactions"}
                            </small>
                          </>
                        )}
                      </span>
                    </div>
                    {shown.length > 0 && (
                      <div className={`cp-cols ${columns === "all" ? "all" : ""}`}>
                        {editing && <span />}
                        <span>Date</span>
                        <span>Party</span>
                        <span>Source</span>
                        <ColumnSwitch
                          value={columns}
                          hasDepartments={departments.length > 0}
                          hasLocations={locations.length > 0}
                          onChange={cols.choose}
                          onShowAll={cols.showAll}
                          expanded={cols.expanded}
                        />
                        {columns === "all" && <span>Department</span>}
                        {columns === "all" && <span>Location</span>}
                        <span className="r">Amount</span>
                        <span />
                      </div>
                    )}
                    {lines !== null && shown.length === 0 && (
                      <div className="cp-empty-row">
                        <span>{lines.length ? "No transactions match" : "No activity"}</span>
                        {(filtering || query) && (
                          <button type="button" onClick={resetFilters}>
                            Reset Filters
                          </button>
                        )}
                      </div>
                    )}
                    {shown.map((l) => {
                      const a = byId.get(l.account_id);
                      const LineGlyph = a ? glyphFor(a) : Glyph;
                      const opens = rowOpens(l) && !editing;
                      const isPicked = selected.has(l.line_id);
                      const editRow = editing && !isPicked;
                      const subline = l.description || (l.memo && l.memo !== l.party ? l.memo : "");
                      return (
                        <div
                          key={l.line_id}
                          className={`cp-row ${opens ? "link" : ""} ${isPicked ? "picked" : ""} ${columns === "all" ? "all" : ""}`}
                          role={opens ? "button" : undefined}
                          tabIndex={opens ? 0 : undefined}
                          onClick={() => opens && openRow(l)}
                          onKeyDown={(e) => {
                            if (opens && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              openRow(l);
                            }
                          }}
                        >
                          {editing && <Check checked={isPicked} onChange={() => togglePick(l.line_id)} label={`Select ${l.party || NO_PARTY} on ${shortDate(l.date)}`} />}
                          <span className="cp-row-date">{shortDate(l.date)}</span>
                          {editRow && canSetParty(l) ? (
                            <div className="cp-row-pick" onClick={(e) => e.stopPropagation()}>
                              <Picker
                                label={`Party for ${shortDate(l.date)}`}
                                value={l.party || NO_PARTY}
                                options={partyOptions}
                                placeholder={NO_PARTY}
                                onChange={(v) => v !== (l.party || NO_PARTY) && editOne(l, { party: v })}
                              />
                            </div>
                          ) : (
                            <span className="cp-row-party">
                              <span className="cp-party-box">
                                <Building02 width={16} height={16} />
                              </span>
                              <span className="cp-row-text">
                                <b>{l.party || NO_PARTY}</b>
                                {subline && <small>{subline}</small>}
                              </span>
                            </span>
                          )}
                          <SourceBadge line={l} />
                          {columns !== "category" && columns !== "all" ? (
                            <TagCell
                              kind={columns}
                              line={l}
                              rows={columns === "department" ? departments : locations}
                              editable={editRow && canTag(l)}
                              onChange={(v) => editOne(l, columns === "department" ? { department: v } : { location: v })}
                            />
                          ) : editRow && canMove(l) ? (
                            <div className="cp-row-pick" onClick={(e) => e.stopPropagation()}>
                              <Picker
                                label={`Category for ${shortDate(l.date)}`}
                                value={String(l.account_id)}
                                options={rowCategoryOptions}
                                placeholder="Category…"
                                onChange={(v) => Number(v) !== l.account_id && editOne(l, { accountId: Number(v) })}
                              />
                            </div>
                          ) : (
                            <span className="cp-row-cat">
                              <LineGlyph width={18} height={18} />
                              <span>{l.account_name}</span>
                            </span>
                          )}
                          {columns === "all" && (
                            <TagCell kind="department" line={l} rows={departments} editable={editRow && canTag(l)} onChange={(v) => editOne(l, { department: v })} />
                          )}
                          {columns === "all" && (
                            <TagCell kind="location" line={l} rows={locations} editable={editRow && canTag(l)} onChange={(v) => editOne(l, { location: v })} />
                          )}
                          <span className="cp-row-amt" style={l.amount < 0 ? { color: dimKind === "location" ? LOSS : GREEN } : undefined}>
                            {fmtCurrency(l.amount)}
                          </span>
                          <span className="cp-row-go">{rowOpens(l) && <ChevronRight width={18} height={18} />}</span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {view.tab === "subcategories" && dimension && (
                <div className="cp-subs">
                  {/* Kira shows no trail for a top-level one (seen on the sandbox's HQ). */}
                  {dimPath.length > 1 && (
                    <div className="cm-crumbs cp-dim-crumbs" aria-label="Hierarchy">
                      {dimPath.map((p, i) => (
                        <React.Fragment key={i}>
                          {i > 0 && <ChevronRight width={12} height={12} />}
                          <span className={i === 0 ? "cm-crumb-first" : ""}>{p}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                  {dimSubRow(dimension.id, name, 0)}
                </div>
              )}

              {view.tab === "subcategories" && !dimension && (
                <div className="cp-subs">
                  {subRow(
                    categoryKey,
                    name,
                    Glyph,
                    subtree.idsUnder(isGroup ? categoryKey : Number(categoryKey)),
                    0,
                    subtree.kids.get(isGroup ? categoryKey : Number(categoryKey)) || []
                  )}
                </div>
              )}

              {view.tab === "vendors" && (
                <div className="cp-vendors">
                  {vendors.length === 0 ? (
                    <div className="cp-empty-row">
                      <span className="cp-list-period">{spanText}</span>
                      <span className="cp-vendor-none">NO VENDORS FOR {spanText.toUpperCase()}</span>
                      <button type="button" onClick={resetFilters}>
                        Reset Filters
                      </button>
                    </div>
                  ) : view.vendorView === "list" ? (
                    <div className="cp-list">
                      <div className="cp-list-head">
                        <span className="cp-list-period">
                          <b>{span.bold}</b> {span.rest}
                        </span>
                        <span className="cp-list-sum">
                          <b>{fmtCurrency(vendors.reduce((s, v) => s + v.total, 0))}</b>
                          <small>
                            {vendors.length} {vendors.length === 1 ? "Vendor" : "Vendors"}
                          </small>
                        </span>
                      </div>
                      {vendors.map((v) => (
                        <div key={v.name} className="cp-vendor-row">
                          <span className="cp-party-box">
                            <Building02 width={16} height={16} />
                          </span>
                          <span className="cp-row-text">
                            <b>{v.name}</b>
                            <small>
                              {v.n} {v.n === 1 ? "transaction" : "transactions"}
                            </small>
                          </span>
                          <span className="cp-row-amt" style={v.total < 0 ? { color: GREEN } : undefined}>
                            {fmtCurrency(v.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="cp-waterfall" role="img" aria-label={`${name} by vendor for ${spanText}`}>
                      {(() => {
                        const sumAbs = vendors.reduce((s, v) => s + Math.abs(v.total), 0) || 1;
                        let run = 0;
                        return vendors.map((v) => {
                          const left = (run / sumAbs) * 100;
                          const width = Math.max(0.6, (Math.abs(v.total) / sumAbs) * 100);
                          run += Math.abs(v.total);
                          return (
                            <div key={v.name} className="cp-fall-row">
                              <span className="cp-fall-name">{v.name}</span>
                              <span className="cp-fall-track">
                                <span className="cp-fall-bar" style={{ left: `${left}%`, width: `${width}%`, background: v.total < 0 ? GREEN : color }} />
                              </span>
                              <span className="cp-fall-amt">{fmtCurrency(v.total)}</span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {!wide && !side && (
          <nav className="cp-rail" aria-label="Category panels">
            {sideTabs.map((t) => (
              <button type="button" key={t.key} data-tip={t.label} aria-label={t.label} onClick={() => setSide(t.key)}>
                <t.Icon size={24} />
              </button>
            ))}
          </nav>
        )}

        {!wide && side && (
          <aside className="cp-side" aria-label={sideTabs.find((t) => t.key === side)!.label}>
            <div className="cp-side-head">
              <div className="cp-side-tabs" role="tablist">
                {sideTabs.map((t) => (
                  <button
                    type="button"
                    role="tab"
                    key={t.key}
                    aria-selected={side === t.key}
                    aria-label={t.label}
                    onClick={() => setSide(t.key)}
                  >
                    <t.Icon size={24} />
                  </button>
                ))}
              </div>
              <button type="button" className="cp-side-close" aria-label="Collapse panel" onClick={() => setSide(null)}>
                <Minimize01 width={16} height={16} />
              </button>
            </div>
            <div className="cp-side-body">
              {side === "details" && (
                <div className="cp-side-card cp-details">
                  <TypeIcon color={iconColor} Icon={Glyph} size={50} glyph={28} />
                  <div className="cp-details-main">
                    <div className="cp-details-conn">{CONNECTION_NAME}</div>
                    <div className="cp-details-title">
                      <b>{name}</b>
                      {code && <span>{code}</span>}
                    </div>
                    {description && <p>{description}</p>}
                  </div>
                  {!dimRoot && (
                    <button
                      type="button"
                      className="cp-details-edit"
                      data-tip={dimension ? `Edit ${dimOne}` : "Edit Category"}
                      aria-label={dimension ? `Edit ${dimOne.toLowerCase()}` : "Edit category"}
                      onClick={onEdit}
                    >
                      <Pencil01 width={16} height={16} />
                    </button>
                  )}
                </div>
              )}
              {side === "comments" && (
                <div className="cp-side-card cp-comments">
                  {comments && comments.length > 0 && (
                    <ul>
                      {comments.map((c) => (
                        <li key={c.id}>
                          <div className="cp-comment-meta">
                            <b>{c.by}</b>
                            <span>
                              {new Date(c.at.endsWith("Z") ? c.at : `${c.at}Z`).toLocaleString("en-US", {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <p>{c.text}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <ThreadPanel
                    kind="category"
                    objectId={categoryKey}
                    objectName={name}
                    link={
                      dimension
                        ? `/@${WORKSPACE_SLUG}/${dimension.kind}/${dimension.id}`
                        : `/@${WORKSPACE_SLUG}/category/${encodeURIComponent(categoryKey)}`
                    }
                    onError={onError}
                  />
                </div>
              )}
              {side === "invite" && (
                <div className="cp-side-card cp-invite">
                  <p>Bring a teammate into Kira so they can look at {name} with you.</p>
                  <button type="button" className="cm-btn-primary" onClick={onInvite}>
                    <UserPlus01 width={18} height={18} /> Add Team Member
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title={`Delete ${bankIds.length + manualIds.length} ${bankIds.length + manualIds.length === 1 ? "transaction" : "transactions"}?`}
          body={`They'll be removed from the books for good.${
            picked.length > bankIds.length + manualIds.length ? " Lines from invoices, bills and opening entries are left alone." : ""
          }`}
          confirmLabel="Delete"
          busy={bulkBusy}
          onCancel={() => setDeleting(false)}
          onConfirm={deleteBulk}
        />
      )}
    </div>
  );
}
