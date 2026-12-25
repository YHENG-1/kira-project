// The dashboard's charts, drawn the way Kira draws them (worked out from its pages and its
// shipped chart code): a 32px money axis on the left with four ticks; x labels that fit the
// chart's width (each needs about 6px a character plus 20px, January is always labelled, and
// a second line gives the year: "2026" on charts wider than 570px, "'26" on narrower ones);
// bars with only the selected period in colour; gradient lines with a dot; stacked areas; and,
// on hover, the hovered period selected, a dashed line and, where there is something to list,
// a tooltip.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom";

export type Interval = "month" | "quarter" | "year";
/** True once the element has come into view (a quarter of it on screen), and from then on. */
export function useInView(ref: React.RefObject<HTMLElement>, threshold = 0.25) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") return setSeen(true);
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen, threshold]);
  return seen;
}

export type ChartKind = "bar" | "line" | "stack" | "flow";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const AXIS = 32; // the money axis' width, and the room kept under the plot for the x labels
const TEXT = "#32497f";
const GRID = "#D6DBE5";
const HOVER_LINE = "#98A4BF";
const BAR = { top: "#89E3E9", bottom: "#AEF2D6" };
const BAR_NEGATIVE = { top: "#F6DFAC", bottom: "#FDB9AB" };
const BAR_INACTIVE = "#D6DBE5";
const BAR_HIGHLIGHT = { top: "#6FE7E9", bottom: "#ACF2DC" };
const BAR_SELECTED = { top: "#33E4C5", bottom: "#71F5BB" };
const BAR_SELECTED_NEG = { top: "#FCE6B6", bottom: "#FF997A" };
const LINE = ["#22D6E4", "#71F5BB"];
const LINE_NEGATIVE = ["#FDB9AB", "#F6DFAC"];
const NET_LINE = ["#6B3CF2", "#C533EA"];
/** Stacked areas, one colour per series in turn (Kira' positive palette). */
export const STACK_COLORS = ["#AEF2D6", "#89E3E9", "#22C5CF", "#00868C", "#3ADCA5", "#00C87F", "#00A565", "#159DA5"];
/** Stacked areas when total cash trends down (Kira' warm coral/orange palette). */
export const STACK_NEGATIVE_COLORS = ["#FFD4BF", "#FFA896", "#FF846B", "#F35F47", "#CB4C38", "#D2540D", "#FF711F", "#FF9F6B"];

const parse = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month: m - 1 };
};

// ---------------------------------------------------------------- the x labels, as Kira picks them
function startOfYearIndexes(keys: string[]) {
  return keys.map((k, i) => (parse(k).month === 0 ? i : -1)).filter((i) => i >= 0);
}
function pick(count: number, width: number, starts: number[], labelChars: number, yearOnly: boolean): Set<number> {
  if (!count) return new Set();
  if (yearOnly && starts.length) {
    const fit = Math.max(1, Math.floor(width / ((width <= 570 ? 14 : 24) + 20)));
    if (starts.length <= fit) return new Set(starts);
    const step = Math.ceil(starts.length / fit);
    const out = new Set<number>();
    for (let i = 0; i < starts.length; i += step) out.add(starts[i]);
    return out;
  }
  const fit = Math.max(1, Math.floor(width / (labelChars * 6 + 20)));
  if (count <= fit) return new Set(Array.from({ length: count }, (_, i) => i));
  const step = Math.ceil(count / fit);
  const out = new Set<number>();
  const nearStart = (i: number) => starts.some((s) => Math.abs(i - s) > 0 && Math.abs(i - s) < step);
  for (let i = 0; i < count; i += step) if (!nearStart(i)) out.add(i);
  starts.forEach((s) => out.add(s));
  const lowest = Math.min(...out);
  if (!out.has(0) && lowest > step) out.add(0);
  return out;
}
const yearLabel = (year: number, width: number) => (width <= 570 ? `'${String(year).slice(2)}` : String(year));

/** The x axis' two lines of labels, by index. Supports YYYY-MM keys as well as raw string labels. */
export function axisLabels(keys: string[], interval: Interval, width: number, rawLabels = false, inlineYear = false) {
  const looksIso = !rawLabels && keys.length > 0 && /^\d{4}(-\d{2})?/.test(keys[0]) && !Number.isNaN(parse(keys[0]).year);
  if (!looksIso) {
    const maxLen = Math.max(3, ...keys.map((k) => k.length));
    const shown = pick(keys.length, width, [], Math.min(8, maxLen), false);
    const trim = (k: string) => (k.length > 12 ? `${k.slice(0, 11)}…` : k);
    return {
      top: keys.map((k, i) => (shown.has(i) ? trim(k) : "")),
      bottom: keys.map(() => ""),
    };
  }
  const first = keys.length ? parse(keys[0]).year : 0;
  const last = keys.length ? parse(keys[keys.length - 1]).year : 0;
  const yearOnly = last - first > 3;
  const starts = startOfYearIndexes(keys);
  const name = (key: string) => {
    const { year, month } = parse(key);
    if (yearOnly || interval === "year") return yearLabel(year, width);
    return interval === "quarter" ? `Q${Math.floor(month / 3) + 1}` : MONTHS[month] || key;
  };
  const chars = interval === "quarter" ? 2 : 3;
  // Kira' stacked charts (rv spec §2.2): one line, the year as a suffix — every quarter ("Q3 '24"), and for months
  // the first label and each January ("DEC '25  JAN '26  FEB …").
  if (inlineYear && !yearOnly && interval !== "year") {
    const shownI = pick(keys.length, width, starts, chars + 4, false);
    const firstI = shownI.size ? Math.min(...shownI) : -1;
    const sfx = (k: string) => ` '${String(parse(k).year).slice(2)}`;
    return {
      top: keys.map((k, i) =>
        !shownI.has(i) ? "" : name(k) + (interval === "quarter" || i === firstI || parse(k).month === 0 ? sfx(k) : "")
      ),
      bottom: keys.map(() => ""),
    };
  }
  const shown = pick(keys.length, width, starts, chars, yearOnly);
  const top = keys.map((k, i) => (shown.has(i) ? name(k) : ""));
  // The year line: months and quarters only, under each January (and under the first label).
  let bottom = keys.map(() => "");
  if (!yearOnly && interval !== "year") {
    const years = pick(keys.length, width, starts, chars, true);
    const firstShown = years.size ? Math.min(...years) : -1;
    bottom = keys.map((k, i) => (years.has(i) && (i === firstShown || parse(k).month === 0) ? yearLabel(parse(k).year, width) : ""));
  }
  return { top, bottom };
}

