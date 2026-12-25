import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownUp,
  BarChart3,
  List,
  Search,
} from "lucide-react";
import { fmtCents, fmtCurrency, fmtWhole } from "../api";
import { ChartZeroState } from "../components/ChartZeroState";
import { KiraChart, KiraGroupedBarChart, KiraStackedBarChart, STACK_COLORS as KIRA_STACK_COLORS } from "../components/KiraChart";
import { DSvgChevronRightSolid, DSvgFilterFunnel02 } from "../components/KiraPageIcons";
import { SvgFilterFunnel02Solid } from "../components/CategoryIcons";
import { ToggleButtons } from "../components/KiraUI";
import { SkeletonListRows, TimeseriesBarLoadingSkeleton } from "../components/Skeleton";
import { InsightCarousel } from "../components/InsightCarousel";
import { ListViewIcon, WaterfallViewIcon } from "../components/KiraViewIcons";
import { api } from "../api";
import { listCategories } from "../graphql/categories";
import { CategoryAccount, GROUP, glyphFor, groupOf } from "./CategoriesView";
import { Activity, BookOpen01, CurrencyDollar, CurrencyDollarCircle, ArrowCircleDown, ArrowCircleUp, LineHeight, XClose, SearchSm } from "@untitled-ui/icons-react";
import { Period, periodLabel, periodRange } from "../routing";
import { listTransactions, partyActivity, profitAndLoss } from "../graphql/books";

export type Scene = "expenses" | "revenue" | "cogs";
export type Section = "overview" | "categories" | "parties";
type Highlight = "largest" | "growing" | "shrinking";

const STACK_COLORS = KIRA_STACK_COLORS;
// Kira' stacked-series colours on these pages, bottom → top (rv spec §2.2: s0 #009FF9→#00A6FF, s1 #43A9FF→#3FB1FF,
// s2 #15D1F8→#03E0FF, then greens).
const SCENE_SERIES = ["#00a3fc", "#41adff", "#0cd9fc", "#5ee38f", "#4fe0a6"];
const WINDOW_MONTHS = 12;

const monthShort = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString("en-US", { month: "short" });
const monthLong = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const monthFull = (key: string) => new Date(`${key}T00:00:00`).toLocaleDateString("en-US", { month: "long" });
const compactMoney = (v: number) => {
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e6) return `${sign}RM ${(a / 1e6).toFixed(2).replace(/\.?0+$/, "")}ᴍ`;
  if (a >= 1e4) return `${sign}RM ${Math.floor(a / 1e3)}ᴋ`;
  return `${sign}RM ${Math.floor(a).toLocaleString("en-US")}`;
};
const pctLabel = (pct: number | null, ratio: number | null) =>
  pct === null ? "" : pct >= 100 && ratio ? `${ratio.toFixed(1)}X` : pct < 1 ? "Under 1%" : `${pct < 10 ? pct.toFixed(2).replace(/\.?0+$/, "") : Math.round(pct)}%`;
const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);

interface Row {
  id: number | null;
  name: string;
  color?: string | null;
  values: number[];
  current: number;
  prior: number;
  change: number;
  windowTotal: number;
  /** A party's main category (shown under its name in Highlights). */
  category?: string | null;
  /** Every bucket, the one before the window first (Kira' list rows use it). */
  all?: number[];
}

/** A popover drawn above the page (so no card or scroll area clips it), placed like Kira' Radix popover (measured
 * 2026-11-26 on Revenue / Cost of Revenue): below its button (side "bottom", 4px away), centred on it and slid sideways to
 * stay inside the window; flipped above when it does not fit below (when it fits neither way, the side that overflows
 * least). It re-places itself whenever its size changes, so a filter section opening or closing moves it frame by frame
 * (and can flip it), as in Kira. */
const Floating: React.FC<{ anchor: HTMLElement | null; width: number; children: React.ReactNode }> = ({ anchor, width, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!anchor || !el) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const h = el.offsetHeight;
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const gap = 4;
      const below = Math.max(0, r.bottom + gap + h - vh);
      const above = Math.max(0, h + gap - r.top);
      const top = below === 0 || (above > 0 && below <= above) ? r.bottom + gap : r.top - gap - h;
      const left = Math.max(0, Math.min(vw - width, r.left + r.width / 2 - width / 2));
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      el.dataset.side = top > r.top ? "bottom" : "top";
      el.style.visibility = "visible";
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(el);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, width]);
  return createPortal(
    <div
      ref={ref}
      className="hs-pop-portal"
      style={{ position: "fixed", left: 0, top: 0, zIndex: 1200, width, visibility: "hidden", willChange: "transform" }}
    >
      {children}
    </div>,
    document.body
  );
};

/** One of Kira' filter sections (a Radix accordion item's content): opening, it grows from 0 to its height while fading
 * in; closing, it shrinks and fades out, then unmounts — 0.275s ease-out both ways (keyframes on
 * --radix-accordion-content-height, measured 2026-11-26). A section already open when the popover appears does not animate. */
const FilterRegion: React.FC<{ open: boolean; label: string; children: React.ReactNode }> = ({ open, label, children }) => {
  const [present, setPresent] = useState(open);
  const [animate, setAnimate] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (open) setPresent(true);
    setAnimate(true);
  }, [open]);
  useLayoutEffect(() => {
    // As Radix does: pause the animation, measure the content's own height, hand it to the keyframes, restart.
    const el = ref.current;
    if (!el) return;
    const name = el.style.animationName;
    el.style.animationName = "none";
    el.style.setProperty("--hs-acc-h", `${el.getBoundingClientRect().height}px`);
    el.style.animationName = name;
  }, [open, present]);
  useEffect(() => {
    // Should animationend never come (e.g. animations turned off), still unmount once the close would have finished.
    if (open || !present) return;
    const t = window.setTimeout(() => setPresent(false), 400);
    return () => window.clearTimeout(t);
  }, [open, present]);
  if (!present && !open) return null;
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      className={`hs-acc ${animate ? "anim" : ""}`}
      data-state={open ? "open" : "closed"}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && !open) setPresent(false);
      }}
    >
      {children}
    </div>
  );
};

interface Props {
  scene: Scene;
  section: Section;
  period: Period;
  onDrilldown: (accountId: number, label?: string, start?: string, end?: string) => void;
  onOpenParty: (kind: "vendors" | "customers", partyId: number) => void;
  /** Kira: a category row opens that category's page for the same period (a legend item: the selected bucket). */
  onOpenCategoryPage?: (accountId: number, period: Period) => void;
  /** Kira: a customer / vendor row opens that party's page for the same period. */
  onOpenPartyPage?: (kind: "customer" | "vendor", partyId: number, period: Period) => void;
  onInspectTxn: (id: number) => void;
}

