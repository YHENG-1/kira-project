// Customers / Vendors → Activity, rebuilt from Kira' PartiesApplication + CloseTimeline chunks (read 2026-11-26):
// the period band (period type menu + transaction timeline, or the ‹ 📅 range › stepper for ranges), the
// "Last 12 Months" bar sparkline with its tooltip, and the transactions table that opens under a customer.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, fmtCents, getCurrentLegalEntity } from "../api";
import { DateRangePopover, type DraftInterval } from "../components/DateRangePopover";
import { KiraCheckbox } from "../components/KiraUI";
import { DSvgBookEdit, DSvgChevronDown, DSvgChevronDownSolid, DSvgLock01 } from "../components/KiraPageIcons";
import { listTransactions } from "../graphql/books";
import { Picker, type PickOption } from "./CategoriesView";
import { currentPeriod, Period, periodRange, PeriodType, stepPeriod } from "../routing";
import "./parties-activity.css";

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/* Kira SVGs (svg[data-name]) recoloured to currentColor. */
export const SvgArchive = ({ size = 14 }: { size?: number }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} fill="none" viewBox="0 0 24 24" data-name="SvgArchive" aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 7.997a2.3 2.3 0 0 1-.39-.035A2 2 0 0 1 2.038 6.39C2 6.197 2 5.965 2 5.5s0-.697.038-.89A2 2 0 0 1 3.61 3.038C3.803 3 4.035 3 4.5 3h15c.465 0 .697 0 .89.038a2 2 0 0 1 1.572 1.572c.038.193.038.425.038.89s0 .697-.038.89a2 2 0 0 1-1.572 1.572c-.107.02-.226.03-.39.035M10 13h4M4 8h16v8.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 21 16.88 21 15.2 21H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 18.72 4 17.88 4 16.2z"
    />
  </svg>
);

const SvgChevronLeft = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" data-name="SvgChevronLeft" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" />
  </svg>
);
const SvgChevronRight = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" data-name="SvgChevronRight" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
  </svg>
);
const SvgCalendar = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" data-name="SvgCalendar" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 10H3m13-8v4M8 2v4m-.2 16h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 19.72 21 18.88 21 17.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 6.28 3 7.12 3 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 22 6.12 22 7.8 22" />
  </svg>
);
const SvgArrowDown = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="none" viewBox="0 0 24 24" data-name="SvgArrowDown" aria-hidden="true" className={className}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m0 0 7-7m-7 7-7-7" />
  </svg>
);

/* ------------------------------------------------------------------ period helpers */

/** A single month / quarter / year (no range): Kira shows the transaction timeline. */
export function isTimelinePeriod(p: Period): boolean {
  return !p.allTime && !p.startDay && !p.ytd && (p.count || 1) === 1;
}

const TYPE_LABEL: Record<PeriodType, string> = { month: "Monthly", quarter: "Quarterly", year: "Yearly" };
const DRAFT_LABEL: Record<DraftInterval, string> = { day: "Daily", month: "Monthly", quarter: "Quarterly", year: "Yearly" };

/** Kira' legal-entity metadata (first / latest transaction of the books) bounds the timeline and the Custom panel. */
const booksSpan = new Map<string, Promise<{ first: string | null; latest: string | null }>>();
function useBooksSpan() {
  const [span, setSpan] = useState<{ first: string | null; latest: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    const key = String(getCurrentLegalEntity() || "");
    if (!booksSpan.has(key)) booksSpan.set(key, api<any>("/api/books-span").catch(() => ({ first: null, latest: null })));
    booksSpan.get(key)!.then((v) => live && setSpan(v));
    return () => {
      live = false;
    };
  }, []);
  return span;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function periodOfDate(isoDate: string, type: PeriodType): Period {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  if (type === "month") return { type, year: y, value: m };
  if (type === "quarter") return { type, year: y, value: Math.ceil(m / 3) };
  return { type, year: y, value: y };
}

function indexOf(p: Period): number {
  if (p.type === "year") return p.year;
  return p.year * (p.type === "month" ? 12 : 4) + (p.value - 1);
}