// ---------------------------------------------------------------- the money axis
function tickStep(start: number, stop: number, count: number) {
  const raw = Math.abs(stop - start) / Math.max(1, count);
  if (!raw) return 1;
  let step = Math.pow(10, Math.floor(Math.log10(raw)));
  const error = raw / step;
  if (error >= Math.sqrt(50)) step *= 10;
  else if (error >= Math.sqrt(10)) step *= 5;
  else if (error >= Math.sqrt(2)) step *= 2;
  return step;
}
export function ticks(min: number, max: number, count = 4) {
  if (min === max) return [min];
  const step = tickStep(min, max, count);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
const SUFFIXES = [
  { min: 1e12, div: 1e12, s: "T" },
  { min: 1e9, div: 1e9, s: "B" },
  { min: 1e6, div: 1e6, s: "M" },
  { min: 1e4, div: 1e3, s: "K" },
];
export function moneyFormat(maximum: number, unit: "money" | "months") {
  const suffix = SUFFIXES.find((x) => Math.abs(maximum) >= x.min);
  const fmt = new Intl.NumberFormat("en-MY", unit === "money" ? { style: "currency", currency: "MYR", minimumFractionDigits: 0, maximumFractionDigits: 2 } : { maximumFractionDigits: 1 });
  return (v: number) => (v === 0 ? fmt.format(0) : `${fmt.format(v / (suffix?.div ?? 1))}${suffix?.s ?? ""}`);
}

// ---------------------------------------------------------------- the chart
export type ChartProps = {
  keys: string[];
  interval: Interval;
  kind: ChartKind;
  /** Bars and lines: one value a period (null where there is none). */
  values?: (number | null)[];
  /** Stacked areas: one series each. */
  stacks?: { name: string; values: number[] }[];
  /** Cash flow: what came in and what went out (both positive), and the net line. */
  flow?: { inflow: number[]; outflow: number[]; net: number[] };
  unit?: "money" | "months";
  height?: number;
  /** Draws the shape only, as the Edit page's side panel does. */
  hideAxis?: boolean;
  /** The period shown in colour when nothing is hovered (the last one, unless given). */
  selected?: number;
  /** Bars: every period in colour when nothing is hovered (Kira' range presets: Last 3 Months, YTD…). */
  allSelected?: boolean;
  /** Bars: these periods in colour when nothing is hovered (Kira' customer page: the selected period's months). */
  activeIndexes?: number[];
  onHover?: (index: number | null) => void;
  tooltip?: (index: number) => React.ReactNode;
  /** Lines: the colours along the line, left to right (Kira colours Runway by months left). */
  lineStops?: string[];
  /** Lines: the last real point; after it the line is a projection, dashed over a hatched fill. */
  projectionAfter?: number;
  /** Clicking a period, as on Kira, opens it. */
  onClick?: (index: number) => void;
  /** Treat X-axis keys as raw display strings rather than YYYY-MM period keys. */
  rawLabels?: boolean;
};

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

let gradientSeq = 0;

const rgb = (hex: string) => hex.replace("#", "").match(/\w\w/g)!.map((h) => parseInt(h, 16));
/** The colour a share `t` (0 to 1) of the way along evenly spaced stops. */
export function mixAlong(stops: string[], t: number) {
  if (stops.length === 1) return stops[0];
  const at = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(at));
  const a = rgb(stops[k]);
  const b = rgb(stops[k + 1]);
  const f = at - k;
  return `#${a.map((v, j) => Math.round(v + (b[j] - v) * f).toString(16).padStart(2, "0")).join("")}`;
}

