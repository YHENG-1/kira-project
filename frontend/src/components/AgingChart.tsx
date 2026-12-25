// AR / AP Aging's five bars, drawn as Kira draws them (its AgingChartComponent): one gradient a
// bucket, from mint for Current to salmon for the oldest; hovering one leaves the others grey.
// Labels in full on a large card, and "1-30" over "Days" on a medium or small one.
import React from "react";
import { moneyFormat, ticks, useWidth } from "./KiraChart";

export const AGING_BUCKETS = ["Current", "1-30 Days", "31-60 Days", "61-90 Days", "Older"];
const SHORT = ["Current", "1-30", "31-60", "61-90", "Older"];
const SECOND = ["", "Days", "Days", "Days", ""];
/** Top and bottom colour of each bucket's bar. */
const FILLS: [string, string][] = [
  ["#AEF2DA", "#BEFEF3"],
  ["#FFF2A1", "#FFF2C3"],
  ["#FFD9B5", "#FFDAA1"],
  ["#FFB5A6", "#FFC5CF"],
  ["#FFB5A6", "#FFC5CF"],
];
const INACTIVE = "#D6DBE5";
const LABEL = "#32497f";

/** What the header says over a bucket: "1-30 Days Overdue"; "Current" and "Older" as they are. */
export const agingTitle = (bucket: number) => (AGING_BUCKETS[bucket].endsWith("Days") ? `${AGING_BUCKETS[bucket]} Overdue` : AGING_BUCKETS[bucket]);

let seq = 0;

export function AgingChart({
  amounts,
  size = "l",
  height = 168,
  hideAxis = false,
  hovered,
  onHover,
  onClick,
}: {
  amounts: number[];
  size?: "l" | "m" | "s";
  height?: number;
  hideAxis?: boolean;
  hovered?: number | null;
  onHover?: (bucket: number | null) => void;
  onClick?: (bucket: number) => void;
}) {
  const [ref, width] = useWidth();
  const id = React.useMemo(() => `aging${++seq}`, []);
  const max = Math.max(0, ...amounts);
  const yTicks = max > 0 ? ticks(0, max, 4) : [0];
  // The axis reaches the next step at or above the tallest bar, as Kira' does.
  const step = yTicks.length > 1 ? yTicks[1] - yTicks[0] : max || 1;
  while (yTicks[yTicks.length - 1] < max) yTicks.push(Math.round((yTicks[yTicks.length - 1] + step) * 1e6) / 1e6);
  const top = yTicks[yTicks.length - 1] || 1;
  const fmt = moneyFormat(top, "money");
  const left = hideAxis ? 0 : Math.max(...yTicks.map((t) => fmt(t).length)) * 6 + 10;
  const bottom = hideAxis ? 0 : size === "l" ? 20 : 30;
  const plotW = Math.max(0, width - left);
  const plotH = Math.max(0, height - bottom - 6);
  const band = plotW / 5;
  const barW = band * 0.5;
  const y = (v: number) => 6 + plotH - (v / top) * plotH;
  return (
    <div ref={ref} className="kag-chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Aging by days overdue" onMouseLeave={() => onHover?.(null)}>
          <defs>
            <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={hideAxis ? 1 : 2.5} result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            {FILLS.map(([a, b], i) => (
              <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={a} />
                <stop offset="100%" stopColor={b} />
              </linearGradient>
            ))}
          </defs>
          {!hideAxis &&
            yTicks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke="#D6DBE5" strokeWidth={1} />
                <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fontWeight={500} fill={LABEL}>
                  {fmt(t)}
                </text>
              </g>
            ))}
          {amounts.map((v, i) => {
            const x = left + band * i + (band - barW) / 2;
            const h = Math.max(0, y(0) - y(Math.max(v, 0)));
            const isHovered = hovered === i;
            const lit = hovered === null || hovered === undefined || isHovered;
            return (
              <g key={i}>
                <rect
                  x={x}
                  y={y(0) - h}
                  width={barW}
                  height={h}
                  rx={2}
                  fill={lit ? `url(#${id}-${i})` : INACTIVE}
                  filter={isHovered ? `url(#${id}-glow)` : undefined}
                  className={!hideAxis ? "kag-bar" : undefined}
                  style={!hideAxis ? { transformOrigin: `${x + barW / 2}px ${y(0)}px`, animationDelay: `${i * 35}ms` } : undefined}
                />
                {!hideAxis && (
                  <text x={x + barW / 2} y={height - bottom + 14} textAnchor="middle" fontSize={10} fontWeight={800} fill={LABEL}>
                    {size === "l" ? AGING_BUCKETS[i] : SHORT[i]}
                    {size !== "l" && SECOND[i] && (
                      <tspan x={x + barW / 2} dy={12} fontWeight={500}>
                        {SECOND[i]}
                      </tspan>
                    )}
                  </text>
                )}
                {/* the whole column answers the mouse, as on Kira */}
                <rect
                  x={left + band * i}
                  y={0}
                  width={band}
                  height={height}
                  fill="transparent"
                  style={onClick ? { cursor: "pointer" } : undefined}
                  onMouseEnter={() => onHover?.(i)}
                  onClick={() => onClick?.(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