function single(p: Period): Period {
  return { type: p.type, year: p.year, value: p.value };
}

/** Kira' displayNameFromIntervalOrigin: "November 2026", "Q4 2026", "2026", "Q3 - Q4 2026", "August - October, 2026". */
export function periodDisplayName(p: Period): string {
  if (p.allTime) return "All Time";
  if (p.startDay && p.endDay) {
    const f = (d: string) => `${SHORT_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
    return p.startDay === p.endDay ? f(p.startDay) : `${f(p.startDay)} - ${f(p.endDay)}`;
  }
  const cnt = p.count && p.count > 1 ? p.count : 1;
  const one = (q: Period) => (q.type === "month" ? LONG_MONTHS[q.value - 1] : q.type === "quarter" ? `Q${q.value}` : String(q.year));
  if (cnt === 1) return p.type === "year" ? String(p.year) : `${one(p)} ${p.year}`;
  const start = stepPeriod(single(p), -(cnt - 1));
  if (p.type === "year") return `${start.year} - ${p.year}`;
  if (p.type === "month") {
    return start.year === p.year
      ? `${one(start)} - ${one(p)}, ${p.year}`
      : `${one(start)} ${start.year} - ${one(p)} ${p.year}`;
  }
  return start.year === p.year ? `${one(start)} - ${one(p)} ${p.year}` : `${one(start)} ${start.year} - ${one(p)} ${p.year}`;
}

/** The stepper label: <b>Aug</b> to <b>Oct</b> 2026, <b>Q4</b> 2026, … */
function stepperLabel(p: Period): React.ReactNode {
  if (p.allTime) return <b>All Time</b>;
  if (p.startDay && p.endDay) {
    const f = (d: string) => `${SHORT_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
    const sameYear = p.startDay.slice(0, 4) === p.endDay.slice(0, 4);
    if (p.startDay === p.endDay) return (<><b>{f(p.startDay)}</b> {p.startDay.slice(0, 4)}</>);
    return (
      <>
        <b>{f(p.startDay)}</b>
        {sameYear ? "" : `, ${p.startDay.slice(0, 4)}`} to <b>{f(p.endDay)}</b> {p.endDay.slice(0, 4)}
      </>
    );
  }
  const part = (q: Period) => (q.type === "month" ? SHORT_MONTHS[q.value - 1] : q.type === "quarter" ? `Q${q.value}` : String(q.year));
  const cnt = p.count && p.count > 1 ? p.count : 1;
  if (cnt === 1) return p.type === "year" ? <b>{p.year}</b> : (<><b>{part(p)}</b> {p.year}</>);
  const start = stepPeriod(single(p), -(cnt - 1));
  if (p.type === "year") return (<><b>{start.year}</b> to <b>{p.year}</b></>);
  const same = start.year === p.year;
  return (
    <>
      <b>{part(start)}</b>
      {same ? "" : ` ${start.year}`} to <b>{part(p)}</b> {p.year}
    </>
  );
}

/** Pill label: "Nov 2026", "Q4 2026", "2026". */
function pillLabel(p: Period): string {
  if (p.type === "month") return `${SHORT_MONTHS[p.value - 1]} ${p.year}`;
  if (p.type === "quarter") return `Q${p.value} ${p.year}`;
  return String(p.year);
}

function monthsOf(p: Period): string[] {
  const { start, end } = periodRange(p);
  const out: string[] = [];
  let y = Number(start.slice(0, 4));
  let m = Number(start.slice(5, 7));
  while (`${y}-${String(m).padStart(2, "0")}` <= end.slice(0, 7)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ period band */

const PERIOD_WIDTH = 140; // Kira passes periodWidth 140 to the parties timeline
const GAP = 8;
const NAV = 26; // "Show earlier/later periods" buttons
const VIEWPORT_PAD = 4;

export const ActivityPeriodBand: React.FC<{
  period: Period;
  onChange: (p: Period) => void;
  monthCounts: Record<string, number> | null;
  firstDate: string | null;
  lastDate: string | null;
  lockedMonths: Set<string>;
  label: string;
}> = ({ period, onChange, monthCounts, firstDate: partyFirst, lastDate: partyLast, lockedMonths, label }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [draft, setDraft] = useState<DraftInterval | null>(null);
  const onDraft = useCallback((d: DraftInterval | null) => setDraft(d), []);
  const span = useBooksSpan();
  const firstDate = span?.first || partyFirst;
  const lastDate = span?.latest && partyLast ? (span.latest > partyLast ? span.latest : partyLast) : span?.latest || partyLast;
  const typeRef = useRef<HTMLButtonElement>(null);
  const dateRef = useRef<HTMLButtonElement>(null);
  const timeline = isTimelinePeriod(period);
  const today = iso(new Date());

  // The last navigable period: today's, or the latest transaction's when that is later (future-dated activity).
  const maxNav = useMemo(() => {
    const t = currentPeriod(period.type);
    if (lastDate && lastDate > today) {
      const l = periodOfDate(lastDate, period.type);
      return indexOf(l) > indexOf(t) ? l : t;
    }
    return t;
  }, [period.type, lastDate, today]);
  const maxNavEnd = periodRange(maxNav).end;

  const stepTo = (delta: number): Period | null => {
    if (period.allTime) return null;
    if (period.startDay && period.endDay) {
      const s = new Date(`${period.startDay}T00:00:00`);
      const e = new Date(`${period.endDay}T00:00:00`);
      const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
      s.setDate(s.getDate() + delta * days);
      e.setDate(e.getDate() + delta * days);
      return { type: "month", year: e.getFullYear(), value: e.getMonth() + 1, startDay: iso(s), endDay: iso(e) };
    }
    const next = stepPeriod({ type: period.type, year: period.year, value: period.value, ...(period.count ? { count: period.count } : {}) }, delta);
    return next;
  };
  const prev = stepTo(-1);
  const next = stepTo(1);
  const nextAllowed = Boolean(next && periodRange(next).start <= maxNavEnd);

  return (
    <div className="pa-period-band">
      {timeline ? (
        <div className="pa-close-nav">
          <div className="pa-type-wrap">
            <button
              ref={typeRef}
              type="button"
              className="pa-type-btn"
              aria-label="Period Selector"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="pa-type-label">
                <b>{draft ? DRAFT_LABEL[draft] : TYPE_LABEL[period.type]}</b>
              </span>
              <DSvgChevronDown size={20} />
            </button>
          </div>
          <Timeline
            period={period}
            onChange={onChange}
            monthCounts={monthCounts}
            firstDate={firstDate}
            maxNav={maxNav}
            lockedMonths={lockedMonths}
          />
        </div>
      ) : (
        <div className="kira-stepper pa-stepper" role="navigation" aria-label={`${label} activity period`}>
          <button
            type="button"
            className={`kira-step prev ${prev ? "" : "disabled"}`}
            aria-label="Previous period"
            disabled={!prev}
            onClick={() => prev && onChange(prev)}
          >
            <SvgChevronLeft />
          </button>
          <button ref={dateRef} type="button" className="kira-date pa-date" aria-label="Period Selector" onClick={() => setMenuOpen((v) => !v)}>
            <SvgCalendar />
            <span className="kira-date-label">{stepperLabel(period)}</span>
          </button>
          <button
            type="button"
            className={`kira-step next ${nextAllowed ? "" : "disabled"}`}
            aria-label="Next period"
            disabled={!nextAllowed}
            onClick={() => next && nextAllowed && onChange(next)}
          >
            <SvgChevronRight />
          </button>
        </div>
      )}
      {menuOpen && (
        <DateRangePopover
          period={period}
          anchorRef={timeline ? typeRef : dateRef}
          allowRange
          firstDate={firstDate}
          onDraftInterval={timeline ? onDraft : undefined}
          onSelect={(p) => onChange(p)}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
  );
};

/** Kira' PeriodTimeline: every period from the first transaction to the last navigable one, as 140px pills that
 * slide (180ms ease-out) as the window moves; the arrows move the window, a pill picks the period. */
const Timeline: React.FC<{
  period: Period;
  onChange: (p: Period) => void;
  monthCounts: Record<string, number> | null;
  firstDate: string | null;
  maxNav: Period;
  lockedMonths: Set<string>;
}> = ({ period, onChange, monthCounts, firstDate, maxNav, lockedMonths }) => {
  const active = single(period);
  const type = period.type;
  const activeEnd = periodRange(active).end;
  // includeActiveBeforeFirstTransaction: a period before the first transaction starts the list 12 periods back.
  const firstForList = firstDate && firstDate <= activeEnd ? firstDate : null;
  const startP = firstForList ? periodOfDate(firstForList, type) : stepPeriod(active, -12);
  const endP = indexOf(active) > indexOf(maxNav) ? active : maxNav;

  const periods = useMemo(() => {
    const out: Period[] = [];
    let p = startP;
    let guard = 0;
    while (indexOf(p) <= indexOf(endP) && guard < 600) {
      out.push(p);
      p = stepPeriod(p, 1);
      guard += 1;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexOf(startP), indexOf(endP), type]);

  const activeIdx = periods.findIndex((p) => indexOf(p) === indexOf(active));
  const measureRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const sync = () => setWidth(el.getBoundingClientRect().width);
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    window.addEventListener("resize", sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);
  const visible = width ? Math.max(1, Math.floor((width - NAV + GAP) / (PERIOD_WIDTH + GAP))) : 4;
  const maxOffset = Math.max(0, periods.length - visible);
  const clamp = (v: number) => Math.min(Math.max(v, 0), maxOffset);
  const centred = useCallback(
    (cur: number) => (periods.length <= visible ? 0 : clamp(activeIdx < 0 ? cur : activeIdx - Math.floor(visible / 2))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [periods.length, visible, activeIdx, maxOffset]
  );
  const contextKey = `${activeIdx}:${periods.length}:${visible}`;
  const [win, setWin] = useState<{ key: string; offset: number }>(() => ({ key: contextKey, offset: centred(0) }));
  const offset = win.key === contextKey ? clamp(win.offset) : centred(win.offset);
  useEffect(() => {
    if (win.key !== contextKey) setWin({ key: contextKey, offset: centred(win.offset) });
  }, [contextKey, centred, win]);
  // The slide only animates once the strip has been laid out.
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (!width) return;
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, [width]);

  const viewportWidth = Math.min(visible, periods.length || visible) * PERIOD_WIDTH + Math.max(0, Math.min(visible, periods.length || visible) - 1) * GAP + VIEWPORT_PAD;
  const translateX = offset * -(PERIOD_WIDTH + GAP);
  const maxNavEnd = periodRange(maxNav).end;

  return (
    <div className="pa-timeline">
      <button
        type="button"
        className="pa-tl-nav"
        aria-label="Show earlier periods"
        disabled={offset === 0}
        onClick={() => setWin({ key: contextKey, offset: clamp(offset - 1) })}
      >
        <DSvgChevronDown size={20} className="pa-tl-chev left" />
      </button>
      <div className="pa-tl-measure" ref={measureRef}>
        <div className="pa-tl-viewport" style={{ width: viewportWidth }}>
          <div
            className="pa-tl-strip"
            style={{ transform: `translateX(${translateX}px)`, transition: animate ? "transform 180ms ease-out" : "none" }}
          >
            {periods.map((p, i) => {
              const r = periodRange(p);
              const months = monthsOf(p);
              const isActive = i === activeIdx;
              const closed = months.length > 0 && months.every((m) => lockedMonths.has(m));
              const loaded = monthCounts !== null;
              const count = months.reduce((s, m) => s + (monthCounts?.[m] || 0), 0);
              // Kira greys out (opacity .5) periods that end before the first transaction or start after the last
              // navigable period.
              const disabled = Boolean((firstDate && firstDate > r.end) || r.start > maxNavEnd);
              const inView = i >= offset && i < offset + visible;
              const status = closed ? "Locked period" : loaded ? `${count} ${count === 1 ? "transaction" : "transactions"}` : "loading transactions";
              return (
                <button
                  key={`${p.year}-${p.value}`}
                  type="button"
                  className={`pa-pill ${isActive ? "active" : ""} ${closed ? "closed" : ""} ${disabled ? "disabled" : ""}`}
                  aria-label={`${pillLabel(p)} ${status}`}
                  aria-disabled={disabled || undefined}
                  aria-hidden={!inView || undefined}
                  tabIndex={disabled || !inView ? -1 : undefined}
                  onClick={() => !disabled && !isActive && onChange(p)}
                >
                  <span className="pa-pill-label">{pillLabel(p)}</span>
                  <span className="pa-pill-status">
                    {closed ? (
                      <DSvgLock01 size={16} className="pa-pill-lock" />
                    ) : (
                      <span className="pa-pill-count">
                        <DSvgBookEdit size={16} />
                        <span>{loaded ? (count > 99 ? "99+" : count) : ""}</span>
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          className="pa-tl-nav"
          aria-label="Show later periods"
          disabled={offset >= maxOffset}
          onClick={() => setWin({ key: contextKey, offset: clamp(offset + 1) })}
        >
          <DSvgChevronDown size={20} className="pa-tl-chev right" />
        </button>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ Last 12 Months */

const CHART_W = 200;
const MONTH_W = CHART_W / 12;

export interface TrendPoint {
  key: string; // YYYY-MM
  amount: number;
  count: number;
}

function monthTick(key: string): string {
  return `${SHORT_MONTHS[Number(key.slice(5, 7)) - 1]} ’${key.slice(2, 4)}`;
}

/** Kira' activity sparkline (Rs): 12 monthly bars (6px, rx 1) around a zero axis with a tick per month, refunds
 * below the axis in blue; the tooltip under the chart shows the hovered month's amount and name. */
export const PartyTrend: React.FC<{ trend: TrendPoint[] | null | undefined; name: string }> = ({ trend, name }) => {
  const [hover, setHover] = useState(11);
  if (!trend || trend.length !== 12) {
    return <span aria-label="Activity history unavailable">—</span>;
  }
  const amounts = trend.map((t) => t.amount);
  const g = Math.max(0, ...amounts);
  const range = g - Math.min(0, ...amounts) || 1;
  const axis = 5 + (g / range) * 30;
  const h = trend[Math.min(Math.max(hover, 0), 11)];
  const label = (k: string) => `${SHORT_MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const aria = trend.map((t) => `${label(t.key)}: ${fmtCents(t.amount)} (${t.count ? (t.amount < 0 ? "Net refund" : "Net activity") : "No activity"})`).join(", ");
  const onKey = (e: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    setHover((v) => (e.key === "Home" ? 0 : e.key === "End" ? 11 : Math.max(0, Math.min(11, v + (e.key === "ArrowLeft" ? -1 : 1)))));
  };
  return (
    <div className="pa-trend" onKeyDown={onKey}>
      <button
        type="button"
        aria-label={`Show monthly activity for ${name}`}
        data-tip={fmtCents(h.amount)}
        data-tip-sub={label(h.key)}
        onClick={(e) => e.stopPropagation()}
      >
        <svg viewBox={`0 0 ${CHART_W} 48`} role="img" aria-label={`Activity for the last 12 months: ${aria}`}>
          <line className="axis" x1={0} x2={CHART_W} y1={axis} y2={axis} />
          {trend.map((t, i) => {
            const cx = MONTH_W * (i + 0.5);
            const bh = Math.max((Math.abs(t.amount) / range) * 30, 1);
            return (
              <g key={t.key} onPointerEnter={() => setHover(i)}>
                <line className="axis" x1={cx} x2={cx} y1={axis - 2} y2={axis + 2} />
                {t.amount !== 0 && (
                  <rect className={t.amount < 0 ? "refund" : "spending"} x={cx - 3} y={t.amount < 0 ? axis : axis - bh} width={6} height={bh} rx={1} />
                )}
                <rect className="month-target" x={cx - MONTH_W / 2} y={3} width={MONTH_W} height={36} />
              </g>
            );
          })}
          <text x={0} y={47}>
            {monthTick(trend[0].key)}
          </text>
          <text x={CHART_W} y={47} textAnchor="end">
            {monthTick(trend[11].key)}
          </text>
        </svg>
      </button>
    </div>
  );
};

/* ------------------------------------------------------------------ disclosure + expanded transactions */

export const DisclosureButton: React.FC<{ expanded: boolean; label: string; controls: string; onClick: (e: React.MouseEvent) => void }> = ({
  expanded,
  label,
  controls,
  onClick,
}) => (
  <button type="button" className="pa-disclosure" aria-expanded={expanded} aria-controls={controls} aria-label={label} onClick={onClick}>
    <DSvgChevronDownSolid size={16} />
  </button>
);

type TxnSort = { column: "date" | "category" | "amount"; direction: "ascending" | "descending" };

/** What Edit mode needs to turn a row's Party and Category (or Department / Location) into pickers. */
export interface TxnEditing {
  /** The dimension the last column shows in Edit mode (Kira' transactionDimensionColumn). */
  column: "category" | "department" | "location";
  /** Kira' "Choose transaction columns" menu, shown in place of the Category heading. */
  columnSwitch: React.ReactNode;
  partyOptions: PickOption[];
  categoryOptions: PickOption[];
  departmentOptions: PickOption[];
  locationOptions: PickOption[];
  onEdit: (id: number, change: { party?: string; accountId?: number; department?: number | null; location?: number | null }) => void;
}

const NO_PARTY = "No Party";
const stopClick = (e: React.MouseEvent) => e.stopPropagation();
/** A row picker keeps its click to itself and brings its opened list into view inside the scrolling table. */
const revealPick = (e: React.MouseEvent<HTMLDivElement>) => {
  e.stopPropagation();
  const host = e.currentTarget;
  window.requestAnimationFrame(() => (host.querySelector(".cm-pick-list") as HTMLElement | null)?.scrollIntoView({ block: "nearest" }));
};

/** The transactions table under an expanded party (Kira' Ma in a 0fr→1fr grid row). In Edit mode a 48px selection
 * column opens (.2s ease-out) and each row's tick box slides in from 8px to the left while it fades in; the Party and
 * Category cells become pickers (40px boxes, #d6dbe5 border, 8px radius) until a row is ticked, when they go back to
 * text and the bulk bar takes over (Kira' allowInlineUpdates: false while bulk selecting). */
export const PartyTransactions: React.FC<{
  partyId: number;
  partyName: string;
  start: string;
  end: string;
  expanded: boolean;
  editing: boolean;
  selected: Set<number>;
  onSelect: (ids: number[], on: boolean) => void;
  onOpenTransaction: (id: number) => void;
  /** Edit mode's pickers; left out when the person can't edit. */
  edit?: TxnEditing;
  /** Changing it reloads the rows (after an edit). */
  reloadKey?: number;
  /** The loaded rows, so the bulk bar can total and describe the ticked ones. */
  onLoaded?: (partyId: number, txns: any[]) => void;
}> = ({ partyId, partyName, start, end, expanded, editing, selected, onSelect, onOpenTransaction, edit, reloadKey = 0, onLoaded }) => {
  const [txns, setTxns] = useState<any[] | null>(null);
  const [sort, setSort] = useState<TxnSort>({ column: "date", direction: "descending" });
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (expanded) setRequested(true);
  }, [expanded]);
  useEffect(() => {
    setTxns(null);
  }, [partyId, start, end, reloadKey]);
  useEffect(() => {
    if (!requested || txns !== null) return;
    let live = true;
    listTransactions(`party_id=${partyId}&start=${start}&end=${end}&limit=500`).then(
      (p: any) => {
        if (!live) return;
        const items = p?.items || [];
        setTxns(items);
        onLoaded?.(partyId, items);
      },
      () => live && setTxns([])
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, txns, partyId, start, end]);

  const rows = useMemo(() => {
    const list = [...(txns || [])];
    const dir = sort.direction === "ascending" ? 1 : -1;
    list.sort((a, b) => {
      let c = 0;
      if (sort.column === "date") c = String(a.date).localeCompare(String(b.date)) || a.id - b.id;
      else if (sort.column === "amount") c = (a.amount || 0) - (b.amount || 0);
      else c = String(a.category?.name || "Uncategorized").localeCompare(String(b.category?.name || "Uncategorized"));
      return c * dir;
    });
    return list;
  }, [txns, sort]);

  const ids = rows.map((t) => t.id as number);
  const picked = ids.filter((id) => selected.has(id));
  const all = ids.length > 0 && picked.length === ids.length;
  // Kira: the row pickers show in Edit mode while nothing anywhere is ticked.
  const inline = Boolean(editing && edit && selected.size === 0);
  const dimension = editing && edit ? edit.column : "category";
  const sortBtn = (column: TxnSort["column"], text: string, initial: TxnSort["direction"] = "ascending") => {
    const on = sort.column === column;
    const nextDir = on ? (sort.direction === "ascending" ? "descending" : "ascending") : initial;
    const shown = on ? sort.direction : nextDir;
    return (
      <button
        type="button"
        className={`pa-sort ${on ? "active" : ""}`}
        aria-label={on ? `${text} sorted ${sort.direction}. Sort ${nextDir}` : `Sort ${text} ${nextDir}`}
        onClick={() => setSort({ column, direction: nextDir })}
      >
        {text}
        <SvgArrowDown className={`pa-sort-arrow ${on ? "active" : ""} ${shown}`} />
      </button>
    );
  };

  const dimensionCell = (t: any) => {
    if (dimension === "category") {
      const name = t.category?.name || "Uncategorized";
      if (inline && edit) {
        return (
          <div className="pa-row-pick pa-row-pick-category" onClick={revealPick}>
            <Picker
              label="Select category"
              value={t.category ? String(t.category.id) : ""}
              options={edit.categoryOptions}
              placeholder="Uncategorized"
              searchable
              onChange={(v) => v && Number(v) !== t.category?.id && edit.onEdit(t.id, { accountId: Number(v) })}
            />
          </div>
        );
      }
      return (
        <span className="pa-cat">
          <SvgArchive />
          <span title={name}>{name}</span>
        </span>
      );
    }
    const options = dimension === "department" ? edit!.departmentOptions : edit!.locationOptions;
    const value = dimension === "department" ? t.department_id : t.location_id;
    if (inline && edit) {
      return (
        <div className="pa-row-pick" onClick={revealPick}>
          <Picker
            label={dimension === "department" ? "Select department" : "Select location"}
            value={value ? String(value) : ""}
            options={options}
            placeholder={dimension === "department" ? "Department…" : "Location…"}
            searchable
            onChange={(v) => {
              const next = v ? Number(v) : null;
              if (next !== (value ?? null)) edit.onEdit(t.id, dimension === "department" ? { department: next } : { location: next });
            }}
          />
        </div>
      );
    }
    const label = options.find((o) => o.value === String(value ?? ""))?.label;
    return <span className="pa-cat">{value ? label : "—"}</span>;
  };

  return (
    <table className={`pa-txn-table ${editing ? "show-selection-column" : ""} ${inline ? "inline-edit" : ""}`} id={`${partyId}-transactions`}>
      <colgroup>
        <col className="pa-col-selection" />
        <col style={{ width: 64 }} />
        <col />
        <col style={{ width: 72 }} />
        <col style={{ width: "30%" }} />
        <col style={{ width: 136 }} />
      </colgroup>
      <thead>
        <tr>
          <th data-header="selection">
            <span className="pa-select">
              <KiraCheckbox
                checked={all}
                indeterminate={picked.length > 0 && !all}
                aria-label={`Select all ${partyName} transactions`}
                tabIndex={editing ? undefined : -1}
                onChange={() => onSelect(ids, !all)}
              />
            </span>
          </th>
          <th data-column="date">{sortBtn("date", "Date", "descending")}</th>
          <th data-column="party">Party</th>
          <th data-column="source">Source</th>
          {editing && edit ? (
            // Edit mode: the heading names the column and opens Kira' column menu; it no longer sorts.
            <th data-dimension={dimension} aria-label={dimension.charAt(0).toUpperCase() + dimension.slice(1)}>
              {edit.columnSwitch}
            </th>
          ) : (
            <th data-column="category">{sortBtn("category", "Category")}</th>
          )}
          <th data-column="amount">{sortBtn("amount", "Amount", "descending")}</th>
        </tr>
      </thead>
      <tbody>
        {txns === null ? (
          Array.from({ length: 2 }, (_, i) => (
            <tr key={i} aria-hidden="true" className="pa-txn-loading">
              <td data-column="selection" />
              <td colSpan={5}>
                <span className="pa-skel" />
              </td>
            </tr>
          ))
        ) : rows.length === 0 ? (
          <tr>
            <td colSpan={6} className="pa-txn-empty">
              No transactions in this period.
            </td>
          </tr>
        ) : (
          rows.map((t) => {
            const on = selected.has(t.id);
            const name = t.party?.name || partyName;
            const src = t.source_account?.name || "";
            const sub = t.description || t.raw_description || "";
            const shortDate = `${SHORT_MONTHS[Number(String(t.date).slice(5, 7)) - 1]} ${Number(String(t.date).slice(8, 10))}`;
            return (
              <tr key={t.id} className={`pa-txn-row ${on ? "selected" : ""}`} onClick={() => onOpenTransaction(t.id)}>
                <td data-column="selection" onClick={stopClick}>
                  <span className="pa-select">
                    <KiraCheckbox
                      checked={on}
                      aria-label={`Select ${name} transaction for ${fmtCents(t.amount)} on ${shortDate}`}
                      tabIndex={editing ? undefined : -1}
                      onChange={() => onSelect([t.id], !on)}
                    />
                  </span>
                </td>
                <td data-column="date">
                  <span className="pa-txn-date">{shortDate}</span>
                </td>
                <td data-column="party">
                  {inline && edit ? (
                    <div className="pa-row-pick pa-row-pick-party" onClick={revealPick}>
                      <Picker
                        label="Select party"
                        value={t.party?.name || NO_PARTY}
                        options={edit.partyOptions.map((o) => (o.value === (t.party?.name || NO_PARTY) && sub ? { ...o, sub } : o))}
                        placeholder={NO_PARTY}
                        searchable
                        onChange={(v) => v !== (t.party?.name || NO_PARTY) && edit.onEdit(t.id, { party: v })}
                      />
                    </div>
                  ) : (
                    <span className="pa-txn-party">
                      <span className="pa-txn-avatar" style={{ background: t.party?.color || undefined }}>
                        {(name || "?").charAt(0).toUpperCase()}
                      </span>
                      <span className="pa-txn-party-text">
                        <span className="pa-txn-party-name">{name}</span>
                        {sub && <span className="pa-txn-party-sub">{sub}</span>}
                      </span>
                    </span>
                  )}
                </td>
                <td data-column="source">
                  <span className="pa-txn-source" data-tip={src || undefined}>
                    {(src || "?").charAt(0).toUpperCase()}
                  </span>
                </td>
                <td data-column="category" data-dimension={dimension}>
                  {dimensionCell(t)}
                </td>
                <td data-column="amount">
                  <span className={`pa-txn-amount ${t.amount < 0 ? "negative" : ""}`}>{fmtCents(t.amount)}</span>
                  <span className="pa-txn-go" aria-hidden="true">
                    <SvgChevronRight />
                  </span>
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
};
