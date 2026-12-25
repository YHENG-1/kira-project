import React, { useEffect, useId, useRef, useState } from "react";
import { api, fmtCurrency } from "../api";
import "./trend-chart.css";

/** Kira' category chart (visx; measured 2026-11-20 on the demo client).
 *  - Balances (assets, liabilities, equity): a line of twelve month-ends, straight segments, 3px, over the same gradient
 *    at 40%. Its colours say whether the year went well for that kind of category: cyan → mint (#22D6E4 → #71F5BB)
 *    when it did (assets up, liabilities down), salmon → peach (#FDB9AB → #F6DFAC) when it didn't.
 *  - Monthly totals (income, expenses): 11px bars, radius 2, past months grey (#D6DBE5); the month shown is mint
 *    (#AEF2D6 → #89E3E9) when it's better than the month before and salmon (#FDB9AB → #F6DFAC) when it's worse.
 *  - y: d3's ticks(5) over [min(0, values), max] (the line may rise above the top tick; bars get 5% headroom), money in
 *    the unit of the largest tick ($0.2M, $1.2M); grid #D6DBE5; labels 10px. x: JAN APR JUN AUG OCT ('26 under the
 *    first JAN) beside the panel, every month (2026 under JAN) on the page.
 *  - Load: the area rises, then the line (.4s) and dot (.25s) fade in after .55s; bars grow.
 *  - The side panel's line follows the pointer (a #98A4BF 2,2 dashed line, the dot moves, the heading shows that month);
 *    the page's marks the month shown with the dashed line. */

export interface TrendPoint {
  month: string; // YYYY-MM
  value: number;
}
export interface Trend {
  kind: "balance" | "activity";
  /** The twelve months drawn. */
  points: TrendPoint[];
  /** Those and the month before, for the first month's change. */
  all: TrendPoint[];
}

