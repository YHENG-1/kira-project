import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, fmtCurrency } from "../api";
import { ChartZeroState } from "./ChartZeroState";
import { PeriodBarChart } from "./PeriodBarChart";
import { periodRange, type Period } from "../routing";
import type { TrendWho } from "./TrendChart";
import "./dimensionChart.css";
import { InsightCarousel, type Insight } from "./InsightCarousel";

/** The chart on a department's or location's page, as Kira draws it (public chunk LocationChartComponent, read
 *  2026-11-26, and measured on the Developer Sandbox):
 *
 *  Location — TimeseriesBreakdownChart: per period an up bar (income that came in, #AEF2D6 → #89E3E9) and a down bar
 *  (expenses and anything that cut profit, #FDB9AB → #F6DFAC), half the band wide, on the left axis; the Total
 *  (profit) as a 2px line (#6B3CF2 → #C533EA) on its own right-hand axis, fading in over 1.5s after .5s. Hover: a
 *  dashed #98A4BF (2,2) line, the header follows, and a frosted tooltip lists each kind and the total.
 *
 *  Department with several parts — TimeseriesStackedChartComponent: a stacked bar per period, one segment per
 *  department under it (biggest at the bottom), 0.4 band padding, radius 3 at the ends; past periods at .3, the
 *  period shown at .8 with a glow, the hovered department solid in every period with its amounts above the bars;
 *  a mini legend underneath. One part only: the ordinary bar chart. */