export const HomeSceneView: React.FC<Props> = ({
  scene,
  section,
  period,
  onDrilldown,
  onOpenParty,
  onOpenCategoryPage,
  onOpenPartyPage,
  onInspectTxn,
}) => {
  const isExpenses = scene === "expenses" || scene === "cogs";
  const noun = scene === "cogs" ? "Cost of Revenue" : scene === "expenses" ? "Expenses" : "Revenue";
  const partySingular = scene === "cogs" ? "Supplier" : isExpenses ? "Vendor" : "Customer";
  const partyPlural = scene === "cogs" ? "Suppliers" : isExpenses ? "Vendors" : "Customers";

  const [pnl, setPnl] = useState<any>(null);
  const [parties, setParties] = useState<any>(null);
  const [txns, setTxns] = useState<any[]>([]);
  // Transactions per category / party in the window (the list rows' "N TRANSACTIONS").
  const [counts, setCounts] = useState<{ accounts: Record<string, number>; parties: Record<string, number> } | null>(null);
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set());
  // Categories, for the icons in Highlights.
  const [catById, setCatById] = useState<Map<number, CategoryAccount>>(new Map());
  useEffect(() => {
    listCategories().then((a: CategoryAccount[]) => setCatById(new Map((a || []).map((x) => [x.id, x]))), () => undefined);
  }, []);
  const [loading, setLoading] = useState(true);
  const [highlight, setHighlight] = useState<Highlight>("largest");
  const [chartMode, setChartMode] = useState<"breakdown" | "waterfall">("breakdown");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Kira' list card: List (default) or Waterfall.
  const [view, setView] = useState<"list" | "waterfall">("list");
  const [sortBy, setSortBy] = useState<"amount" | "name">(() =>
    new URLSearchParams(window.location.search).get("sort") === "Name" ? "name" : "amount"
  );
  const [sortAsc, setSortAsc] = useState(() => new URLSearchParams(window.location.search).get("direction") === "Ascending");
  const [popover, setPopover] = useState<"filter" | "sort" | null>(null);
  const [filterPart, setFilterPart] = useState<"activity" | "category" | "amount" | null>(null);
  // Kira keeps the list filters in the URL: ?activity=All|Growing|Shrinking (Categories; Active is the default) and
  // ?catId=<category> (party tabs).
  const urlQ = new URLSearchParams(window.location.search);
  const [activity, setActivity] = useState<"All" | "Active" | "Growing" | "Shrinking">(() => {
    const v = urlQ.get("activity");
    return v === "All" || v === "Growing" || v === "Shrinking" ? v : "Active";
  });
  const [catId, setCatId] = useState<number | null>(() => (urlQ.get("catId") && /^\d+$/.test(urlQ.get("catId")!) ? Number(urlQ.get("catId")) : null));
  const setFilterParam = (key: string, value: string | null, apply: () => void) => {
    apply();
    const u = new URL(window.location.href);
    if (value === null) u.searchParams.delete(key);
    else u.searchParams.set(key, value);
    window.history.replaceState(window.history.state, "", u.toString());
  };
  const [catLookup, setCatLookup] = useState("");
  const [amtMin, setAmtMin] = useState<number | null>(null);
  const [amtMax, setAmtMax] = useState<number | null>(null);
  const filterAnchor = useRef<HTMLSpanElement>(null);
  const sortAnchor = useRef<HTMLSpanElement>(null);
  // The popovers close on a click outside them (Kira' behaviour) and on Escape.
  useEffect(() => {
    if (!popover) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.(".hs-pop-anchor, .hs-pop")) setPopover(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPopover(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [popover]);

  // Kira' buckets (rv spec §1.3): a month shows 12 monthly bars, a quarter 10 quarterly, a year 10 yearly; a range
  // (Last 3/12 Months, YTD, Last 10 Years) shows just its own months or years, all of them selected.
  const unit = period.type === "month" ? 1 : period.type === "quarter" ? 3 : 12;
  const isRange = Boolean((period.count || 1) > 1 || period.ytd || period.allTime);
  // Kira' All Time runs from the year of the books' first transaction to the year of their latest one.
  const [booksSpan, setBooksSpan] = useState<{ first: string | null; latest: string | null } | null>(null);
  useEffect(() => {
    if (!period.allTime || booksSpan) return;
    api<{ first: string | null; latest: string | null }>("/api/books-span").then(setBooksSpan, () => setBooksSpan({ first: null, latest: null }));
  }, [period.allTime, booksSpan]);
  const thisYear = new Date().getFullYear();
  const firstYear = booksSpan?.first ? Number(booksSpan.first.slice(0, 4)) : thisYear - 9;
  const lastYear = booksSpan?.latest ? Math.max(Number(booksSpan.latest.slice(0, 4)), firstYear) : thisYear;
  const baseCount = isRange
    ? period.allTime
      ? Math.min(10, Math.max(1, lastYear - firstYear + 1))
      : period.count || 1
    : period.type === "month"
    ? 12
    : 10;
  const span = unit;
  // The window plus one bucket before it, for the first bucket's change.
  const fetchMonths = Math.min(120, (baseCount + 1) * unit);
  const range = periodRange(period);
  const start = range.start;
  // All Time is shown in calendar years (Kira: 2024 … 2030), so its buckets end on December 31.
  const end = period.allTime ? `${lastYear}-12-31` : range.end;
  const [boldLabel, restLabel] = periodLabel(period);
  const label = [boldLabel, restLabel].filter(Boolean).join(" ");

  useEffect(() => {
    let stale = false;
    setLoading(true);
    Promise.all([
      profitAndLoss(`months=${fetchMonths}&end=${end}`),
      partyActivity(`kind=${scene === "cogs" ? "supplier" : isExpenses ? "vendor" : "customer"}&months=${fetchMonths}&end=${end}${catId ? `&category_id=${catId}` : ""}`),
      listTransactions(`start=${start}&end=${end}&limit=500`),
    ])
      .then(([p, a, t]) => {
        if (stale) return;
        setPnl(p);
        setParties(a);
        setTxns(t.items || []);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [isExpenses, fetchMonths, start, end, catId]);

  const monthKeys: string[] = pnl?.keys || [];
  const count = baseCount;
  // Bucket b (0 = the one before the window) covers these months, oldest first.
  const bucketSlices = Array.from({ length: count + 1 }, (_, b) => {
    const endAt = monthKeys.length - (count - b) * unit;
    return [Math.max(0, endAt - unit), Math.max(0, endAt)] as [number, number];
  });
  const toBuckets = (values: number[]) => bucketSlices.map(([a, b]) => sum(values.slice(a, b)));
  // The bucket shown: the clicked one (?highlight=), else the period's own (the last).
  const [hl, setHl] = useState<number | null>(() => {
    const v = new URLSearchParams(window.location.search).get("highlight");
    return v !== null && /^\d+$/.test(v) ? Number(v) : null;
  });
  const [hover, setHover] = useState<number | null>(null);
  const selIdx = hl !== null && hl < count ? hl : count - 1;
  const toRow = (id: number | null, name: string, color: string | null | undefined, values: number[]): Row => {
    const all = toBuckets(values);
    const win = all.slice(1);
    // Kira: the Highlights follow the bucket shown — for a range, its last month.
    const current = win[selIdx] || 0;
    const prior = all[selIdx] || 0;
    return { id, name, color, values: win, current, prior, change: current - prior, windowTotal: sum(win), all };
  };

  const categoryRows: Row[] = useMemo(() => {
    if (!pnl) return [];
    const blocks = scene === "cogs" ? ["cogs"] : isExpenses ? ["cogs", "opex"] : ["revenue"];
    return pnl.blocks
      .filter((b: any) => blocks.includes(b.key))
      .flatMap((b: any) => b.rows)
      .map((r: any) => toRow(r.account_id, r.name, null, r.values));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pnl, scene, isExpenses, span]);

  const partyRows: Row[] = useMemo(
    () => (parties?.rows || []).map((r: any) => ({ ...toRow(r.party_id, r.name, r.color, r.values), category: r.category })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parties, span]
  );

  // A bucket's key is its first month (the chart labels it by the period type: JAN, Q3, 2026).
  const keys: string[] = bucketSlices.slice(1).map(([a]) => monthKeys[a] || "");
  const selectedKeys = keys.slice(-1);
  const windowStart = monthKeys[bucketSlices[1]?.[0] ?? 0] || "";
  useEffect(() => {
    if (!windowStart) return;
    let live = true;
    api<{ accounts: Record<string, number>; parties: Record<string, number> }>(`/api/scene-counts?scene=${scene}&start=${windowStart}&end=${end}`).then(
      (c) => live && setCounts(c),
      () => live && setCounts(null)
    );
    return () => {
      live = false;
    };
  }, [scene, windowStart, end]);

  const overTime = keys.map((key, i) => ({
    key,
    total: sum(categoryRows.map((r) => r.values[i] || 0)),
  }));
  // Each counted category's raw monthly values (for the header's bucket totals).
  const categoryRowsAll: number[][] = useMemo(() => {
    if (!pnl) return [];
    const blocks = scene === "cogs" ? ["cogs"] : isExpenses ? ["cogs", "opex"] : ["revenue"];
    return pnl.blocks.filter((b: any) => blocks.includes(b.key)).flatMap((b: any) => b.rows).map((r: any) => r.values as number[]);
  }, [pnl, scene, isExpenses]);
  // The last day of the bucket that starts at month key k.
  const bucketEnd = (k: string) => {
    const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 + unit, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const Q = (k: string) => Math.floor((Number(k.slice(5, 7)) - 1) / 3) + 1;
  const bucketLabel = (k: string) =>
    !k ? "" : period.type === "quarter" ? `Q${Q(k)} ${k.slice(0, 4)}` : period.type === "year" ? k.slice(0, 4) : monthLong(k);
  const bucketShort = (k: string) =>
    !k ? "" : period.type === "quarter" ? `Q${Q(k)} '${k.slice(2, 4)}` : period.type === "year" ? `'${k.slice(2, 4)}` : `${monthShort(k)} '${k.slice(2, 4)}`;
  const rangeLabel = keys.length
    ? period.type === "year"
      ? `${keys[0].slice(0, 4)} - ${keys[keys.length - 1].slice(0, 4)}`
      : keys[0].slice(0, 4) === keys[keys.length - 1].slice(0, 4)
      ? `${monthFull(keys[0])} - ${monthFull(keys[keys.length - 1])}, ${keys[0].slice(0, 4)}`
      : `${monthLong(keys[0])} - ${monthLong(keys[keys.length - 1])}`
    : label;
  const periodTotal = sum(categoryRows.map((r) => r.current));

  const rank = (rows: Row[]) => {
    if (highlight === "growing") {
      return rows.filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, 5);
    }
    if (highlight === "shrinking") {
      return rows.filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, 5);
    }
    // Kira lists up to 5 by size, including one that fell to $0 this period when there's room.
    return rows.filter((r) => r.current !== 0 || r.prior !== 0).sort((a, b) => b.current - a.current).slice(0, 5);
  };
  const metric = (r: Row) => (highlight === "largest" ? r.current : Math.abs(r.change));
  const metricLabel = (r: Row) => {
    if (highlight === "largest") return fmtWhole(r.current);
    const sign = r.change > 0 ? "+" : "-";
    return `${sign}${fmtWhole(Math.abs(r.change))}`;
  };

  const partyKind: "customer" | "vendor" = scene === "revenue" ? "customer" : "vendor";
  // A bucket as a period of its own (Kira' legend / segment clicks open a single month, quarter or year).
  const bucketPeriod = (k: string): Period => {
    const y = Number(k.slice(0, 4));
    const m = Number(k.slice(5, 7));
    return period.type === "quarter"
      ? { type: "quarter", year: y, value: Math.floor((m - 1) / 3) + 1 }
      : period.type === "year"
      ? { type: "year", year: y, value: y }
      : { type: "month", year: y, value: m };
  };
  const openCategory = (r: Row, p: Period = period) => {
    if (!r.id) return;
    if (onOpenCategoryPage) onOpenCategoryPage(r.id, p);
    else onDrilldown(r.id, `${r.name} (${label})`, start, end);
  };
  const openParty = (r: Row, p: Period = period) => {
    if (!r.id) return;
    if (onOpenPartyPage) onOpenPartyPage(partyKind, r.id, p);
    else onOpenParty(isExpenses ? "vendors" : "customers", r.id);
  };

  // Kira' Highlights cards (measured 2026-11-21): up to 5 rows of 40px; a category shows its icon, a party its
  // initial square and main category; the amount on the right with its change under it (a caret and the amount, or New).
  const PartySquare: React.FC<{ name: string; color?: string | null }> = ({ name, color }) => (
    <span className="hl-party" style={color ? { background: color } : undefined} aria-hidden="true">
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );
  const CatIcon: React.FC<{ id: number | null }> = ({ id }) => {
    const a = id ? catById.get(id) : undefined;
    const Icon = a ? glyphFor({ description: "", ...a } as CategoryAccount) : null;
    return <span className="hl-cat">{Icon ? <Icon width={19} height={19} /> : null}</span>;
  };
  const Change: React.FC<{ r: Row }> = ({ r }) =>
    !r.prior && r.current ? (
      <small className="hl-delta">New</small>
    ) : r.change ? (
      <small className="hl-delta">
        <i className={r.change > 0 ? "up" : "down"} aria-hidden="true" />
        {fmtWhole(Math.abs(r.change))}
      </small>
    ) : null;

  const HighlightCard: React.FC<{ title: string; rows: Row[]; onRow: (r: Row) => void; party?: boolean }> = ({
    title,
    rows,
    onRow,
    party,
  }) => (
    <div className="kd-card hl-card">
      <div className="kd-head">
        <div className="kd-title">{title}</div>
        <div className="kd-sub">{bucketLabel(keys[selIdx] || "") || label}</div>
      </div>
      <div className="kd-body">
        {loading && !pnl ? (
          <SkeletonListRows rows={4} />
        ) : rows.length === 0 ? (
          <div className="hl-empty">No Activity</div>
        ) : (
          <div className="hl-list">
            {rows.map((r) => (
              <button type="button" key={`${r.id}-${r.name}`} className="hl-row" onClick={() => onRow(r)}>
                {party ? <PartySquare name={r.name} color={r.color} /> : <CatIcon id={r.id} />}
                <span className="hl-main">
                  <span className={party ? "hl-name party" : "hl-name"}>{r.name}</span>
                  {party && r.category && r.current !== 0 && <span className="hl-subline">{r.category}</span>}
                </span>
                <span className="hl-amt">
                  <span>{fmtWhole(r.current)}</span>
                  <Change r={r} />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // Only categories this page counts, so interest income stays out of Revenue.
  const countedIds = new Set(categoryRows.map((r) => r.id));
  // Kira: the bucket shown (a range's last month).
  const selFrom = keys[selIdx] || "";
  const selTo = selFrom ? bucketEnd(selFrom) : "";
  const topTxns = txns
    .filter((t) => countedIds.has(t.category?.id))
    .filter((t) => !selFrom || ((t.date || "") >= selFrom && (t.date || "") <= selTo))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 5);
  const maxTxn = Math.abs(topTxns[0]?.amount || 1);

  // Kira' window wording: "August - October, 2026", "December 2025 - November 2026", "Q3 2024 - Q4 2026", "2017 - 2026".
  const windowLabel = (() => {
    const f = keys[0];
    const l = keys[keys.length - 1];
    if (!f || !l) return label;
    if (period.type === "quarter") return `Q${Q(f)} ${f.slice(0, 4)} - Q${Q(l)} ${l.slice(0, 4)}`;
    if (period.type === "year") return `${f.slice(0, 4)} - ${l.slice(0, 4)}`;
    if (f.slice(0, 4) === l.slice(0, 4)) return `${monthFull(f)} - ${monthFull(l)}, ${f.slice(0, 4)}`;
    return `${monthLong(f)} - ${monthLong(l)}`;
  })();

  if (section === "overview") {
    return (
      <div>
        <div className="hs-card">
          {(() => {
            // Kira: the header follows the hovered bar (or the clicked one), with its change on the bucket before;
            // a range shows its total and no change until a bar is hovered.
            const totals = bucketSlices.map(([a, b]) => sum(categoryRowsAll.map((r) => sum(r.slice(a, b)))));
            const at = hover ?? (isRange && hl === null ? null : selIdx);
            const amount = at === null ? sum(totals.slice(1)) : totals[at + 1] || 0;
            const prev = at === null ? null : totals[at] ?? null;
            const goodUp = scene === "revenue";
            const delta = prev ? ((amount - prev) / Math.abs(prev)) * 100 : null;
            const bucketName = (i: number) => bucketLabel(keys[i] || "");
            const sub = at === null ? rangeLabel : bucketName(at);
            const up = (delta || 0) >= 0;
            const good = up === goodUp;
            return (
              <div className="hs-head">
                <div>
                  <div className="hs-title">{noun} Over Time</div>
                  <div className="hs-sub">{sub}</div>
                </div>
                <div className="hs-total-col">
                  <div className="hs-total">{fmtCurrency(amount)}</div>
                  {at !== null && delta !== null && isFinite(delta) && (
                    <div className="hs-delta">
                      <span className={good ? "good" : "bad"}>
                        {up ? "▲" : "▼"}
                        {Math.abs(delta) < 1 ? " Under 1%" : `${Math.round(Math.abs(delta))}%`}
                      </span>{" "}
                      vs {at > 0 ? bucketShort(keys[at - 1]) : bucketShort(monthKeys[bucketSlices[0][0]] || "")}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
          <div className="hs-over-chart">
            {loading && !pnl ? (
              <TimeseriesBarLoadingSkeleton height={249} />
            ) : pnl && overTime.every((m) => !m.total) ? (
              <ChartZeroState variant="bar" height={249} />
            ) : (
              <KiraChart
                keys={keys}
                interval={period.type}
                kind="bar"
                values={overTime.map((m) => m.total)}
                selected={isRange && hl === null ? -1 : selIdx}
                allSelected={isRange && hl === null}
                height={249}
                onHover={setHover}
                onClick={(i) => {
                  const next = hl === i ? null : i;
                  setHl(next);
                  const u = new URL(window.location.href);
                  if (next === null) u.searchParams.delete("highlight");
                  else u.searchParams.set("highlight", String(next));
                  window.history.replaceState(window.history.state, "", u.toString());
                }}
              />
            )}
          </div>
          {/* Kira: Revenue and Expenses only (not Cost of Revenue), and not for All Time. The sentences follow the
              bucket shown (the clicked bar, else the period's own; a range's last month). */}
          {scene !== "cogs" && !period.allTime && keys[selIdx] && (
            <InsightCarousel
              key={`${scene}-${keys[selIdx]}-${period.type}`}
              scene={scene === "revenue" ? "revenue" : "expenses"}
              interval={period.type as "month" | "quarter" | "year"}
              end={bucketEnd(keys[selIdx])}
              onCategory={(id, name) => onDrilldown(id, `${name} (${bucketLabel(keys[selIdx])})`, keys[selIdx], bucketEnd(keys[selIdx]))}
              onParty={(id) => onOpenParty(isExpenses ? "vendors" : "customers", id)}
            />
          )}
        </div>

        <div className="hs-highlights">
          <h2>Highlights</h2>
          <ToggleButtons<Highlight>
            aria-label="Highlight metric"
            value={highlight}
            onChange={setHighlight}
            options={(["largest", "growing", "shrinking"] as Highlight[]).map((h) => ({
              value: h,
              label: h.charAt(0).toUpperCase() + h.slice(1),
            }))}
          />
        </div>

        <div className="hs-three">
          <HighlightCard title="Top Categories" rows={rank(categoryRows)} onRow={openCategory} />
          <HighlightCard title={`Top ${partyPlural}`} rows={rank(partyRows)} onRow={openParty} party />
          {highlight === "largest" && (
          <div className="kd-card hl-card">
            <div className="kd-head">
              <div className="kd-title">Top Transactions</div>
              <div className="kd-sub">{bucketLabel(keys[selIdx] || "") || label}</div>
            </div>
            <div className="kd-body">
              {loading && !pnl ? (
                <SkeletonListRows rows={4} />
              ) : topTxns.length === 0 ? (
                <div className="hl-empty">No Activity</div>
              ) : (
                <div className="hl-list">
                  {topTxns.map((t) => (
                    <button type="button" key={t.id} className="hl-row txn" onClick={() => onInspectTxn(t.id)}>
                      <PartySquare name={t.party?.name || t.description || "?"} color={t.party?.color} />
                      <span className="hl-main">
                        <span className="hl-name">{t.party?.name || t.description}</span>
                        <span className="hl-subline txn">{t.category?.name || ""}</span>
                      </span>
                      <span className="hl-amt txn">{fmtCents(Math.abs(t.amount))}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>
    );
  }

  // Categories and Vendors/Customers share one layout: stacked chart, then a list.
  const isCategories = section === "categories";
  const rows = isCategories ? categoryRows : partyRows;
  const onRow = isCategories ? openCategory : openParty;
  const itemWord = isCategories ? "categories" : partyPlural;
  const chartTitle = `${noun} by ${isCategories ? "Category" : scene === "revenue" ? "Customers" : partySingular}`;

  const inWindow = rows.filter((r) => r.windowTotal !== 0).sort((a, b) => b.windowTotal - a.windowTotal);
  // Kira: the top 5 by window total, no "Everything else".
  const stacked = inWindow.slice(0, 5);
  const others: Row[] = [];
  const stackSeries = [
    ...stacked.map((r, s) => ({
      name: r.name,
      color: SCENE_SERIES[s % SCENE_SERIES.length],
      values: keys.map((_, i) => r.values[i] || 0),
    })),
    ...(others.length
      ? [
          {
            name: "Everything else",
            color: STACK_COLORS[6 % STACK_COLORS.length],
            values: keys.map((_, i) => sum(others.map((r) => r.values[i] || 0))),
          },
        ]
      : []),
  ];

  // Kira' chart subtitle: the range's own name, else the window ("Last 12 months" / "Last 10 quarters" / …).
  const stackSubtitle = period.ytd
    ? "Year to Date"
    : period.allTime
    ? "All Time"
    : isRange
    ? `Last ${count} ${period.type === "quarter" ? "quarters" : period.type === "year" ? "years" : "months"}`
    : period.type === "quarter"
    ? "Last 10 quarters"
    : period.type === "year"
    ? "Last 10 years"
    : "Last 12 months";

  // Kira' list row numbers (worked out from its code and data, 2026-11-21):
  //  - category rows: total = the window plus the bucket before it; change = last bucket − the bucket before the window;
  //  - party rows: total = the window; change = last bucket − the one before it;
  //  - percent = change ÷ (total − change) for income, ÷ (total + change) for spending (Kira inverts spending);
  //  - NEW when the earlier bucket was empty; "--" / STABLE when nothing changed; ≥100% shows as a ratio ("7.0X").
  const metricsOf = (r: Row) => {
    const all = r.all || [0, ...r.values];
    const n = all.length - 1;
    const total = isCategories ? sum(all) : r.windowTotal;
    const before = isCategories ? all[0] || 0 : all[n - 1] || 0;
    const last = all[n] || 0;
    const d = last - before;
    const denom = scene === "revenue" ? total - d : total + d;
    const pct = denom ? (Math.abs(d) / Math.abs(denom)) * 100 : null;
    const ratio = denom ? Math.abs(total) / Math.abs(denom) : null;
    const isNew = !before && !!last;
    const good = d === 0 ? null : (d > 0) === (scene === "revenue");
    return { total, d, pct, ratio, isNew, good };
  };
  const text = query.trim().toLowerCase();
  const allAmounts = inWindow.map((r) => metricsOf(r).total);
  const lo = Math.min(...allAmounts, 0);
  const hi = Math.max(...allAmounts, 0);
  // Kira' Activity: Active = had activity in the window (default), All = every category, Growing / Shrinking =
  // positive / negative change vs the comparison bucket.
  const base = isCategories
    ? activity === "All"
      ? rows
      : activity === "Growing"
      ? inWindow.filter((r) => metricsOf(r).d > 0)
      : activity === "Shrinking"
      ? inWindow.filter((r) => metricsOf(r).d < 0)
      : inWindow
    : inWindow;
  const visible = base
    .filter((r) => !text || r.name.toLowerCase().includes(text))
    .filter((r) => {
      const val = metricsOf(r).total;
      return (amtMin === null || val >= amtMin) && (amtMax === null || val <= amtMax);
    });
  const filterActive = isCategories ? activity !== "Active" : Boolean(catId || amtMin !== null || amtMax !== null);
  // Kira (2026-11-26): on the Categories tab a non-default Activity leaves the funnel outlined, with no Clear in the
  // Filters header, and the funnel gets no fill while the popover is open.
  const filterShown = !isCategories && filterActive;
  const byOrder = (a: { row: Row; total: number }, b: { row: Row; total: number }) => {
    const c = sortBy === "name" ? b.row.name.localeCompare(a.row.name) : b.total - a.total;
    return sortAsc ? -c : c;
  };
  const sortRows = (rs: Row[]) =>
    rs
      .map((row) => ({ row, total: metricsOf(row).total }))
      .sort(byOrder)
      .map((x) => x.row);
  const setSort = (by: "amount" | "name") => {
    const asc = by === sortBy ? !sortAsc : false;
    setSortBy(by);
    setSortAsc(asc);
    const u = new URL(window.location.href);
    if (by === "name") u.searchParams.set("sort", "Name");
    else u.searchParams.delete("sort");
    if (asc) u.searchParams.set("direction", "Ascending");
    else u.searchParams.delete("direction");
    window.history.replaceState(window.history.state, "", u.toString());
  };
  const maxCurrent = Math.max(...visible.map((r) => Math.abs(r.current)), 1);

  type ListNode = { key: string; row: Row; code?: string | null; children: ListNode[]; count: number };
  const listTree: ListNode[] = (() => {
    const cnt = (r: Row, party: boolean) => (party ? counts?.parties : counts?.accounts)?.[String(r.id)] || 0;
    if (!isCategories) return sortRows(visible).map((r) => ({ key: `p${r.id}-${r.name}`, row: r, children: [], count: cnt(r, true) }));
    // Group the categories under their parents (Kira shows the tree; parents sum their children).
    const byId = new Map<number, ListNode>();
    const roots: ListNode[] = [];
    const nodeFor = (id: number, fallback?: Row): ListNode | null => {
      if (byId.has(id)) return byId.get(id)!;
      const a = catById.get(id);
      const row: Row = fallback || {
        id,
        name: a?.name || "",
        values: keys.map(() => 0),
        current: 0,
        prior: 0,
        change: 0,
        windowTotal: 0,
      };
      const n: ListNode = { key: `c${id}`, row: { ...row, values: [...row.values] }, code: (a as any)?.code || null, children: [], count: fallback ? cnt(fallback, false) : 0 };
      byId.set(id, n);
      return n;
    };
    for (const r of visible) {
      if (!r.id) continue;
      nodeFor(r.id, r);
    }
    for (const r of visible) {
      if (!r.id) continue;
      let child = byId.get(r.id)!;
      let parentId = (catById.get(r.id) as any)?.parent_id as number | null | undefined;
      const seen = new Set<number>([r.id]);
      while (parentId && catById.has(parentId) && !seen.has(parentId)) {
        seen.add(parentId);
        const parentExisted = byId.has(parentId);
        const parent = nodeFor(parentId)!;
        if (!parent.children.includes(child)) parent.children.push(child);
        if (parentExisted) break;
        child = parent;
        parentId = (catById.get(parentId) as any)?.parent_id;
      }
    }
    for (const n of byId.values()) {
      const pid = (catById.get(n.row.id!) as any)?.parent_id;
      if ((!pid || !byId.has(pid)) && !roots.includes(n)) roots.push(n);
    }
    // Parents add up their children.
    const total = (n: ListNode): ListNode => {
      n.children.forEach(total);
      if (n.children.length) {
        const own = visible.find((r) => r.id === n.row.id);
        const parts = [...n.children.map((c) => c.row), ...(own ? [own] : [])];
        n.row = {
          ...n.row,
          values: keys.map((_, i) => sum(parts.map((p) => p.values[i] || 0))),
          current: sum(parts.map((p) => p.current)),
          prior: sum(parts.map((p) => p.prior)),
          change: sum(parts.map((p) => p.change)),
          windowTotal: sum(parts.map((p) => p.windowTotal)),
          all: (parts[0]?.all || []).map((_, i) => sum(parts.map((p) => (p.all || [])[i] || 0))),
        };
        n.count = n.children.reduce((t, c) => t + c.count, own ? cnt(own, false) : 0);
      }
      n.children.sort((x, y) => byOrder({ row: x.row, total: metricsOf(x.row).total }, { row: y.row, total: metricsOf(y.row).total }));
      return n;
    };
    return roots.map(total).sort((x, y) => byOrder({ row: x.row, total: metricsOf(x.row).total }, { row: y.row, total: metricsOf(y.row).total }));
  })();
  // Kira' 12-bar trend: an SVG 145×30; each bar 40% of its 145/N slot, the tallest 26px, any non-zero one ≥5px,
  // teal gradient (orange when negative), bottoms on y=28.
  const Spark: React.FC<{ values: number[] }> = ({ values }) => {
    const n = values.length || 1;
    const slot = 145 / n;
    const w = slot * 0.4;
    const max = Math.max(...values.map((v) => Math.abs(v)), 1);
    return (
      <svg className="hs-spark" width="145" height="30" aria-hidden="true">
        <defs>
          <linearGradient id="hs-spark-fill" x1="0%" y1="0%" x2="100%" y2="100%" gradientTransform="rotate(33)">
            <stop offset="0%" stopColor="#89e3e9" />
            <stop offset="100%" stopColor="#aef2d6" />
          </linearGradient>
          <linearGradient id="hs-spark-neg" x1="0%" y1="0%" x2="100%" y2="100%" gradientTransform="rotate(33)">
            <stop offset="0%" stopColor="#fdb9ab" />
            <stop offset="100%" stopColor="#f6dfac" />
          </linearGradient>
        </defs>
        {values.map((v, i) => {
          if (!v) return null;
          const h = Math.max(5, (Math.abs(v) / max) * 26);
          return <rect key={i} x={1 + i * slot} y={28 - h} width={w} height={h} rx={1} fill={v < 0 ? "url(#hs-spark-neg)" : "url(#hs-spark-fill)"} />;
        })}
      </svg>
    );
  };
  const Delta: React.FC<{ r: Row }> = ({ r }) => {
    const m = metricsOf(r);
    return (
      <span className="hs-row-period">
        {m.d ? <b className={m.good === null ? "" : m.good ? "good" : "bad"}>{compactMoney(Math.abs(m.d))}</b> : <b>--</b>}
        <small>
          {m.isNew ? (
            "New"
          ) : !m.d || m.pct === 0 ? (
            "Stable"
          ) : (
            <>
              <i className={m.d > 0 ? "up" : "down"} />
              {pctLabel(m.pct, m.ratio)}
            </>
          )}
        </small>
      </span>
    );
  };
  const Total: React.FC<{ r: Row; count: number }> = ({ r, count }) => (
    <span className="hs-row-total">
      <b>{fmtWhole(metricsOf(r).total)}</b>
      <small>
        {count} {count === 1 ? "transaction" : "transactions"}
      </small>
    </span>
  );
  const Go = () => (
    <svg className="hs-row-go" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
      <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  // Category rows (Kira: cards 65px, radius 8, 0.67px border; children indented 25px).
  const ListRowView: React.FC<{ node: ListNode; depth: number }> = ({ node, depth }) => {
    const r = node.row;
    const open = !collapsedRows.has(node.key);
    const a = r.id ? catById.get(r.id) : undefined;
    const Icon = a ? glyphFor({ description: "", ...a } as CategoryAccount) : null;
    return (
      <>
        <div className={`hs-rowcard ${depth ? "child" : ""}`} style={{ marginLeft: depth * 25 }}>
          {node.children.length > 0 ? (
            <button
              type="button"
              className={`hs-caret ${open ? "" : "closed"}`}
              aria-label={open ? "Collapse" : "Expand"}
              onClick={() =>
                setCollapsedRows((s) => {
                  const n = new Set(s);
                  n.has(node.key) ? n.delete(node.key) : n.add(node.key);
                  return n;
                })
              }
            >
              <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
                <path d="M2 4l3 3 3-3" fill="currentColor" />
              </svg>
            </button>
          ) : (
            <span className="hs-caret-space" />
          )}
          <button type="button" className="hs-rowcard-main" onClick={() => onRow(r)}>
            <span className="hs-row-icon">{Icon ? <Icon width={20} height={20} /> : null}</span>
            <span className="hs-row-name">
              <span>{r.name}</span>
              {node.code && <small>{node.code}</small>}
            </span>
            <Spark values={r.values} />
            <Delta r={r} />
            <Total r={r} count={node.count} />
            <Go />
          </button>
        </div>
        {open && node.children.map((c) => <ListRowView key={c.key} node={c} depth={depth + 1} />)}
      </>
    );
  };
  // Party rows (Kira: full card width, 75px, no border until hover, 30px initial square, no trend).
  const PartyRowView: React.FC<{ node: ListNode }> = ({ node }) => {
    const r = node.row;
    return (
      <button type="button" className="hs-prow" onClick={() => onRow(r)}>
        <span className="hs-prow-sq" style={r.color ? { background: r.color } : undefined}>
          {r.name.charAt(0).toUpperCase()}
        </span>
        <span className="hs-prow-name">{r.name}</span>
        <Delta r={r} />
        <Total r={r} count={node.count} />
        <Go />
      </button>
    );
  };

  const waterfallData = inWindow.slice(0, 8).map((r, i) => ({
    name: r.name,
    value: r.current,
    fill: STACK_COLORS[i % STACK_COLORS.length],
  }));

  return (
    <div>
      <div className="hs-card hs-chart-card">
        <div className="hs-title-block">
          <div className="hs-title">{chartTitle}</div>
          <div className="hs-sub">{stackSubtitle}</div>
        </div>
        {(() => {
          // Kira: the selected bucket on the left; on the right the sum of the charted series in it and its change.
          const at = selIdx;
          const amount = sum(stacked.map((r) => r.values[at] || 0));
          const prevAmt = at > 0 ? sum(stacked.map((r) => r.values[at - 1] || 0)) : sum(stacked.map((r) => r.prior));
          const delta = prevAmt ? ((amount - prevAmt) / Math.abs(prevAmt)) * 100 : null;
          const up = (delta || 0) >= 0;
          const good = up === (scene === "revenue");
          return (
            <div className="hs-stack-head">
              <div className="hs-stack-amt">{fmtCurrency(amount)}</div>
              <div className="hs-stack-row">
                <span>{bucketLabel(keys[at] || "")}</span>
                {delta !== null && isFinite(delta) && (
                  <span className="hs-delta small">
                    <span className={good ? "good" : "bad"}>
                      {up ? "▲" : "▼"}
                      {Math.abs(delta) < 1 ? " Under 1%" : `${Math.round(Math.abs(delta))}%`}
                    </span>{" "}
                    vs {bucketShort(keys[at - 1] || "") || bucketShort(monthKeys[bucketSlices[0][0]] || "")}
                  </span>
                )}
              </div>
            </div>
          );
        })()}
        <div className="hs-stack-chart" style={{ height: "auto", minHeight: 0 }}>
          {loading && !pnl ? (
            <TimeseriesBarLoadingSkeleton height={240} />
          ) : pnl && inWindow.length === 0 ? (
            <ChartZeroState variant={chartMode === "waterfall" ? "bar" : "stack"} label={`No ${itemWord} for past months`} height={268} />
          ) : false ? (
            <KiraGroupedBarChart
              keys={waterfallData.map((d) => d.name)}
              series={[{ name: label, topColor: "#89E3E9", bottomColor: "#AEF2D6", values: waterfallData.map((d) => d.value) }]}
              barColors={waterfallData.map((d) => d.fill)}
              height={268}
              rawLabels
              onClick={(idx) => {
                const target = inWindow[idx];
                if (target) onRow(target);
              }}
            />
          ) : (
            <KiraStackedBarChart
              keys={keys}
              interval={period.type}
              series={stackSeries}
              height={259}
              selected={selIdx}
              onSegmentClick={(i, si) => {
                const r = stacked[si];
                if (!r?.id || !keys[i]) return;
                if (isCategories) openCategory(r, bucketPeriod(keys[i]));
                else openParty(r, bucketPeriod(keys[i]));
              }}
              onLegendClick={(si) => {
                const r = stacked[si];
                if (!r?.id || !keys[selIdx]) return;
                if (isCategories) openCategory(r, bucketPeriod(keys[selIdx]));
                else openParty(r, bucketPeriod(keys[selIdx]));
              }}
            />
          )}
        </div>
      </div>

      <div className="hs-list-card">
        <div className="hs-list-head">
          <div>
            <div className="hs-title">{isCategories ? "Categories" : partyPlural}</div>
            <div className="hs-sub">
              {/* Kira: Categories say where the window is; the party tabs name the period (a range's span, else its bucket). */}
              {isCategories ? `${activity} in ${windowLabel}` : isRange ? windowLabel : bucketLabel(keys[selIdx] || "") || label}
            </div>
          </div>
          <div className="hs-tools">
            {searchOpen && (
              <input
                autoFocus
                className="hs-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
              />
            )}
            <button
              type="button"
              className="hs-tool small"
              title="Search"
              onClick={() => {
                setSearchOpen((v) => !v);
                setQuery("");
              }}
            >
              <Search size={16} strokeWidth={1.7} />
            </button>
            <ToggleButtons<"list" | "waterfall">
              aria-label="List display mode"
              value={view}
              onChange={setView}
              options={[
                { value: "waterfall", icon: <WaterfallViewIcon />, "aria-label": "Waterfall" },
                { value: "list", icon: <ListViewIcon />, "aria-label": "List" },
              ]}
            />
            {/* Kira' Filter popover (264 wide, a Radix popover + single accordion): "Filters" header with ×, then Activity
                (Categories) or Category & Amount (Customers/Vendors/Suppliers). Hovering a section swaps its icon for a round
                chevron that turns 90deg (0.2s ease-in-out) while the section is open; sections open/close animated. */}
            <span className="hs-pop-anchor" ref={filterAnchor}>
              <button
                type="button"
                className={`hs-tool ${filterShown ? "on" : ""}`}
                aria-label="Filter"
                data-tooltip="Filter"
                onClick={() => {
                  setFilterPart(section === "categories" ? "activity" : null);
                  setPopover((p) => (p === "filter" ? null : "filter"));
                }}
              >
                {filterShown ? <SvgFilterFunnel02Solid width={20} height={20} /> : <DSvgFilterFunnel02 size={20} />}
              </button>
              {popover === "filter" && (
                <Floating anchor={filterAnchor.current} width={264}>
                <div className="hs-pop filter" role="dialog" aria-label="Filters">
                  <div className="hs-pop-head">
                    <b>Filters</b>
                    {filterShown && (
                      <button
                        type="button"
                        className="hs-pop-clear"
                        onClick={() => {
                          if (isCategories) setFilterParam("activity", null, () => setActivity("Active"));
                          else {
                            setFilterParam("catId", null, () => setCatId(null));
                            setAmtMin(null);
                            setAmtMax(null);
                          }
                        }}
                      >
                        Clear
                      </button>
                    )}
                    <button type="button" className="hs-pop-x" aria-label="Close" onClick={() => setPopover(null)}>
                      <XClose width={20} height={20} />
                    </button>
                  </div>
                  {isCategories ? (
                    <>
                      {/* Kira' Categories tab: one "Activity" section, open — a single choice drawn as checkboxes. */}
                      <div className="hs-pop-item" data-state={filterPart === "activity" ? "open" : "closed"}>
                      <button
                        type="button"
                        className="hs-pop-row"
                        aria-expanded={filterPart === "activity"}
                        onClick={() => setFilterPart((f) => (f === "activity" ? null : "activity"))}
                      >
                        <span className="hs-pop-ico" aria-hidden="true">
                          <Activity className="hs-ico-main" width={24} height={24} strokeWidth={1.5} />
                          <span className="hs-ico-chev">
                            <DSvgChevronRightSolid size={16} />
                          </span>
                        </span>
                        <b>Activity</b>
                      </button>
                      <FilterRegion open={filterPart === "activity"} label="Activity">
                        <div className="hs-pop-region options">
                          {(["All", "Active", "Growing", "Shrinking"] as const).map((o) => (
                            <label key={o} className="hs-pop-opt">
                              <span>{o}</span>
                              <input type="checkbox" checked={activity === o} onChange={() => setFilterParam("activity", o === "Active" ? null : o, () => setActivity(o))} />
                            </label>
                          ))}
                        </div>
                      </FilterRegion>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="hs-pop-item" data-state={filterPart === "category" ? "open" : "closed"}>
                      <button
                        type="button"
                        className="hs-pop-row"
                        aria-expanded={filterPart === "category"}
                        onClick={() => setFilterPart((f) => (f === "category" ? null : "category"))}
                      >
                        <span className="hs-pop-ico" aria-hidden="true">
                          <BookOpen01 className="hs-ico-main" width={24} height={24} strokeWidth={1.5} />
                          <span className="hs-ico-chev">
                            <DSvgChevronRightSolid size={16} />
                          </span>
                        </span>
                        <b>Category</b>
                      </button>
                      <FilterRegion open={filterPart === "category"} label="Category">
                        {(() => {
                          // Every category this page counts, as a tree, each with how many of the list's parties use it.
                          const used = new Map<string, number>();
                          for (const r of partyRows) if (r.category) used.set(r.category, (used.get(r.category) || 0) + 1);
                          const cats = categoryRows
                            .map((r) => ({ id: r.id as number, name: r.name, a: r.id ? catById.get(r.id) : undefined }))
                            .filter((c) => c.id);
                          const parents = new Map<number, { id: number; name: string; code?: string; kids: typeof cats }>();
                          const roots: { id: number; name: string; code?: string; kids: typeof cats; leaf?: boolean }[] = [];
                          for (const c of cats) {
                            const pid = (c.a as any)?.parent_id as number | undefined;
                            const pa = pid ? catById.get(pid) : undefined;
                            if (pa) {
                              if (!parents.has(pa.id)) {
                                const node = { id: pa.id, name: pa.name, code: (pa as any).code, kids: [] as typeof cats };
                                parents.set(pa.id, node);
                                roots.push(node);
                              }
                              parents.get(pa.id)!.kids.push(c);
                            } else roots.push({ id: c.id, name: c.name, code: (c.a as any)?.code, kids: [], leaf: true });
                          }
                          const q = catLookup.trim().toLowerCase();
                          const show = (n: string) => !q || n.toLowerCase().includes(q);
                          const Row = ({ id, name, code, n, child }: { id: number; name: string; code?: string; n: number; child?: boolean }) => (
                            <label className={`hs-pop-cat ${child ? "child" : ""}`}>
                              <span>
                                <b>{name}</b>
                                {code && <small>{code}</small>}
                              </span>
                              <input type="checkbox" checked={catId === id} onChange={() => setFilterParam("catId", catId === id ? null : String(id), () => setCatId(catId === id ? null : id))} />
                              <i>{n}</i>
                            </label>
                          );
                          // Kira: a Lookup line (underlined, 40 tall) over a list capped at 200px that scrolls; rows 40 tall, 8 apart.
                          return (
                            <div className="hs-pop-region cats">
                              <div className="hs-pop-lookup-wrap">
                                <label className="hs-pop-lookup">
                                  <SearchSm width={16} height={16} strokeWidth={1.5} />
                                  <input value={catLookup} aria-label="Lookup categories" placeholder="Lookup…" onChange={(e) => setCatLookup(e.target.value)} />
                                  {catLookup && (
                                    <button type="button" aria-label="Clear" onClick={() => setCatLookup("")}>
                                      ×
                                    </button>
                                  )}
                                </label>
                              </div>
                              <div className="hs-pop-catlist">
                              <div className="hs-pop-catrows">
                              {roots.map((r) => {
                                const kids = r.kids.filter((k) => show(k.name));
                                if (!show(r.name) && !kids.length) return null;
                                const n = r.leaf ? used.get(r.name) || 0 : r.kids.reduce((t, k) => t + (used.get(k.name) || 0), 0);
                                return (
                                  <React.Fragment key={r.id}>
                                    <Row id={r.id} name={r.name} code={r.code} n={n} />
                                    {kids.map((k) => (
                                      <Row key={k.id} id={k.id} name={k.name} code={(k.a as any)?.code} n={used.get(k.name) || 0} child />
                                    ))}
                                  </React.Fragment>
                                );
                              })}
                              </div>
                              </div>
                            </div>
                          );
                        })()}
                      </FilterRegion>
                      </div>
                      <div className="hs-pop-item" data-state={filterPart === "amount" ? "open" : "closed"}>
                      <button
                        type="button"
                        className="hs-pop-row"
                        aria-expanded={filterPart === "amount"}
                        onClick={() => setFilterPart((f) => (f === "amount" ? null : "amount"))}
                      >
                        <span className="hs-pop-ico" aria-hidden="true">
                          <CurrencyDollar className="hs-ico-main" width={24} height={24} strokeWidth={1.5} />
                          <span className="hs-ico-chev">
                            <DSvgChevronRightSolid size={16} />
                          </span>
                        </span>
                        <b>Amount</b>
                      </button>
                      <FilterRegion open={filterPart === "amount"} label="Amount">
                        <div className="hs-pop-region amount">
                          <div className="hs-pop-minmax">
                            <label>
                              <span>Min</span>
                              <input
                                inputMode="decimal"
                                aria-label="Minimum amount"
                                placeholder={fmtCents(lo)}
                                value={amtMin ?? ""}
                                onChange={(e) => setAmtMin(e.target.value === "" ? null : Number(e.target.value.replace(/[^0-9.-]/g, "")))}
                              />
                            </label>
                            <i />
                            <label>
                              <span>Max</span>
                              <input
                                inputMode="decimal"
                                aria-label="Maximum amount"
                                placeholder={fmtCents(hi)}
                                value={amtMax ?? ""}
                                onChange={(e) => setAmtMax(e.target.value === "" ? null : Number(e.target.value.replace(/[^0-9.-]/g, "")))}
                              />
                            </label>
                          </div>
                          <div
                            className="hs-pop-slider"
                            style={
                              {
                                "--lo": hi > lo ? ((amtMin ?? lo) - lo) / (hi - lo) : 0,
                                "--hi": hi > lo ? ((amtMax ?? hi) - lo) / (hi - lo) : 1,
                              } as React.CSSProperties
                            }
                          >
                            <input type="range" aria-label="Minimum" min={lo} max={hi} step="any" value={amtMin ?? lo} onChange={(e) => setAmtMin(Math.min(Number(e.target.value), amtMax ?? hi))} />
                            <input type="range" aria-label="Maximum" min={lo} max={hi} step="any" value={amtMax ?? hi} onChange={(e) => setAmtMax(Math.max(Number(e.target.value), amtMin ?? lo))} />
                          </div>
                        </div>
                      </FilterRegion>
                      </div>
                    </>
                  )}
                </div></Floating>
              )}
            </span>
            {/* Kira' Sort popover (240 wide): "Sort By" with Amount and Name pills; the chosen one is outlined with an arrow,
                and choosing it again flips the direction (kept in the URL: ?sort=Name&direction=Ascending). */}
            <span className="hs-pop-anchor" ref={sortAnchor}>
              <button
                type="button"
                className={`hs-tool ${popover === "sort" ? "on" : ""}`}
                aria-label="Sort"
                data-tooltip="Sort"
                onClick={() => setPopover((p) => (p === "sort" ? null : "sort"))}
              >
                <ArrowDownUp size={20} strokeWidth={1.5} />
              </button>
              {popover === "sort" && (
                <Floating anchor={sortAnchor.current} width={240}>
                <div className="hs-pop sort" role="dialog" aria-label="Sort By">
                  <div className="hs-pop-head">
                    <b>Sort By</b>
                    <button type="button" aria-label="Close" onClick={() => setPopover(null)}>
                      <XClose width={20} height={20} />
                    </button>
                  </div>
                  <div className="hs-pop-sorts">
                    {(["amount", "name"] as const).map((k) => (
                      <button type="button" key={k} className={`hs-sort-pill ${sortBy === k ? "on" : ""}`} onClick={() => setSort(k)}>
                        {k === "amount" ? <CurrencyDollarCircle width={20} height={20} /> : <LineHeight width={20} height={20} />}
                        <span>{k === "amount" ? "Amount" : "Name"}</span>
                        {sortBy === k && (sortAsc ? <ArrowCircleUp width={20} height={20} /> : <ArrowCircleDown width={20} height={20} />)}
                      </button>
                    ))}
                  </div>
                </div></Floating>
              )}
            </span>
          </div>
        </div>

        <div className="hs-list-body">
          {loading && !pnl ? (
            <SkeletonListRows rows={5} />
          ) : visible.length === 0 ? (
            <ChartZeroState variant="list" label={`No ${itemWord} for ${windowLabel}`} height={210} />
          ) : view === "list" ? (
            // Kira' list rows: a tree of categories (parents with a caret, children indented on a guide line) or the
            // parties; each row a card with icon, name and number, a 12-bar trend, the period amount and its change, and
            // the window total with its transaction count.
            isCategories ? (
              <div className="hs-rows">
                {listTree.map((n) => (
                  <ListRowView key={n.key} node={n} depth={0} />
                ))}
              </div>
            ) : (
              <div className="hs-prows">
                {listTree.map((n) => (
                  <PartyRowView key={n.key} node={n} />
                ))}
              </div>
            )
          ) : (
            // Kira' Waterfall (measured 2026-11-21): rows 83px apart; a 30px round icon in the category's colour with a
            // white glyph; the name wrapped at ~112px; a 15px floating bar on a track from x=365 to x=1145 of the card,
            // each starting where the last ended, joined by a dotted connector; the amount (compact) over "N TRANSACTIONS".
            (() => {
              const items = sortRows(visible).filter((r) => metricsOf(r).total !== 0);
              const total = items.reduce((t, r) => t + Math.abs(metricsOf(r).total), 0) || 1;
              let run = 0;
              return (
                <div className="hs-waterfall">
                  {items.map((r, i) => {
                    const m = metricsOf(r);
                    const w = (Math.abs(m.total) / total) * 100;
                    const left = (run / total) * 100;
                    run += Math.abs(m.total);
                    const a = r.id ? catById.get(r.id) : undefined;
                    const Icon = isCategories && a ? glyphFor({ description: "", ...a } as CategoryAccount) : null;
                    const bg = isCategories && a ? GROUP[groupOf({ description: "", ...a } as CategoryAccount)]?.color : r.color || undefined;
                    const n = (isCategories ? counts?.accounts : counts?.parties)?.[String(r.id)] || 0;
                    return (
                      <button type="button" key={`${r.id}-${r.name}`} className="hs-wf-row" onClick={() => onRow(r)}>
                        <span className="hs-wf-icon" style={bg ? { background: bg } : undefined}>
                          {Icon ? <Icon width={16} height={16} /> : r.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="hs-wf-name">{r.name}</span>
                        <span className="hs-wf-track">
                          {i > 0 && <i className="hs-wf-link" style={{ left: `${left}%` }} />}
                          <b className={m.total < 0 ? "neg" : ""} style={{ left: `${left}%`, width: `${w}%` }} />
                        </span>
                        <span className="hs-wf-amt">
                          <b>{compactMoney(m.total)}</b>
                          <small>
                            {n} {n === 1 ? "transaction" : "transactions"}
                          </small>
                        </span>
                        <svg className="hs-wf-go" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
                          <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    );
                  })}
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
};