const GOOD = ["#22D6E4", "#71F5BB"];
const BAD = ["#FDB9AB", "#F6DFAC"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (pal: string[], t: number) => {
  const [a, b] = [rgb(pal[0]), rgb(pal[1])];
  const k = Math.min(Math.max(t, 0), 1);
  return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(", ")})`;
};
export const monthName = (m: string) => `${LONG[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const prevShort = (m: string) => `${SHORT[Number(m.slice(5, 7)) - 1]} '${m.slice(2, 4)}`;

/** d3's ticks(lo, hi, 5): a 1/2/5 × 10ⁿ step, the ticks inside [lo, hi]. */
function d3Ticks(lo: number, hi: number, count = 5): number[] {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / count;
  const power = Math.floor(Math.log10(raw));
  const err = raw / Math.pow(10, power);
  const step = (err >= Math.sqrt(50) ? 10 : err >= Math.sqrt(10) ? 5 : err >= Math.sqrt(2) ? 2 : 1) * Math.pow(10, power);
  const out: number[] = [];
  for (let k = Math.ceil(lo / step); k * step <= hi + step * 1e-9; k++) out.push(Math.round(k * step * 100) / 100);
  return out;
}

/** Axis money in the unit of the largest tick, as Kira prints it: $0, $0.2M, $1.2M; $0, $10K, $50K. */
function axisMoney(v: number, top: number): string {
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  const [div, suffix] = top >= 1e9 ? [1e9, "B"] : top >= 1e6 ? [1e6, "M"] : top >= 1e3 ? [1e3, "K"] : [1, ""];
  const n = a / div;
  return `${sign}RM ${a === 0 ? 0 : +n.toFixed(n < 10 && n % 1 ? 1 : 0)}${a === 0 ? "" : suffix}`;
}

/** Whether a change is good news for this kind of category. */
const isGood = (delta: number, goodWhenUp: boolean) => (delta === 0 ? true : delta > 0 === goodWhenUp);

/** The heading's change against the month before ("▲9% vs Oct '26"). `i` indexes `all`. */
export function change(all: TrendPoint[], i: number, goodWhenUp: boolean) {
  if (i < 1 || !all[i - 1]) return null;
  const prev = all[i - 1].value;
  if (!prev) return null;
  const pct = ((all[i].value - prev) / Math.abs(prev)) * 100;
  if (!isFinite(pct)) return null;
  return { up: pct >= 0, good: isGood(pct, goodWhenUp), text: Math.abs(pct) < 1 ? "Under 1%" : `${Math.round(Math.abs(pct))}%`, vs: prevShort(all[i - 1].month) };
}

export const Change: React.FC<{ all: TrendPoint[]; i: number; goodWhenUp: boolean }> = ({ all, i, goodWhenUp }) => {
  const c = change(all, i, goodWhenUp);
  if (!c) return null;
  return (
    <span className="tc-change">
      <span className={c.good ? "good" : "bad"}>
        <i className={c.up ? "up" : "down"} aria-hidden="true" />
        {c.text}
      </span>{" "}
      vs {c.vs}
    </span>
  );
};

/** Whose chart: a category group key or account id, or a department / location (or `dimension`, a kind's root). */
export interface TrendWho {
  group?: string;
  account_id?: number;
  department_id?: number;
  location_id?: number;
  dimension?: string;
}

/** The query fields that say whose chart it is. */
export function trendParams(who: TrendWho): Record<string, string> {
  const out: Record<string, string> = {};
  if (who.group) out.group = who.group;
  if (who.account_id) out.account_id = String(who.account_id);
  if (who.department_id) out.department_id = String(who.department_id);
  if (who.location_id) out.location_id = String(who.location_id);
  if (who.dimension) out.dimension = who.dimension;
  return out;
}

const whoKey = (who: TrendWho) => `${who.group || ""}:${who.account_id || ""}:${who.department_id || ""}:${who.location_id || ""}:${who.dimension || ""}`;

/** A category's twelve months (a group key or an account id) ending with `end` (YYYY-MM, else the latest month). */
export function useTrend(who: TrendWho | null, end?: string) {
  const [trend, setTrend] = useState<Trend | null>(null);
  const key = who ? `${whoKey(who)}:${end || ""}` : "";
  useEffect(() => {
    if (!who) return;
    let live = true;
    setTrend(null);
    const qs = new URLSearchParams({
      months: "13",
      ...trendParams(who),
      ...(end ? { end } : {}),
    });
    api<{ kind: Trend["kind"]; points: TrendPoint[] }>(`/api/category-trend?${qs}`).then(
      (t) => live && setTrend({ kind: t.kind, all: t.points, points: t.points.slice(-12) }),
      () => live && setTrend({ kind: "activity", points: [], all: [] })
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return trend;
}

export const TrendChart: React.FC<{
  trend: Trend;
  /** "side": 168px, Kira' JAN APR JUN AUG OCT labels; "page": 218px, every month. */
  variant: "side" | "page";
  /** Whether a rise is good news (assets, revenue, equity) or bad (liabilities, expenses). */
  goodWhenUp: boolean;
  /** Side panel: follow the pointer (balances). */
  onHover?: (i: number | null) => void;
  label: string;
}> = ({ trend, variant, goodWhenUp, onHover, label }) => {
  const points = trend.points;
  const bars = trend.kind === "activity";
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(variant === "side" ? 286 : 637);
  const [hover, setHover] = useState<number | null>(null);
  const [grown, setGrown] = useState(false);
  const uid = useId().replace(/:/g, "");
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    setGrown(false);
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)));
    return () => cancelAnimationFrame(t);
  }, [points]);

  const H = variant === "side" ? 168 : 218;
  const n = points.length;
  const values = points.map((p) => p.value);
  const lo = Math.min(0, ...values);
  const hiRaw = Math.max(0, ...values);
  const hi = bars ? hiRaw * 1.05 : hiRaw;
  const ticks = d3Ticks(lo, hi || 1);
  const topTick = Math.max(...ticks.map(Math.abs));
  const Y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;
  // Lines: the series group sits 24px in; points run from 10.67 to W − 20 inside it. Bars: 12px into the plot, a 21px
  // step at 296px (an 11px bar), the plot starting 32px in.
  const X0 = 10.667,
    X1 = W - 20;
  const X = (i: number) => (n > 1 ? X0 + ((X1 - X0) * i) / (n - 1) : X0);
  const step = (W - 32 - 12) / Math.max(n, 1);
  const barW = Math.max(4, Math.round(step * 0.524));
  const BX = (i: number) => 12 + step * i;
  const labelX = (i: number) => (bars ? 32 + BX(i) + barW / 2 : X(i) + 24);
  // The year went well or badly (balances); the month shown is better or worse than the one before (totals).
  const lineGood = n > 1 ? isGood(values[n - 1] - values[0], goodWhenUp) : true;
  const pal = lineGood ? GOOD : BAD;
  const before = trend.all[trend.all.length - 2];
  const lastGood = before ? isGood(values[n - 1] - before.value, goodWhenUp) : true;
  const line = points.map((p, i) => `${i ? "L" : "M"}${X(i)},${Y(p.value)}`).join("");
  const base = Y(Math.max(lo, Math.min(0, hi)));
  const area = `${line}L${X(n - 1)},${base}L${X(0)},${base}Z`;
  const at = hover ?? n - 1;
  const labelled = (i: number) => (variant === "page" ? true : n === 12 ? [1, 4, 6, 8, 10].includes(i) : i % 2 === 1 || n <= 6);
  const yearAt = (() => {
    const firstJan = points.findIndex((p) => p.month.endsWith("-01"));
    if (firstJan >= 0 && labelled(firstJan)) return firstJan;
    return points.findIndex((_, k) => labelled(k));
  })();
  const move = (e: React.MouseEvent<SVGRectElement>) => {
    if (!onHover || n < 2) return;
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const i = Math.min(n - 1, Math.max(0, Math.round(((x - X0) / (X1 - X0)) * (n - 1))));
    setHover(i);
    onHover(i);
  };
  const dashX = bars ? null : variant === "page" ? X(n - 1) + 24 : hover !== null ? X(hover) + 24 : null;

  return (
    <div ref={box} className={`tc-box ${variant}`}>
      <svg className="tc-svg" width={W} height={H} role="img" aria-label={label}>
        <defs>
          <linearGradient id={`tc-stroke-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal[0]} />
            <stop offset="100%" stopColor={pal[1]} />
          </linearGradient>
          <linearGradient id={`tc-cover-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal[0]} stopOpacity="0.4" />
            <stop offset="100%" stopColor={pal[1]} stopOpacity="0.4" />
          </linearGradient>
          <linearGradient id={`tc-bar-good-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#AEF2D6" />
            <stop offset="100%" stopColor="#89E3E9" />
          </linearGradient>
          <linearGradient id={`tc-bar-bad-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#FDB9AB" />
            <stop offset="100%" stopColor="#F6DFAC" />
          </linearGradient>
        </defs>
        <g transform="translate(32, 0)">
          {ticks.map((v) => (
            <line key={v} x1={0} x2={W - 32} y1={Math.round(Y(v))} y2={Math.round(Y(v))} stroke="#D6DBE5" strokeWidth={1} shapeRendering="crispEdges" />
          ))}
          {ticks.map((v) => (
            <text key={`t${v}`} x={-4} y={Y(v)} dy="0.3em" textAnchor="end" className="tc-y">
              {axisMoney(v, topTick)}
            </text>
          ))}
        </g>
        <g transform={`translate(0, ${H + 5})`}>
          {points.map((p, i) =>
            labelled(i) ? (
              <g key={p.month}>
                <text x={labelX(i)} y={0} dy="0.71em" textAnchor="middle" className="tc-x">
                  {MONTHS[Number(p.month.slice(5, 7)) - 1]}
                </text>
                {i === yearAt && (
                  <text x={labelX(i)} y={14} dy="0.71em" textAnchor="middle" className="tc-year">
                    {variant === "side" ? `'${p.month.slice(2, 4)}` : p.month.slice(0, 4)}
                  </text>
                )}
              </g>
            ) : null
          )}
        </g>
        {bars ? (
          <g transform="translate(32, 0)">
            {points.map((p, i) => {
              const y0 = Y(0);
              const y1 = Y(p.value);
              const fill = i === n - 1 ? `url(#tc-bar-${lastGood ? "good" : "bad"}-${uid})` : "#D6DBE5";
              return (
                <rect
                  key={p.month}
                  className="tc-bar"
                  x={BX(i)}
                  y={Math.min(y0, y1)}
                  width={barW}
                  height={Math.max(Math.abs(y0 - y1), p.value ? 1 : 0)}
                  rx={2}
                  ry={2}
                  fill={fill}
                  style={{ transform: grown ? "scaleY(1)" : "scaleY(0)", transformOrigin: `0 ${y0}px` }}
                >
                  <title>{`${monthName(p.month)}: ${fmtCurrency(p.value)}`}</title>
                </rect>
              );
            })}
          </g>
        ) : (
          <>
            {dashX !== null && n > 0 && <line x1={dashX} x2={dashX} y1={0} y2={H} stroke="#98A4BF" strokeWidth={1} strokeDasharray="2,2" shapeRendering="crispEdges" pointerEvents="none" />}
            {n > 0 && (
              <g transform="translate(24, 0)">
                <mask id={`tc-mask-${uid}`}>
                  <path d={area} fill="white" />
                </mask>
                <rect className="tc-cover" x={0} style={{ y: grown ? 0 : H } as React.CSSProperties} width="100%" height="100%" fill={`url(#tc-cover-${uid})`} mask={`url(#tc-mask-${uid})`} />
                <path className="tc-line" d={line} fill="transparent" strokeLinecap="round" stroke={`url(#tc-stroke-${uid})`} strokeWidth={3} />
                <circle className="tc-dot" cx={X(at)} cy={Y(points[at].value)} r={5} fill={mix(pal, (X(at) + 24) / W)} />
              </g>
            )}
            {onHover && (
              <rect
                x={24}
                y={0}
                width={W - 24}
                height={H}
                fill="transparent"
                onMouseMove={move}
                onMouseLeave={() => {
                  setHover(null);
                  onHover(null);
                }}
              />
            )}
          </>
        )}
      </svg>
    </div>
  );
};