type Bucket = { key: string; months: string[] };
interface LocationData {
  kind: "location";
  months: string[];
  flows: { key: string; label: string; values: number[] }[];
  total: number[];
  children?: { id: string; name: string; total: number[] }[];
}
interface DepartmentData {
  kind: "department";
  months: string[];
  series: { id: string; name: string; values: number[] }[];
}

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const addMonths = (key: string, n: number) => {
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const Q = (k: string) => Math.floor((Number(k.slice(5, 7)) - 1) / 3) + 1;

/** d3.ticks(lo, hi, 5). */
function ticks(lo: number, hi: number, count = 5): number[] {
  if (hi === lo) return [lo];
  const raw = (hi - lo) / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const err = raw / pow;
  const step = (err >= Math.sqrt(50) ? 10 : err >= Math.sqrt(10) ? 5 : err >= Math.sqrt(2) ? 2 : 1) * pow;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}
/** Kira' axis money: $0, -$50, $20K, $1.5M. */
const axisMoney = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `RM ${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `RM ${+(a / 1e3).toFixed(1)}K` : `RM ${+a.toFixed(0)}`;
  return v < 0 ? `-${s}` : s;
};
const compact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `RM ${Math.round(a / 1e6)}M` : a >= 1e3 ? `RM ${Math.round(a / 1e3)}K` : `RM ${Math.round(a)}`;
  return v < 0 ? `-${s}` : s;
};

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const next = Math.floor(e.contentRect.width);
      setW((old) => (Math.abs(old - next) > 1 ? next : old));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export const DimensionChart: React.FC<{
  kind: "department" | "location";
  id: string;
  who: TrendWho;
  period: Period;
  name: string;
  onOpenDimension?: (id: string) => void;
}> = ({ kind, id, who, period, name, onOpenDimension }) => {
  const unit = period.type === "quarter" ? 3 : period.type === "year" ? 12 : 1;
  const isRange = Boolean((period.count || 1) > 1 || period.ytd || period.allTime);
  const count = isRange ? (period.allTime ? 10 : period.count || 1) : period.type === "month" ? 12 : 10;
  const lastMonth = periodRange(period).end.slice(0, 7);
  const months = Math.min(132, (count + 1) * unit);
  const [data, setData] = useState<LocationData | DepartmentData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    const qs = new URLSearchParams({ kind, id, end: lastMonth, months: String(Math.max(2, months)) });
    api<LocationData | DepartmentData>(`/api/dimension-chart?${qs}`).then(
      (d) => live && setData(d),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [kind, id, lastMonth, months]);

  // count + 1 buckets ending with the period's last month (the extra one gives the first change).
  const buckets: Bucket[] = useMemo(
    () =>
      Array.from({ length: count + 1 }, (_, b) => {
        const endKey = addMonths(lastMonth, -(count - b) * unit);
        const startKey = addMonths(endKey, -(unit - 1));
        return { key: startKey, months: Array.from({ length: unit }, (_, i) => addMonths(startKey, i)) };
      }),
    [count, unit, lastMonth]
  );
  const sum = (values: number[]) => {
    const at = new Map((data?.months || []).map((m, i) => [m, values[i] || 0]));
    return buckets.map((b) => b.months.reduce((t, m) => t + (at.get(m) || 0), 0));
  };
  const label = (k: string) =>
    period.type === "quarter" ? `Q${Q(k)} ${k.slice(0, 4)}` : period.type === "year" ? k.slice(0, 4) : `${LONG[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const short = (k: string) =>
    period.type === "quarter" ? `Q${Q(k)} '${k.slice(2, 4)}` : period.type === "year" ? `'${k.slice(2, 4)}` : `${SHORT[Number(k.slice(5, 7)) - 1]} '${k.slice(2, 4)}`;

  if (failed) return <PeriodBarChart who={who} period={period} name={name} goodWhenUp={kind === "location"} />;
  if (data && data.kind === "department" && data.series.length < 2) {
    // Kira: a department with a single part gets the ordinary (unstacked) chart.
    return <PeriodBarChart who={who} period={period} name={name} goodWhenUp={false} />;
  }
  const ready = data !== null;
  const shownKeys = buckets.slice(1).map((b) => b.key);
  const props = { name, keys: shownKeys, label, short, interval: period.type };
  return ready && data.kind === "location" ? (
    <LocationChart
      {...props}
      flows={data.flows.map((f) => ({ ...f, values: sum(f.values) }))}
      total={sum(data.total)}
      kids={(data.children || []).map((c) => ({ ...c, total: sum(c.total) }))}
      locationId={id}
      onOpen={onOpenDimension}
    />
  ) : ready && data.kind === "department" ? (
    <StackedChart {...props} series={data.series.map((s) => ({ ...s, values: sum(s.values) }))} />
  ) : (
    <div className="cp-chart-card">
      <div className="cp-chart-head">
        <div>
          <h2>{name}</h2>
          <div className="cp-chart-sub">{label(lastMonth)}</div>
        </div>
      </div>
      <ChartZeroState variant="bar" busy height={190} className="cp-ghost-zero" />
    </div>
  );
};

interface ChartProps {
  name: string;
  /** The shown buckets' first months (the data arrays have one more bucket in front, for the first change). */
  keys: string[];
  label: (k: string) => string;
  short: (k: string) => string;
  interval: Period["type"];
}

const Head: React.FC<{ name: string; sub: string; value: number; prev: number | null; goodWhenUp: boolean; vs: string }> = ({ name, sub, value, prev, goodWhenUp, vs }) => {
  const pct = prev ? ((value - prev) / Math.abs(prev)) * 100 : null;
  const up = (pct || 0) >= 0;
  const good = up === goodWhenUp;
  return (
    <div className="cp-chart-head">
      <div>
        <h2>{name}</h2>
        <div className="cp-chart-sub">{sub}</div>
      </div>
      <div className="cp-chart-right">
        <div className="cp-chart-total">{fmtCurrency(value)}</div>
        {pct !== null && isFinite(pct) && (
          <span className="tc-change">
            <span className={good ? "good" : "bad"}>
              <i className={up ? "up" : "down"} aria-hidden="true" />
              {Math.abs(pct) < 1 ? "Under 1%" : `${Math.round(Math.abs(pct))}%`}
            </span>{" "}
            vs {vs}
          </span>
        )}
      </div>
    </div>
  );
};

/** The month axis: Kira' page chart writes the month and puts the year under January (and under the first). */
const XLabels: React.FC<{ keys: string[]; x: (i: number) => number; y: number; interval: Period["type"]; yearInline?: boolean }> = ({ keys, x, y, interval, yearInline }) => (
  <>
    {keys.map((k, i) => {
      const m = Number(k.slice(5, 7));
      const text = interval === "quarter" ? `Q${Q(k)} '${k.slice(2, 4)}` : interval === "year" ? k.slice(0, 4) : MON[m - 1];
      const showYear = interval === "month" && (m === 1 || i === 0);
      return (
        <g key={k}>
          <text x={x(i)} y={y} textAnchor="middle" className="dc-x">
            {yearInline && showYear ? `${text} '${k.slice(2, 4)}` : text}
          </text>
          {!yearInline && showYear && m === 1 && (
            <text x={x(i)} y={y + 13} textAnchor="middle" className="dc-x year">
              {k.slice(0, 4)}
            </text>
          )}
        </g>
      );
    })}
  </>
);

/* ---------------------------------------------------------------- Location: breakdown bars + total line */

const LocationChart: React.FC<
  ChartProps & {
    flows: { key: string; label: string; values: number[] }[];
    total: number[];
    kids: { id: string; name: string; total: number[] }[];
    locationId: string;
    onOpen?: (id: string) => void;
  }
> = ({ name, keys, label, short, interval, flows, total, kids, locationId, onOpen }) => {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const n = keys.length;
  // Shown buckets are 1..n of the arrays (0 is the one before).
  const inflow = (b: number) => flows.reduce((t, f) => t + (f.key.includes("income") && f.values[b] > 0 ? f.values[b] : 0), 0);
  const outflow = (b: number) => flows.reduce((t, f) => t + (f.values[b] < 0 ? f.values[b] : 0), 0);
  const ups = keys.map((_, i) => inflow(i + 1));
  const downs = keys.map((_, i) => outflow(i + 1));
  const tot = keys.map((_, i) => total[i + 1] || 0);
  const at = hover?.i ?? n - 1;
  const empty = ups.every((v) => v === 0) && downs.every((v) => v === 0);
  // Kira' page chart: a 268px plot (measured on the sandbox location page), month labels under it.
  const H = 298,
    D = 44,
    B = 30;
  const plotH = H - B;
  const bLo = Math.min(0, ...ups, ...downs),
    bHi = Math.max(0, ...ups, ...downs);
  const lLo = Math.min(0, ...tot),
    lHi = Math.max(0, ...tot);
  const yB = (v: number) => (bHi === bLo ? plotH : ((bHi - v) / (bHi - bLo)) * plotH);
  const yL = (v: number) => (lHi === lLo ? plotH : ((lHi - v) / (lHi - lLo)) * plotH);
  const step = (W - 2 * D) / Math.max(n - 0.5, 1);
  const bw = Math.max(1, Math.round(step * 0.5));
  const xb = (i: number) => Math.round(D + i * step);
  const cx = (i: number) => xb(i) + bw / 2;
  const r = bw > 4 ? 2 : 1;
  const zero = yB(0);
  let line = "";
  tot.forEach((v, i) => (line += `${i ? "L" : "M"}${cx(i)},${yL(v)}`));
  // Kira' "Did you know?" under a location's chart (seen on the sandbox: "You spent $253 more on [HQ] in November
  // compared to the prior month. Notable changes include a $203 increase in [Branch]."). The less / decrease forms are
  // Kira's mirror of that sentence.
  const insight = useMemo<Insight[] | undefined>(() => {
    const spent = -((total[n] || 0) - (total[n - 1] || 0));
    if (!n || Math.round(spent) === 0) return undefined;
    const when = interval === "month" ? LONG[Number(keys[n - 1].slice(5, 7)) - 1] : label(keys[n - 1]);
    const unitWord = interval === "quarter" ? "quarter" : interval === "year" ? "year" : "month";
    const parts: Insight["parts"] = [
      { text: "You spent " },
      { kind: "money", value: Math.abs(spent), good: spent < 0 },
      { text: ` ${spent > 0 ? "more" : "less"} on ` },
      { kind: "location", id: locationId, name },
      { text: ` in ${when} compared to the prior ${unitWord}.` },
    ];
    const moves = kids
      .map((c) => ({ c, d: -((c.total[n] || 0) - (c.total[n - 1] || 0)) }))
      .filter((m) => Math.round(m.d) !== 0)
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    if (moves.length) {
      const m = moves[0];
      parts.push(
        { text: " Notable changes include a " },
        { kind: "money", value: Math.abs(m.d), good: m.d < 0 },
        { text: ` ${m.d > 0 ? "increase" : "decrease"} in ` },
        { kind: "location", id: m.c.id, name: m.c.name },
        { text: "." }
      );
    }
    return [{ parts }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total.join(","), kids.map((c) => c.total.join(",")).join(";"), n, interval, keys[n - 1], name, locationId]);
  const rows = hover
    ? flows
        .map((f) => ({ label: f.label, value: f.values[hover.i + 1] || 0 }))
        .filter((f) => f.value !== 0)
        .sort((a, b) => b.value - a.value)
    : [];
  return (
    <div className="cp-chart-card">
      <Head name={name} sub={label(keys[at])} value={tot[at]} prev={total[at] ?? null} goodWhenUp={true} vs={short(at > 0 ? keys[at - 1] : keys[0])} />
      <div ref={box} className="cp-trend dc-box">
        {empty ? (
          <ChartZeroState variant="bar" label="No Activity" height={190} className="cp-ghost-zero" />
        ) : (
          W > 0 && (
            <svg
              width={W}
              height={H}
              className="dc-svg"
              role="img"
              aria-label={`${name}: income and expenses by period, with the total`}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const i = Math.floor((e.clientX - rect.left - D + step * 0.25) / step);
                if (i < 0 || i >= n) return setHover(null);
                setHover({ i, x: rect.left + cx(i), y: e.clientY });
              }}
              onMouseLeave={() => setHover(null)}
            >
              <defs>
                <linearGradient id={`dc-up-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#AEF2D6" />
                  <stop offset="100%" stopColor="#89E3E9" />
                </linearGradient>
                <linearGradient id={`dc-down-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#FDB9AB" />
                  <stop offset="100%" stopColor="#F6DFAC" />
                </linearGradient>
                <linearGradient id={`dc-line-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#6B3CF2" />
                  <stop offset="100%" stopColor="#C533EA" />
                </linearGradient>
              </defs>
              {ticks(bLo, bHi).map((v) => (
                <g key={`l${v}`}>
                  <line x1={D} x2={W - D} y1={Math.round(yB(v)) + 0.5} y2={Math.round(yB(v)) + 0.5} className="dc-grid" />
                  <text x={D - 8} y={yB(v) + 3.5} textAnchor="end" className="dc-y">
                    {axisMoney(v)}
                  </text>
                </g>
              ))}
              {ticks(lLo, lHi).map((v) => (
                <text key={`r${v}`} x={W - D + 8} y={yL(v) + 3.5} textAnchor="start" className="dc-y">
                  {axisMoney(v)}
                </text>
              ))}
              {keys.map((k, i) => (
                <g key={k} className="dc-grow" style={{ transformOrigin: `0 ${zero}px` }}>
                  {ups[i] > 0 && <rect x={xb(i)} y={yB(ups[i])} width={bw} height={Math.max(zero - yB(ups[i]), 0.5)} rx={r} fill={`url(#dc-up-${uid})`} />}
                  {downs[i] < 0 && <rect x={xb(i)} y={zero} width={bw} height={Math.max(yB(downs[i]) - zero, 0.5)} rx={r} fill={`url(#dc-down-${uid})`} />}
                </g>
              ))}
              <path d={line} fill="none" stroke={`url(#dc-line-${uid})`} strokeWidth="2" strokeLinecap="round" className="dc-line" pointerEvents="none" />
              {hover && <line x1={cx(hover.i)} x2={cx(hover.i)} y1={0} y2={plotH} stroke="#98A4BF" strokeDasharray="2,2" pointerEvents="none" />}
              <XLabels keys={keys} x={cx} y={plotH + 14} interval={interval} />
            </svg>
          )
        )}
      </div>
      {insight && (
        <div className="dc-insight">
          <InsightCarousel given={insight} interval={interval === "quarter" ? "quarter" : interval === "year" ? "year" : "month"} end={keys[n - 1] || ""} onLocation={(lid) => lid !== locationId && onOpen?.(lid)} />
        </div>
      )}
      {hover &&
        rows.length > 0 &&
        createPortal(
          // Measured on the sandbox: the box starts 10px left of the band's centre and 10px under the pointer; Kira flips it
          // to the left when it would run off the window.
          <div className="dc-tip" style={{ left: hover.x - 10, top: hover.y + 10, transform: hover.x + 160 > window.innerWidth ? "translateX(calc(-100% + 20px))" : undefined }}>
            {rows.map((f, k) => (
              <React.Fragment key={f.label}>
                <div className="dc-tip-row">
                  <span>{fmtCurrency(f.value)}</span>
                  <span>{f.label}</span>
                </div>
                {k === rows.length - 1 && <div className="dc-tip-sep" />}
              </React.Fragment>
            ))}
            <div className="dc-tip-row">
              <span>{fmtCurrency(rows.reduce((t, f) => t + f.value, 0))}</span>
              <span>Total</span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

/* ---------------------------------------------------------------- Department: stacked bars per part */

// Measured on the sandbox's Departments page: segment i's colour, its lighter partner (diagonal gradient), drawn at
// .3 in past periods, .8 in the period shown and solid while hovered. Past the third, Kira' teal set (inferred).
const STACK = [
  ["#009FF9", "hsl(201.7, 100%, 58.6%)"],
  ["#43A9FF", "hsl(207.4, 100%, 75.8%)"],
  ["#15D1F8", "hsl(190.3, 94.2%, 63.3%)"],
  ["#00868C", "#159DA5"],
  ["#3ADCA5", "#71F5BB"],
  ["#00C87F", "#3ADCA5"],
  ["#00A565", "#00C87F"],
  ["#159DA5", "#33E4C5"],
];
const seg = (x: number, y: number, w: number, h: number, rt: number, rb: number) => {
  const t = Math.min(rt, h / 2, w / 2),
    b = Math.min(rb, h / 2, w / 2);
  return `M${x},${y + t} Q${x},${y} ${x + t},${y} H${x + w - t} Q${x + w},${y} ${x + w},${y + t} V${y + h - b} Q${x + w},${y + h} ${x + w - b},${y + h} H${x + b} Q${x},${y + h} ${x},${y + h - b} Z`;
};

const StackedChart: React.FC<ChartProps & { series: { id: string; name: string; values: number[] }[] }> = ({ name, keys, label, short, interval, series }) => {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ s: number; i: number; x: number; y: number } | null>(null);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const n = keys.length;
  const totals = Array.from({ length: n + 1 }, (_, b) => series.reduce((t, s) => t + (s.values[b] || 0), 0));
  const last = n - 1;
  // Kira' stacked page chart: a 241px plot (measured on the sandbox Departments page).
  const H = 271,
    D = 44,
    B = 30,
    PAD = 15;
  const plotH = H - B;
  const top = Math.max(0, ...keys.map((_, i) => series.reduce((t, s) => t + Math.max(s.values[i + 1] || 0, 0), 0)));
  const bottom = Math.min(0, ...keys.map((_, i) => series.reduce((t, s) => t + Math.min(s.values[i + 1] || 0, 0), 0)));
  const y = (v: number) => (top === bottom ? plotH : ((top - v) / (top - bottom)) * plotH);
  const span = W - D - 2 * PAD;
  const step = span / Math.max(n - 0.4, 1);
  const bw = Math.max(1, Math.round(step * 0.6));
  const xb = (i: number) => Math.round(D + PAD + i * step);
  const cx = (i: number) => xb(i) + bw / 2;
  const empty = series.every((s) => s.values.slice(1).every((v) => v === 0));
  const fill = (s: number, i: number) => {
    const hovered = hover?.s === s;
    if (hovered) return `url(#dc-s${s}-hover-${uid})`;
    if (i === last && !hover) return `url(#dc-s${s}-current-${uid})`;
    return `url(#dc-s${s}-${uid})`;
  };
  const tipRows = hover ? series.map((s, k) => ({ name: s.name, value: s.values[hover.i + 1] || 0, k })).filter((r) => r.value !== 0) : [];
  return (
    <div className="cp-chart-card">
      <Head name={name} sub={label(keys[last])} value={totals[n]} prev={totals[n - 1] ?? null} goodWhenUp={false} vs={short(keys[Math.max(last - 1, 0)])} />
      <div ref={box} className="cp-trend dc-box">
        {empty ? (
          <ChartZeroState variant="bar" label="No Activity" height={190} className="cp-ghost-zero" />
        ) : (
          W > 0 && (
            <svg width={W} height={H} className="dc-svg" role="img" aria-label={`${name}: spending by department`} onMouseLeave={() => setHover(null)}>
              <defs>
                <filter id={`dc-glow-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="2.5" result="b" />
                  <feMerge>
                    <feMergeNode in="b" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                {series.map((_, s) => {
                  const [a, b] = STACK[s % STACK.length];
                  return (
                    <React.Fragment key={s}>
                      {(
                        [
                          ["", 0.3],
                          ["-current", 0.8],
                          ["-hover", 1],
                        ] as const
                      ).map(([suffix, op]) => (
                        <linearGradient key={suffix} id={`dc-s${s}${suffix}-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor={a} stopOpacity={op} />
                          <stop offset="100%" stopColor={b} stopOpacity={op} />
                        </linearGradient>
                      ))}
                    </React.Fragment>
                  );
                })}
              </defs>
              {ticks(bottom, top).map((v) => (
                <g key={v}>
                  <line x1={D} x2={W} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} className="dc-grid" />
                  <text x={D - 8} y={y(v) + 3.5} textAnchor="end" className="dc-y">
                    {axisMoney(v)}
                  </text>
                </g>
              ))}
              {keys.map((k, i) => {
                let up = 0,
                  down = 0;
                const live = series.map((s, si) => ({ si, v: s.values[i + 1] || 0 })).filter((p) => p.v !== 0);
                const pos = live.filter((p) => p.v > 0);
                const neg = live.filter((p) => p.v < 0);
                return (
                  <g key={k} className="dc-grow" style={{ transformOrigin: `0 ${y(0)}px` }}>
                    {[...pos, ...neg].map((p) => {
                      const h = Math.abs(y(p.v) - y(0));
                      const yy = p.v > 0 ? y(0) - up - h : y(0) + down;
                      const isTop = p.v > 0 ? p === pos[pos.length - 1] : p === neg[neg.length - 1];
                      const isBottom = p.v > 0 ? p === pos[0] : p === neg[0];
                      if (p.v > 0) up += h;
                      else down += h;
                      return (
                        <path
                          key={p.si}
                          d={seg(xb(i), yy, bw, Math.max(h, 0.5), p.v > 0 ? (isTop ? 3 : 0) : isBottom ? 3 : 0, p.v > 0 ? (isBottom ? 3 : 0) : isTop ? 3 : 0)}
                          fill={fill(p.si, i)}
                          filter={i === last && !hover ? `url(#dc-glow-${uid})` : undefined}
                          onMouseMove={(e) => setHover({ s: p.si, i, x: e.clientX, y: e.clientY })}
                        />
                      );
                    })}
                    {hover && series[hover.s] && (series[hover.s].values[i + 1] || 0) !== 0 && (
                      <text x={cx(i)} y={y(0) - up - 6} textAnchor="middle" className="dc-y">
                        {compact(series[hover.s].values[i + 1])}
                      </text>
                    )}
                  </g>
                );
              })}
              {hover && <line x1={cx(hover.i)} x2={cx(hover.i)} y1={0} y2={plotH} stroke="#98A4BF" strokeDasharray="2,2" pointerEvents="none" />}
              <XLabels keys={keys} x={cx} y={plotH + 14} interval={interval} yearInline />
            </svg>
          )
        )}
      </div>
      <div className="dc-legend">
        {series.map((s, k) => (
          <span key={s.id} className="dc-legend-item" data-selected={hover?.s === k || undefined}>
            <svg width="8" height="8" aria-hidden="true">
              <circle r="4" cx="4" cy="4" fill={STACK[k % STACK.length][0]} fillOpacity={0.8} />
            </svg>
            <span>{s.name}</span>
          </span>
        ))}
      </div>
      {hover &&
        tipRows.length > 0 &&
        createPortal(
          <div className={`dc-tip stacked ${hover.x + 200 > window.innerWidth ? "align-right" : ""}`} style={{ left: hover.x, top: hover.y - 30 }}>
            {tipRows.map((r) => (
              <div key={r.name} className="dc-tip-srow">
                <div>
                  <span>{r.name}</span>
                  <i style={{ background: STACK[r.k % STACK.length][0] }} />
                </div>
                <span>{fmtCurrency(r.value)}</span>
              </div>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};