export function KiraChart(props: ChartProps) {
  const { keys, interval, kind, unit = "money", height = 168, hideAxis = false, onHover, tooltip, projectionAfter, onClick, rawLabels = false } = props;
  const [ref, width] = useWidth();
  // Kira starts a chart's animations once it's on screen (the cash-flow net line fades in 1.5s after .5s then).
  const seen = useInView(ref);
  const [hovered, setHovered] = useState<number | null>(null);
  const [mouse, setMouse] = useState<{ cx: number; cy: number; relX: number } | null>(null);
  const id = useMemo(() => `dc${++gradientSeq}`, []);
  useEffect(() => onHover?.(hovered), [hovered]);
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
  const n = keys.length;
  const selected = hovered ?? props.selected ?? n - 1;

  const plotH = hideAxis ? height : height - AXIS;
  const values = props.values || [];
  const stackTotals = (props.stacks || []).length ? keys.map((_, i) => (props.stacks || []).reduce((s, st) => s + (st.values[i] || 0), 0)) : [];
  const flow = props.flow;
  const domainValues =
    kind === "stack" ? stackTotals : kind === "flow" && flow ? [...flow.inflow, ...flow.outflow.map((v) => -v)] : (values.filter((v) => v !== null) as number[]);
  const lo = Math.min(0, ...domainValues);
  const hiRaw = Math.max(0, ...domainValues);
  const flat = lo === 0 && hiRaw === 0;
  const hi = flat ? 1 : hiRaw;
  const y = (v: number) => Math.round(plotH - ((v - lo) / (hi - lo || 1)) * plotH);
  const yTicks = flat ? [0] : ticks(lo, hi, 4);
  const fmt = moneyFormat(Math.max(Math.abs(lo), Math.abs(hi)), unit);

  // Bars: a band per period, half of each band empty.
  const left = hideAxis ? 0 : AXIS;
  const bandStart = hideAxis ? 0 : AXIS / 3;
  const bandEnd = hideAxis ? width : width - AXIS * 1.3;
  const slot = n ? (bandEnd - bandStart) / (n - 0.5) : 0;
  const bandwidth = Math.max(1, Math.round(slot * 0.5));
  const barX = (i: number) => Math.round(left + bandStart + i * slot);
  // Lines: a point per period across the plot, inset so first/last x labels clear Y-axis and right edge.
  const lineStart = hideAxis ? 0 : AXIS + 12;
  const lineEnd = hideAxis ? width : Math.max(lineStart, width - 16);
  const pointX = (i: number) => (n <= 1 ? (lineStart + lineEnd) / 2 : lineStart + ((lineEnd - lineStart) * i) / (n - 1));
  // Stacked area spans flush from axis edge to right edge of plot, while X-axis ticks center inside bands (matches Kira TimeseriesStackedChartComponent).
  const stackX = (i: number) => (n <= 1 ? (left + width) / 2 : left + ((width - left) * i) / (n - 1));
  const stackSlot = n > 0.5 ? (width - left) / (n - 0.5) : 0;
  const stackTickX = (i: number) => (n <= 1 ? (left + width) / 2 : left + stackSlot * 0.25 + i * stackSlot);
  const xOf = (i: number) => (kind === "bar" || kind === "flow" ? barX(i) + bandwidth / 2 : kind === "stack" ? stackX(i) : pointX(i));
  const tickX = (i: number) => (kind === "stack" ? stackTickX(i) : xOf(i));

  const plotW = Math.max(1, width - left);
  const labels = useMemo(() => (width ? axisLabels(keys, interval, plotW, rawLabels) : { top: [], bottom: [] }), [keys, interval, plotW, width, rawLabels]);

  const indexAt = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xOf(i) - px) < Math.abs(xOf(best) - px)) best = i;
    return best;
  };
  const move = (e: React.MouseEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - box.left;
    if (px < left || px > width || !n) {
      setHovered(null);
      setMouse(null);
      return;
    }
    const idx = indexAt(px);
    setHovered(idx);
    setMouse({ cx: box.left + xOf(idx), cy: e.clientY, relX: px });
  };

  const monotoneSegments = (pts: [number, number][]) => {
    if (pts.length < 2) return [];
    const nPts = pts.length;
    const h = new Array<number>(nPts - 1);
    const d = new Array<number>(nPts - 1);
    for (let i = 0; i < nPts - 1; i++) {
      h[i] = pts[i + 1][0] - pts[i][0];
      d[i] = h[i] !== 0 ? (pts[i + 1][1] - pts[i][1]) / h[i] : 0;
    }
    const m = new Array<number>(nPts).fill(0);
    m[0] = d[0];
    m[nPts - 1] = d[nPts - 2];
    for (let i = 1; i < nPts - 1; i++) {
      if (d[i - 1] * d[i] > 0) {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
    for (let i = 0; i < nPts - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
      } else {
        const a = m[i] / d[i];
        const b = m[i + 1] / d[i];
        const t = a * a + b * b;
        if (t > 9) {
          const s = 3 / Math.sqrt(t);
          m[i] = s * a * d[i];
          m[i + 1] = s * b * d[i];
        }
      }
    }
    const segs: [number, number, number, number, number, number, number, number][] = [];
    for (let i = 0; i < nPts - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const dx3 = h[i] / 3;
      segs.push([x0, y0, x0 + dx3, y0 + m[i] * dx3, x1 - dx3, y1 - m[i + 1] * dx3, x1, y1]);
    }
    return segs;
  };
  const linePath = (pts: [number, number][]) => {
    if (!pts.length) return "";
    if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    const segs = monotoneSegments(pts);
    return (
      `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` +
      segs
        .map(
          ([, , c1x, c1y, c2x, c2y, x1, y1]) =>
            `C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`
        )
        .join("")
    );
  };
  const reverseLinePath = (pts: [number, number][]) => {
    if (!pts.length) return "";
    const lastPt = pts[pts.length - 1];
    if (pts.length === 1) return `L${lastPt[0].toFixed(1)},${lastPt[1].toFixed(1)}`;
    const segs = monotoneSegments(pts);
    let out = `L${lastPt[0].toFixed(1)},${lastPt[1].toFixed(1)}`;
    for (let i = segs.length - 1; i >= 0; i--) {
      const [x0, y0, c1x, c1y, c2x, c2y] = segs[i];
      out += `C${c2x.toFixed(1)},${c2y.toFixed(1)} ${c1x.toFixed(1)},${c1y.toFixed(1)} ${x0.toFixed(1)},${y0.toFixed(1)}`;
    }
    return out;
  };
  const segments = (vals: (number | null)[]) => {
    const out: [number, number][][] = [];
    let cur: [number, number][] = [];
    vals.forEach((v, i) => {
      if (v === null || v === undefined) {
        if (cur.length) out.push(cur);
        cur = [];
      } else cur.push([pointX(i), y(v)]);
    });
    if (cur.length) out.push(cur);
    return out;
  };
  const numeric = values.map((v) => (v === null ? null : Number(v)));
  const real = numeric.filter((v) => v !== null) as number[];
  const trendingDown = real.length > 1 && real[real.length - 1] < real[0];
  const lineColors = props.lineStops?.length ? props.lineStops : trendingDown ? LINE_NEGATIVE : LINE;
  const colorAt = (i: number) => mixAlong(lineColors, n > 1 ? i / (n - 1) : 0);

  const tip = hovered !== null && tooltip ? tooltip(hovered) : null;

  return (
    <div ref={ref} className={`dch ${seen ? "seen" : ""}`} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={plotH + (hideAxis ? 0 : AXIS)} role="img" aria-label="Chart" style={{ fontFamily: "'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif" }} onMouseLeave={() => (setHovered(null), setMouse(null))}>
          <defs>
            <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={hideAxis ? 1 : 2.5} result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id={`${id}-bar`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={BAR.bottom} />
              <stop offset="100%" stopColor={BAR.top} />
            </linearGradient>
            <linearGradient id={`${id}-bar-highlight`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={BAR_HIGHLIGHT.bottom} />
              <stop offset="100%" stopColor={BAR_HIGHLIGHT.top} />
            </linearGradient>
            <linearGradient id={`${id}-bar-selected`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={BAR_SELECTED.bottom} />
              <stop offset="100%" stopColor={BAR_SELECTED.top} />
            </linearGradient>
            <linearGradient id={`${id}-neg`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={BAR_NEGATIVE.bottom} />
              <stop offset="100%" stopColor={BAR_NEGATIVE.top} />
            </linearGradient>
            <linearGradient id={`${id}-bar-selected-neg`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={BAR_SELECTED_NEG.bottom} />
              <stop offset="100%" stopColor={BAR_SELECTED_NEG.top} />
            </linearGradient>
            <linearGradient id={`${id}-line`} x1={lineStart} y1="0" x2={lineEnd} y2="0" gradientUnits="userSpaceOnUse">
              {lineColors.map((c, k) => (
                <stop key={k} offset={`${(k * 100) / Math.max(1, lineColors.length - 1)}%`} stopColor={c} />
              ))}
            </linearGradient>
            <linearGradient id={`${id}-cover`} x1={lineStart} y1="0" x2={lineEnd} y2="0" gradientUnits="userSpaceOnUse">
              {lineColors.map((c, k) => (
                <stop key={k} offset={`${(k * 100) / Math.max(1, lineColors.length - 1)}%`} stopColor={c} stopOpacity={0.4} />
              ))}
            </linearGradient>
            {/* Kira' visx pattern for the projection: 8px diagonal lines, white 3px, square caps. */}
            <pattern id={`${id}-stripes`} width={8} height={8} patternUnits="userSpaceOnUse">
              <path d="M 0,8 l 8,-8 M -2,2 l 4,-4 M 6,10 l 4,-4" stroke="white" strokeWidth={3} strokeLinecap="square" />
            </pattern>
            <linearGradient id={`${id}-net`} x1={left} y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={NET_LINE[0]} />
              <stop offset="100%" stopColor={NET_LINE[1]} />
            </linearGradient>
          </defs>

          {!hideAxis &&
            yTicks.map((t) => (
              <g key={`g${t}`}>
                <line x1={AXIS} x2={width} y1={y(t) + 0.5} y2={y(t) + 0.5} stroke={GRID} strokeWidth={1} />
                <text x={AXIS} dx="-0.5em" y={y(t)} dy="0.3em" textAnchor="end" fontSize={10} fontWeight={500} fill={TEXT} fontFamily="'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif">
                  {fmt(t)}
                </text>
              </g>
            ))}

          {kind === "bar" &&
            numeric.map((v, i) => {
              const value = v || 0;
              const zero = y(0);
              const h = Math.max(value ? 0.5 : 0, Math.abs(y(value) - zero));
              const isHovered = hovered === i;
              const active =
                hovered !== null ? i === hovered : props.activeIndexes ? props.activeIndexes.includes(i) : props.allSelected ? true : i === selected;
              const fill = !active
                ? BAR_INACTIVE
                : value < 0
                  ? isHovered
                    ? `url(#${id}-bar-selected-neg)`
                    : `url(#${id}-neg)`
                  : isHovered
                    ? `url(#${id}-bar-selected)`
                    : `url(#${id}-bar)`;
              const r = bandwidth > 4 ? 2 : 1;
              return (
                <rect
                  key={i}
                  x={barX(i)}
                  y={value < 0 ? zero : zero - h}
                  width={bandwidth}
                  height={h}
                  rx={r}
                  ry={r}
                  fill={fill}
                  filter={isHovered ? `url(#${id}-glow)` : undefined}
                  className={!hideAxis ? "dch-bar" : undefined}
                  style={!hideAxis ? { transformOrigin: `${barX(i) + bandwidth / 2}px ${zero}px`, animationDelay: `${Math.min(i * 18, 220)}ms` } : undefined}
                />
              );
            })}

          {kind === "flow" &&
            flow &&
            keys.map((_, i) => {
              const zero = y(0);
              const up = Math.abs(y(flow.inflow[i] || 0) - zero);
              const down = Math.abs(y(-(flow.outflow[i] || 0)) - zero);
              const r = bandwidth > 4 ? 2 : 1;
              const isHovered = hovered === i;
              const style = !hideAxis ? { transformOrigin: `${barX(i) + bandwidth / 2}px ${zero}px`, animationDelay: `${Math.min(i * 18, 220)}ms` } : undefined;
              return (
                <g key={i} filter={isHovered ? `url(#${id}-glow)` : undefined}>
                  {up > 0 && (
                    <rect
                      x={barX(i)}
                      y={zero - up}
                      width={bandwidth}
                      height={up}
                      rx={r}
                      fill={isHovered ? `url(#${id}-bar-selected)` : `url(#${id}-bar)`}
                      className={!hideAxis ? "dch-bar" : undefined}
                      style={style}
                    />
                  )}
                  {down > 0 && (
                    <rect
                      x={barX(i)}
                      y={zero}
                      width={bandwidth}
                      height={down}
                      rx={r}
                      fill={isHovered ? `url(#${id}-bar-selected-neg)` : `url(#${id}-neg)`}
                      className={!hideAxis ? "dch-bar" : undefined}
                      style={style}
                    />
                  )}
                </g>
              );
            })}

          {kind === "flow" && flow && (() => {
            const nlo = Math.min(0, ...flow.net);
            const nhi = Math.max(0, ...flow.net) || (nlo === 0 ? 1 : 0);
            const ny = (v: number) => plotH - ((v - nlo) / (nhi - nlo || 1)) * plotH;
            const nfmt = moneyFormat(Math.max(Math.abs(nlo), Math.abs(nhi)), "money");
            const pts = flow.net.map((v, i) => [barX(i) + bandwidth / 2, ny(v)] as [number, number]);
            return (
              <g className={!hideAxis ? "dch-flow-net" : undefined}>
                <path d={linePath(pts)} fill="transparent" stroke={`url(#${id}-net)`} strokeWidth={2} />
                {hovered !== null && pts[hovered] && (
                  <circle cx={pts[hovered][0]} cy={pts[hovered][1]} r={4} fill={NET_LINE[1]} stroke="#fff" strokeWidth={1.5} pointerEvents="none" />
                )}
                {!hideAxis &&
                  ticks(nlo, nhi, 4).map((t) => (
                    <text key={`r${t}`} x={width - AXIS} dx="0.5em" y={ny(t)} dy="0.3em" textAnchor="start" fontSize={10} fontWeight={500} fill={TEXT} fontFamily="'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif">
                      {nfmt(t)}
                    </text>
                  ))}
              </g>
            );
          })()}

          {kind === "line" &&
            (() => {
              // Real points, then (dashed, over a hatched fill) the projection after them.
              const cut = projectionAfter ?? n - 1;
              const parts = [
                { vals: numeric.map((v, i) => (i <= cut ? v : null)), projected: false },
                { vals: numeric.map((v, i) => (i >= cut ? v : null)), projected: true },
              ];
              return (
                <g className={!hideAxis ? "dch-line-anim" : undefined}>
                  {parts.map(({ vals, projected }) =>
                    segments(vals).map((pts, s) => {
                      if (pts.length < 2 && projected) return null;
                      const area = `${linePath(pts)}L${pts[pts.length - 1][0]},${y(0)}L${pts[0][0]},${y(0)}Z`;
                      const mask = `${id}-mask-${projected ? "p" : "r"}${s}`;
                      return (
                        <g key={`${projected}${s}`}>
                          {projected ? (
                            <>
                              <mask id={mask}>
                                <path d={area} fill={`url(#${id}-stripes)`} />
                              </mask>
                              <rect x={0} y={0} width={width} height={plotH} fill={`url(#${id}-cover)`} mask={`url(#${mask})`} />
                            </>
                          ) : (
                            <path d={area} fill={`url(#${id}-cover)`} />
                          )}
                          <path d={linePath(pts)} fill="none" stroke={`url(#${id}-line)`} strokeWidth={3} strokeLinecap="round" strokeDasharray={projected ? 4 : undefined} />
                        </g>
                      );
                    })
                  )}
                </g>
              );
            })()}

          {kind === "stack" &&
            (() => {
              const stacks = props.stacks || [];
              const totals = keys.map((_, i) => stacks.reduce((s, st) => s + (st.values[i] || 0), 0));
              const stackDown = totals.length > 1 && totals[0] > totals[totals.length - 1];
              const palette = stackDown ? STACK_NEGATIVE_COLORS : STACK_COLORS;
              const base = keys.map(() => 0);
              const layers = stacks.map((st, s) => {
                const lower = [...base];
                st.values.forEach((v, i) => (base[i] += v || 0));
                const topVals = [...base];
                const top = topVals.map((v, i) => [stackX(i), y(v)] as [number, number]);
                const bottom = lower.map((v, i) => [stackX(i), y(v)] as [number, number]);
                const empty = st.values.every((v) => !v);
                return { name: st.name, color: palette[s % palette.length], topVals, d: `${linePath(top)}${reverseLinePath(bottom)}Z`, empty };
              });
              return (
                <g className={!hideAxis ? "dch-line-anim" : undefined}>
                  {layers.map((l) => (!l.empty ? <path key={l.name} d={l.d} fill={l.color} /> : null))}
                  {hovered !== null &&
                    layers.map((l) =>
                      !l.empty ? (
                        <circle
                          key={`${l.name}-pt`}
                          cx={stackX(hovered)}
                          cy={y(l.topVals[hovered] || 0)}
                          r={4}
                          fill={l.color}
                          stroke="#fff"
                          strokeWidth={1.5}
                          filter={`url(#${id}-glow)`}
                          pointerEvents="none"
                        />
                      ) : null
                    )}
                </g>
              );
            })()}

          {hovered !== null && kind !== "bar" && (
            <line x1={xOf(hovered)} x2={xOf(hovered)} y1={0} y2={plotH} stroke={HOVER_LINE} strokeWidth={1} strokeDasharray="2,2" pointerEvents="none" />
          )}
          {kind === "line" && real.length > 0 && (() => {
            const want = hovered ?? props.selected ?? projectionAfter ?? n - 1;
            const i = numeric[want] !== null && numeric[want] !== undefined ? want : numeric.map((v, k) => (v === null ? -1 : k)).filter((k) => k >= 0).pop()!;
            return (
              <circle
                cx={pointX(i)}
                cy={y(numeric[i] as number)}
                r={hovered !== null ? 6 : 5}
                fill={colorAt(i)}
                stroke="#fff"
                strokeWidth={2}
                filter={hovered !== null ? `url(#${id}-glow)` : undefined}
                className={!hideAxis ? "dch-dot-anim" : undefined}
                pointerEvents="none"
              />
            );
          })()}

          {!hideAxis &&
            keys.map((k, i) => (
              <g key={`x${k}`} transform={`translate(${tickX(i)},${plotH})`}>
                {labels.top[i] && (
                  <text y={0} dy="1.05em" textAnchor="middle" fontSize={10} fontWeight={800} fill={TEXT} fontFamily="'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif">
                    {labels.top[i]}
                  </text>
                )}
                {labels.bottom[i] && (
                  <text y={13} dy="1.05em" textAnchor="middle" fontSize={10} fontWeight={400} fill={TEXT} fontFamily="'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif">
                    {labels.bottom[i]}
                  </text>
                )}
              </g>
            ))}

          <rect
            x={left}
            y={0}
            width={Math.max(0, width - left)}
            height={plotH}
            fill="transparent"
            onMouseMove={move}
            style={onClick ? { cursor: "pointer" } : undefined}
            onClick={(e) => {
              if (!onClick || !n) return;
              const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              const px = e.clientX - box.left;
              if (px >= left && px <= width) onClick(indexAt(px));
            }}
          />
        </svg>
      )}
      {tip &&
        mouse &&
        ReactDOM.createPortal(
          <div
            className={`dch-tip${mouse.relX > width / 2 ? " align-left" : ""}`}
            style={{
              left: mouse.relX > width / 2 ? Math.max(12, mouse.cx - 12) : Math.min(window.innerWidth - 250, mouse.cx + 12),
              top: Math.max(12, Math.min(window.innerHeight - 160, mouse.cy - 16)),
              transform: mouse.relX > width / 2 ? "translateX(-100%)" : undefined,
            }}
          >
            {tip}
          </div>,
          document.body
        )}
    </div>
  );
}

/** Stacked vertical bar chart in Kira' TimeseriesStackedChartComponent style (glow hover + interactive pill legend). */
/** A bar segment with separate top and bottom corner radii. */
function segPath(x: number, y: number, w: number, h: number, rt: number, rb: number) {
  rt = Math.min(rt, w / 2, h / 2);
  rb = Math.min(rb, w / 2, Math.max(0, h - rt));
  return `M${x},${y + rt}Q${x},${y} ${x + rt},${y}H${x + w - rt}Q${x + w},${y} ${x + w},${y + rt}V${y + h - rb}Q${x + w},${y + h} ${x + w - rb},${y + h}H${x + rb}Q${x},${y + h} ${x},${y + h - rb}Z`;
}

export function KiraStackedBarChart({
  keys,
  interval,
  series,
  height = 240,
  formatValue = (v) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v),
  onClick,
  onSegmentClick,
  onLegendClick,
  selected,
  showLegend = true,
}: {
  keys: string[];
  interval: Interval;
  series: { name: string; color: string; values: number[] }[];
  height?: number;
  formatValue?: (v: number) => string;
  onClick?: (index: number) => void;
  /** A segment click: the column and the series (Kira opens that category/party for that bucket). */
  onSegmentClick?: (index: number, series: number) => void;
  /** A legend item click (Kira opens that category/party for the selected bucket). */
  onLegendClick?: (series: number) => void;
  /** The selected bucket (0.8 opacity with a glow; the rest 0.3). Defaults to the last. */
  selected?: number;
  showLegend?: boolean;
}) {
  const [ref, width] = useWidth();
  // Kira starts a chart's animations once it's on screen (the cash-flow net line fades in 1.5s after .5s then).
  const seen = useInView(ref);
  const [hoveredCol, setHoveredCol] = useState<number | null>(null);
  const [hoveredSeries, setHoveredSeries] = useState<number | null>(null);
  const [mouse, setMouse] = useState<{ cx: number; cy: number; relX: number } | null>(null);
  const id = useMemo(() => `dsb${++gradientSeq}`, []);

  useEffect(() => {
    if (hoveredCol === null) return;
    const dismiss = () => {
      setHoveredCol(null);
      setMouse(null);
    };
    window.addEventListener("wheel", dismiss, { passive: true });
    window.addEventListener("scroll", dismiss, { passive: true, capture: true });
    return () => {
      window.removeEventListener("wheel", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [hoveredCol !== null]);

  const n = keys.length;
  const colTotals = keys.map((_, i) => series.reduce((s, r) => s + Math.max(0, r.values[i] || 0), 0));
  const maxVal = Math.max(0, ...colTotals);
  const yTicks = maxVal > 0 ? ticks(0, maxVal, 4) : [0];
  const step = yTicks.length > 1 ? yTicks[1] - yTicks[0] : maxVal || 1;
  while (yTicks[yTicks.length - 1] < maxVal) yTicks.push(Math.round((yTicks[yTicks.length - 1] + step) * 1e6) / 1e6);
  const top = yTicks[yTicks.length - 1] || 1;
  const fmt = moneyFormat(top, "money");
  const plotH = Math.max(20, height - 32);
  // Negative amounts hang below $0 in orange (Kira' neg-bar-fill); the axis reaches down to the most negative column.
  const negTotals = keys.map((_, i) => series.reduce((s, r) => s + Math.min(0, r.values[i] || 0), 0));
  const minVal = Math.min(0, ...negTotals);
  const span = top - minVal || 1;
  const y = (v: number) => plotH - ((v - minVal) / span) * plotH;

  const bandStart = AXIS / 3;
  const bandEnd = Math.max(bandStart + 10, width - AXIS * 1.2);
  const slot = n ? (bandEnd - bandStart) / (n - 0.5) : 0;
  const barW = Math.max(2, Math.round(slot * 0.54));
  const barX = (i: number) => Math.round(AXIS + bandStart + i * slot);
  const labels = useMemo(() => (width ? axisLabels(keys, interval, width, false, true) : { top: [], bottom: [] }), [keys, interval, width]);

  const selCol = selected ?? keys.length - 1;
  void hoveredCol;
  void mouse;
  const summaryFmt = moneyFormat(maxVal, "money");

  return (
    <div>
      <div ref={ref} className={`dch ${seen ? "seen" : ""}`} style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label="Stacked breakdown chart"
            style={{ fontFamily: "'Avenir', 'Avenir Next', Helvetica, Arial, sans-serif" }}
            onMouseLeave={() => {
              setHoveredCol(null);
              setMouse(null);
            }}
          >
            <defs>
              <linearGradient id={`${id}-neg`} x1="0%" y1="0%" x2="100%" y2="100%" gradientTransform="rotate(33)">
                <stop offset="0%" stopColor="#FFB466" />
                <stop offset="100%" stopColor="#FFBE6D" />
              </linearGradient>
              <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation={2.5} result="coloredBlur" />
                <feMerge>
                  <feMergeNode in="coloredBlur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {yTicks.map((t) => (
              <g key={`g${t}`}>
                <line x1={AXIS} x2={width} y1={y(t) + 0.5} y2={y(t) + 0.5} stroke={GRID} strokeWidth={1} />
                <text x={AXIS} dx="-0.5em" y={y(t)} dy="0.3em" textAnchor="end" fontSize={10} fontWeight={500} fill={TEXT}>
                  {fmt(t)}
                </text>
              </g>
            ))}
            {keys.map((k, i) => {
              let acc = 0;
              const nonZero = series.map((s, si) => ({ s, si, v: Math.max(0, s.values[i] || 0) })).filter((x) => x.v > 0);
              const isSel = i === selCol;
              const colTopY = y(colTotals[i] || 0);
              const hv = hoveredSeries !== null ? series[hoveredSeries]?.values[i] || 0 : 0;
              const negs = series.map((s, si) => ({ s, si, v: Math.min(0, s.values[i] || 0) })).filter((x) => x.v < 0);
              let down = 0;
              return (
                <g key={k}>
                  {negs.map(({ s, si, v }) => {
                    const from = y(down);
                    down += v;
                    const h = Math.max(2, y(down) - from);
                    return (
                      <rect
                        key={`neg-${s.name}-${i}`}
                        x={barX(i)}
                        y={from}
                        width={barW}
                        height={h}
                        rx={1}
                        fill={`url(#${id}-neg)`}
                        fillOpacity={hoveredSeries === si ? 1 : i === selCol ? 0.8 : 0.5}
                        style={{ cursor: onSegmentClick || onClick ? "pointer" : undefined }}
                        onMouseEnter={() => setHoveredSeries(si)}
                        onMouseLeave={() => setHoveredSeries(null)}
                        onClick={() => (onSegmentClick ? onSegmentClick(i, si) : onClick?.(i))}
                      />
                    );
                  })}
                  {nonZero.map(({ s, si, v }, pos) => {
                    const prevY = y(acc);
                    acc += v;
                    const curY = y(acc);
                    // 2px gaps between segments; 3px corners on the outer ends only (rv spec §1.2).
                    const top = pos === nonZero.length - 1;
                    const bottom = pos === 0;
                    const h = Math.max(1, prevY - curY - (top ? 0 : 2));
                    const on = hoveredSeries === si;
                    return (
                      <path
                        key={`${s.name}-${i}`}
                        d={segPath(barX(i), curY + (top ? 0 : 2), barW, h, top ? 3 : 0, bottom ? 3 : 0)}
                        fill={s.color}
                        fillOpacity={on ? 1 : isSel ? 0.8 : 0.3}
                        filter={isSel && !on ? `url(#${id}-glow)` : undefined}
                        className="dch-bar"
                        style={{
                          transformOrigin: `${barX(i) + barW / 2}px ${plotH}px`,
                          animationDelay: `${Math.min(i * 18, 220)}ms`,
                          cursor: onSegmentClick || onClick ? "pointer" : undefined,
                          transition: "fill-opacity 150ms",
                        }}
                        onMouseEnter={() => setHoveredSeries(si)}
                        onMouseLeave={() => setHoveredSeries(null)}
                        onClick={() => (onSegmentClick ? onSegmentClick(i, si) : onClick?.(i))}
                      />
                    );
                  })}
                  {hoveredSeries !== null && hv !== 0 && (
                    <text x={barX(i) + barW / 2} y={Math.max(14, colTopY - 8)} textAnchor="middle" fontSize={14} fontWeight={800} fill={TEXT} pointerEvents="none">
                      {moneyFormat(Math.abs(hv), "money")(hv)}
                    </text>
                  )}
                  <g transform={`translate(${barX(i) + barW / 2},${plotH})`}>
                    {labels.top[i] && (
                      <text y={0} dy="1.5em" textAnchor="middle" fontSize={10} fontWeight={800} fill={TEXT}>
                        {labels.top[i]}
                      </text>
                    )}
                    {labels.bottom[i] && (
                      <text y={14} dy="1.5em" textAnchor="middle" fontSize={10} fontWeight={400} fill={TEXT}>
                        {labels.bottom[i]}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {showLegend && series.length > 0 && (
        <div className="dch-legend">
          {series.map((s, si) => (
            <button
              type="button"
              key={s.name}
              className={`dch-legend-pill ${hoveredSeries === si ? "active" : ""}`}
              onMouseEnter={() => setHoveredSeries(si)}
              onMouseLeave={() => setHoveredSeries(null)}
              onClick={() => onLegendClick?.(si)}
            >
              {/* Kira: a series with any negative amount in the window gets its bottom half in orange. */}
              <i style={{ background: s.values.some((v) => v < 0) ? `linear-gradient(${s.color} 50%, #FFB466 50%)` : s.color }} />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Grouped gradient or per-category colored SVG bar chart with Kira GlowFilter and frosted portal tooltips. */
export function KiraGroupedBarChart({
  keys,
  series,
  barColors,
  height = 240,
  formatValue = (v) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v),
  rawLabels = false,
  onClick,
}: {
  keys: string[];
  series: { name: string; topColor: string; bottomColor: string; selTopColor?: string; selBottomColor?: string; values: number[] }[];
  barColors?: string[];
  height?: number;
  formatValue?: (v: number) => string;
  rawLabels?: boolean;
  onClick?: (index: number) => void;
}) {
  const [ref, width] = useWidth();
  // Kira starts a chart's animations once it's on screen (the cash-flow net line fades in 1.5s after .5s then).
  const seen = useInView(ref);
  const [hovered, setHovered] = useState<number | null>(null);
  const [mouse, setMouse] = useState<{ cx: number; cy: number; relX: number } | null>(null);
  const id = useMemo(() => `dgb${++gradientSeq}`, []);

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

  const allVals = series.flatMap((s) => s.values);
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(0, ...allVals) || (minVal === 0 ? 1 : 0);
  const yTicks = ticks(minVal, maxVal, 4);
  const fmt = moneyFormat(Math.max(Math.abs(minVal), Math.abs(maxVal)), "money");
  const axisW = 36;
  const plotH = Math.max(20, height - 28);
  const y = (v: number) => 6 + plotH - ((v - minVal) / (maxVal - minVal || 1)) * (plotH - 6);
  const zero = y(0);
  const n = Math.max(1, keys.length);
  const slot = width > axisW ? (width - axisW) / n : 0;
  const sCount = Math.max(1, series.length);
  const gap = sCount > 1 ? Math.max(2, Math.min(6, slot * 0.08)) : 0;
  const barW = Math.max(3, Math.min(sCount === 1 ? 42 : 24, (slot * 0.62 - gap * (sCount - 1)) / sCount));
  const groupW = barW * sCount + gap * (sCount - 1);
  const labels = useMemo(() => (width ? axisLabels(keys, "month", width, rawLabels) : { top: [], bottom: [] }), [keys, width, rawLabels]);

  return (
    <div ref={ref} className={`dch ${seen ? "seen" : ""}`} style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Comparison bar chart"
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
            {series.map((s, si) => (
              <React.Fragment key={si}>
                <linearGradient id={`${id}-s${si}`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor={s.bottomColor} />
                  <stop offset="100%" stopColor={s.topColor} />
                </linearGradient>
                <linearGradient id={`${id}-s${si}-sel`} x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor={s.selBottomColor || s.bottomColor} />
                  <stop offset="100%" stopColor={s.selTopColor || s.topColor} />
                </linearGradient>
              </React.Fragment>
            ))}
          </defs>
          {yTicks.map((t) => (
            <g key={`g${t}`}>
              <line x1={axisW} x2={width} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={axisW - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fontWeight={500} fill={TEXT}>
                {fmt(t)}
              </text>
            </g>
          ))}
          {hovered !== null && (
            <line x1={axisW + hovered * slot + slot / 2} x2={axisW + hovered * slot + slot / 2} y1={6} y2={plotH} stroke={HOVER_LINE} strokeWidth={1} strokeDasharray="2,2" pointerEvents="none" />
          )}
          {keys.map((k, i) => {
            const cx = axisW + i * slot + slot / 2;
            const x0 = cx - groupW / 2;
            const isHovered = hovered === i;
            const dimmed = hovered !== null && !isHovered;
            return (
              <g key={`${k}-${i}`}>
                {series.map((s, si) => {
                  const val = s.values[i] || 0;
                  const bx = x0 + si * (barW + gap);
                  const h = Math.max(val ? 1 : 0, Math.abs(y(val) - zero));
                  const barFill = dimmed
                    ? BAR_INACTIVE
                    : barColors?.[i]
                      ? barColors[i]
                      : isHovered
                        ? `url(#${id}-s${si}-sel)`
                        : `url(#${id}-s${si})`;
                  return (
                    <rect
                      key={si}
                      x={bx}
                      y={val < 0 ? zero : zero - h}
                      width={barW}
                      height={h}
                      rx={barW > 4 ? 2.5 : 1.5}
                      fill={barFill}
                      filter={isHovered ? `url(#${id}-glow)` : undefined}
                      className="dch-bar"
                      style={{ transformOrigin: `${bx + barW / 2}px ${zero}px`, animationDelay: `${Math.min(i * 22, 220)}ms` }}
                    />
                  );
                })}
                {labels.top[i] && (
                  <text x={cx} y={plotH + 15} textAnchor="middle" fontSize={10} fontWeight={isHovered ? 800 : 600} fill={TEXT}>
                    {labels.top[i]}
                  </text>
                )}
                <rect
                  x={axisW + i * slot}
                  y={0}
                  width={slot}
                  height={height}
                  fill="transparent"
                  style={onClick ? { cursor: "pointer" } : undefined}
                  onMouseMove={(e) => {
                    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHovered(i);
                    setMouse({ cx: box.left + cx, cy: e.clientY, relX: cx });
                  }}
                  onClick={() => onClick?.(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {hovered !== null &&
        mouse &&
        ReactDOM.createPortal(
          <div
            className={`dch-tip${mouse.relX > width / 2 ? " align-left" : ""}`}
            style={{
              left: mouse.relX > width / 2 ? Math.max(12, mouse.cx - 12) : Math.min(window.innerWidth - 250, mouse.cx + 12),
              top: Math.max(12, Math.min(window.innerHeight - 160, mouse.cy - 16)),
              transform: mouse.relX > width / 2 ? "translateX(-100%)" : undefined,
            }}
          >
            <div className="dch-tip-list">
              <div>
                <small>{keys[hovered]}</small>
              </div>
              {series.map((s, si) => (
                <div key={s.name} className="dch-tip-account">
                  <span>
                    {s.name} <i style={{ background: barColors?.[hovered] || s.topColor }} />
                  </span>
                  <b>{formatValue(s.values[hovered] || 0)}</b>
                </div>
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
