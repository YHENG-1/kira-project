import React, { useId, useMemo } from "react";

type Size = number | string;
const px = (v: Size | undefined): string | undefined =>
  v === undefined ? undefined : typeof v === "number" ? `${v}px` : v;

export interface SkeletonBarProps {
  width?: Size;
  height?: Size;
  radius?: number | string;
  color?: string;
  marginTop?: number;
  marginBottom?: number;
  paused?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Grey/tinted pulse bar (Blocks-CmEOgY-C.js export `t`):
 * #D6DBE5 background fading 0.3 <-> 1.0 over 2.5s linear infinite.
 * Set `radius` to height/2 (or `pill`) for 2D cylindrical stadium placeholders.
 */
export const SkeletonBar: React.FC<SkeletonBarProps> = ({
  width = "100%",
  height = 14,
  radius = 4,
  color = "#D6DBE5",
  marginTop = 0,
  marginBottom = 0,
  paused = false,
  className = "",
  style,
}) => {
  const h = px(height);
  const r =
    radius === "pill"
      ? "9999px"
      : typeof radius === "number"
      ? `${radius}px`
      : radius;
  return (
    <div
      aria-hidden="true"
      className={`kira-skel-bar ${className}`}
      style={{
        width: px(width),
        height: h,
        minHeight: h,
        marginTop: `${marginTop}px`,
        marginBottom: `${marginBottom}px`,
        borderRadius: r,
        backgroundColor: color,
        animationPlayState: paused ? "paused" : undefined,
        ...style,
      }}
    />
  );
};

/** Grey cylindrical pill shorthand (border-radius: 9999px). */
export const SkeletonPill: React.FC<Omit<SkeletonBarProps, "radius">> = (props) => (
  <SkeletonBar radius="pill" {...props} />
);

/** Circular pulse placeholder (Blocks-CmEOgY-C.js export `n`). */
export const SkeletonCircle: React.FC<{
  size?: number;
  color?: string;
  paused?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ size = 32, color = "#D6DBE5", paused = false, className = "", style }) => (
  <div
    aria-hidden="true"
    className={`kira-skel-circle ${className}`}
    style={{
      width: `${size}px`,
      height: `${size}px`,
      backgroundColor: color,
      animationPlayState: paused ? "paused" : undefined,
      ...style,
    }}
  />
);

export interface SkeletonShimmerProps {
  width?: Size;
  height?: Size;
  borderRadius?: Size;
  backgroundColor?: string;
  shineColor?: string;
  margin?: string;
  display?: React.CSSProperties["display"];
  randomWidthRange?: number;
  durationSeconds?: number;
  paused?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Sweeping light shimmer block (Blocks-CmEOgY-C.js export `i`):
 * 0.75s linear infinite sweep from -100% -> 400%.
 */
export const SkeletonShimmer: React.FC<SkeletonShimmerProps> = ({
  width = "100%",
  height = 16,
  borderRadius = 4,
  backgroundColor = "#D6DBE5",
  shineColor = "rgba(255, 255, 255, 0.25)",
  margin,
  display = "inline-block",
  randomWidthRange,
  durationSeconds = 0.75,
  paused = false,
  className = "",
  style,
}) => {
  const computedWidth = useMemo(() => {
    const raw = px(width);
    if (!randomWidthRange || !raw) return raw;
    const match = /^(\d+(?:\.\d+)?)(px|%|em|rem)$/.exec(raw);
    if (!match) return raw;
    const val = parseFloat(match[1]);
    const offset = Math.floor(Math.random() * randomWidthRange);
    return `${Math.max(12, val - offset)}${match[2]}`;
  }, [width, randomWidthRange]);

  return (
    <div
      aria-hidden="true"
      className={`kira-skel-shimmer ${className}`}
      style={{
        width: computedWidth,
        height: px(height),
        margin,
        display,
        borderRadius: px(borderRadius),
        backgroundColor,
        backgroundImage: `linear-gradient(to right, transparent 0%, ${shineColor} 50%, transparent 100%)`,
        animationDuration: `${durationSeconds}s`,
        animationPlayState: paused ? "paused" : undefined,
        ...style,
      }}
    />
  );
};

/** Circular clipping shimmer (Blocks-CmEOgY-C.js export `a`). */
export const SkeletonShimmerCircle: React.FC<Omit<SkeletonShimmerProps, "height" | "borderRadius"> & { size?: number }> = ({
  size = 32,
  ...rest
}) => (
  <SkeletonShimmer
    width={size}
    height={size}
    borderRadius="50%"
    style={{ clipPath: `circle(${size / 2}px at center)`, ...rest.style }}
    {...rest}
  />
);

/** Kira LoadingTableCell (LoadingTableCell-DSdevHg9.js). */
export const LoadingTableCell: React.FC<{ className?: string; randomWidthRange?: number; width?: Size }> = ({
  className = "",
  randomWidthRange,
  width = "100%",
}) => (
  <SkeletonShimmer
    width={width}
    height={20}
    borderRadius={4}
    backgroundColor="#D6DBE5"
    shineColor="rgba(255, 255, 255, 0.2)"
    randomWidthRange={randomWidthRange}
    className={className}
  />
);

/** Kira GlowLoadingBlock (GlowLoadingBlock-BPEWM-iV.js). */
export const GlowLoadingBlock: React.FC<SkeletonShimmerProps> = (props) => (
  <SkeletonShimmer
    borderRadius={8}
    backgroundColor="rgba(255, 255, 255, 0.5)"
    shineColor="rgba(95, 161, 255, 0.2)"
    {...props}
  />
);

const CHART_HEIGHTS = [0.46, 0.58, 0.42, 0.68, 0.54, 0.74, 0.62, 0.82, 0.71, 0.88, 0.76, 0.92];

/**
 * Ghost SVG bars + smooth trend curve with sweeping shimmer (BreakdownChartLoadingSkeleton-C_OWf7ia.js).
 */
export const BreakdownChartLoadingSkeleton: React.FC<{ height?: number; className?: string }> = ({
  height = 160,
  className = "",
}) => {
  const gradId = useId().replace(/:/g, "");
  const w = 480;
  const padX = 12;
  const usableW = w - padX * 2;
  const barStep = usableW / CHART_HEIGHTS.length;
  const barW = Math.max(10, barStep * 0.54);
  const topPad = 14;
  const bottomY = height - 10;
  const spanY = bottomY - topPad;

  const linePath = CHART_HEIGHTS.map((ratio, idx) => {
    const cx = padX + idx * barStep + barW / 2;
    const cy = bottomY - ratio * spanY * 0.88;
    return `${idx === 0 ? "M" : "L"}${cx.toFixed(1)},${cy.toFixed(1)}`;
  }).join(" ");

  return (
    <div
      role="status"
      aria-label="Loading chart"
      className={`kira-skel-chart ${className}`}
      style={{ height: `${height}px` }}
    >
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${w} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D6DBE5" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#EAEDF2" stopOpacity="0.45" />
          </linearGradient>
        </defs>
        {CHART_HEIGHTS.map((ratio, i) => {
          const bh = Math.max(8, ratio * spanY);
          const x = padX + i * barStep + (barStep - barW) / 2;
          const y = bottomY - bh;
          return <rect key={i} x={x} y={y} width={barW} height={bh} rx={4} fill={`url(#${gradId})`} />;
        })}
        <path d={linePath} fill="none" stroke="#C1C8D9" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" opacity={0.65} />
      </svg>
      <div className="kira-skel-chart-sweep" aria-hidden="true" />
    </div>
  );
};

function smoothSpline(pts: { x: number; y: number }[]): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/** Kira TimeseriesBarChart loading skeleton (TimeseriesBarChart-Cqav5A30.js `M`). */
export const TimeseriesBarLoadingSkeleton: React.FC<{ height?: number; className?: string }> = ({
  height = 160,
  className = "",
}) => {
  const gradId = useId().replace(/:/g, "");
  const w = 480;
  const count = 12;
  const step = w / count;
  const gap = step * 0.5;
  const ratios = useMemo(
    () => Array.from({ length: count }, (_, i) => Math.max(0.15, Math.min(0.85, 0.3 + Math.sin(i * 0.9) * 0.25 + Math.cos(i * 1.3) * 0.2 + 0.3))),
    []
  );
  return (
    <div role="status" aria-label="Loading bar chart" className={`kira-skel-chart ${className}`} style={{ height: `${height}px` }}>
      <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D6DBE5" />
            <stop offset="100%" stopColor="#F5F6F9" />
          </linearGradient>
        </defs>
        {ratios.map((r, i) => {
          const bh = Math.max(6, height * r);
          return <rect key={i} x={i * step + gap / 2} y={height - bh} width={step * 0.5} height={bh} rx={4} fill={`url(#${gradId})`} />;
        })}
      </svg>
      <div className="kira-skel-chart-sweep" aria-hidden="true" />
    </div>
  );
};

/** Kira TimeseriesLineChart loading skeleton (TimeseriesLineChart-6IcjSmWg.js `R`). */
export const TimeseriesLineLoadingSkeleton: React.FC<{ height?: number; className?: string }> = ({
  height = 160,
  className = "",
}) => {
  const gradId = useId().replace(/:/g, "");
  const w = 480;
  const pts = useMemo(
    () =>
      Array.from({ length: 13 }, (_, i) => ({
        x: (i / 12) * w,
        y: 10 + height * 0.4 - (Math.sin(i * 0.8) * height * 0.25 + Math.cos(i * 1.2) * height * 0.15),
      })),
    [height]
  );
  const strokeD = useMemo(() => smoothSpline(pts), [pts]);
  const areaD = `${strokeD} L${w},${height} L0,${height} Z`;
  return (
    <div role="status" aria-label="Loading line chart" className={`kira-skel-chart ${className}`} style={{ height: `${height}px` }}>
      <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D6DBE5" />
            <stop offset="100%" stopColor="#F5F6F9" />
          </linearGradient>
        </defs>
        <path d={areaD} fill={`url(#${gradId})`} />
        <path d={strokeD} fill="none" stroke="#D6DBE5" strokeWidth={3} strokeLinecap="round" />
      </svg>
      <div className="kira-skel-chart-sweep" aria-hidden="true" />
    </div>
  );
};

/** Kira TimeseriesStackedChartComponent loading skeleton (TimeseriesStackedChartComponent-Cy9D1pIw.js `Ne`). */
export const TimeseriesAreaLoadingSkeleton: React.FC<{ height?: number; className?: string }> = ({
  height = 160,
  className = "",
}) => {
  const gradId = useId().replace(/:/g, "");
  const w = 480;
  const pts = useMemo(
    () =>
      Array.from({ length: 13 }, (_, i) => ({
        x: (i / 12) * w,
        y: height * 0.15 + height * 0.5 - (Math.sin(i * 0.7) * height * 0.2 + Math.cos(i * 1.1) * height * 0.15),
      })),
    [height]
  );
  const strokeD = useMemo(() => smoothSpline(pts), [pts]);
  const areaD = `${strokeD} L${w},${height} L0,${height} Z`;
  return (
    <div role="status" aria-label="Loading stacked chart" className={`kira-skel-chart ${className}`} style={{ height: `${height}px` }}>
      <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D6DBE5" />
            <stop offset="100%" stopColor="#F5F6F9" />
          </linearGradient>
        </defs>
        <path d={areaD} fill={`url(#${gradId})`} />
      </svg>
      <div className="kira-skel-chart-sweep" aria-hidden="true" />
    </div>
  );
};

/** Kira Insight / Analysis card loading text lines (`listZeroStates-D4G8pS03.js` `J`). */
export const SkeletonInsightLines: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Loading insights" className="space-y-[18px] py-[12px]">
    {[66, 58, 44, 36].map((pct) => (
      <SkeletonPill key={pct} width={`${pct}%`} height={8} color="#EAEDF2" />
    ))}
  </div>
);

const STATEMENT_SKEL_WIDTHS = ["72%", "58%", "81%", "44%", "66%", "77%", "52%", "69%", "38%", "74%"];

const SkeletonInsightCard: React.FC = () => (
  <div className="kd-card flex flex-col">
    <div style={{ display: "grid", gridTemplateRows: "28px 15px", alignItems: "center", marginBottom: 16 }}>
      <SkeletonBar width={180} height={21.5} color="#EAEDF2" radius={4} />
      <SkeletonBar width={100} height={14.5} color="#F5F6F9" radius={4} />
    </div>
    <SkeletonInsightLines />
  </div>
);

const SkeletonChartCard: React.FC<{ graphic: "area" | "bar" | "breakdown"; hero?: boolean }> = ({ graphic, hero }) => (
  <div className="kd-card flex flex-col">
    <div style={{ display: "grid", gridTemplateRows: "28px 15px", alignItems: "center", marginBottom: 16 }}>
      <SkeletonBar width={hero ? 120 : 140} height={18} color="#EAEDF2" radius={4} />
      <SkeletonBar width={hero ? 100 : 90} height={14} color="#F5F6F9" radius={4} />
    </div>
    <div style={{ width: "100%", height: 200 }}>
      {graphic === "area" ? (
        <TimeseriesAreaLoadingSkeleton height={200} />
      ) : graphic === "breakdown" ? (
        <BreakdownChartLoadingSkeleton height={200} />
      ) : (
        <TimeseriesBarLoadingSkeleton height={200} />
      )}
    </div>
  </div>
);

/** Kira Dashboard Grid Skeleton matching useFetchPortalAndLayout-OhVgVlsY.js (`Xt`):
 * 2 insight cards -> 1 full-width area card -> 3 chart cards (bar, bar, area) -> breakdown + statement/list card. */
export const SkeletonDashboardGrid: React.FC<{ cards?: number }> = () => (
  <div role="status" aria-busy="true" aria-label="Loading dashboard" className="kd-grid kw-grid kira-data-fade">
    <div className="kd-row" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <SkeletonInsightCard />
      <SkeletonInsightCard />
    </div>
    <div className="kd-row" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      <SkeletonChartCard graphic="area" hero />
    </div>
    <div className="kd-row" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
      <SkeletonChartCard graphic="bar" />
      <SkeletonChartCard graphic="bar" />
      <SkeletonChartCard graphic="area" />
    </div>
    <div className="kd-row" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <SkeletonChartCard graphic="breakdown" />
      <div className="kd-card flex flex-col">
        <div style={{ display: "grid", gridTemplateRows: "28px 15px", alignItems: "center", marginBottom: 16 }}>
          <SkeletonBar width={140} height={18} color="#EAEDF2" radius={4} />
          <SkeletonBar width={90} height={14} color="#F5F6F9" radius={4} />
        </div>
        <div className="flex flex-col flex-1" style={{ gap: 18 }}>
          {STATEMENT_SKEL_WIDTHS.map((w, i) => (
            <SkeletonBar key={i} width={w} height={14} color="#EAEDF2" radius={4} />
          ))}
        </div>
      </div>
    </div>
  </div>
);

/** Kira Financial Statements row skeleton (FinancialsApplication-BIY_B7T2.js). */
export const SkeletonStatementRows: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div role="status" aria-busy="true" aria-label="Loading statement" className="space-y-3 py-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center justify-between gap-4 py-1.5">
        <SkeletonPill width={i === 0 || i === rows - 1 ? "34%" : "48%"} height={16} />
        <div className="flex items-center gap-4">
          <SkeletonPill width={72} height={16} />
          <SkeletonPill width={72} height={16} />
        </div>
      </div>
    ))}
  </div>
);

/** Kira List / Activity row skeleton (`radius = height / 2` cylindrical pills). */
export const SkeletonListRows: React.FC<{ rows?: number; withAvatar?: boolean }> = ({
  rows = 5,
  withAvatar = true,
}) => (
  <div role="status" aria-busy="true" aria-label="Loading items" className="space-y-3 py-1">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-3 py-2">
        {withAvatar && <SkeletonCircle size={32} />}
        <div className="flex-1 space-y-1.5 min-w-0">
          <SkeletonPill width={i % 2 === 0 ? "58%" : "44%"} height={14} />
          <SkeletonPill width={i % 2 === 0 ? "76%" : "62%"} height={11} color="#EAEDF2" />
        </div>
        <SkeletonPill width={72} height={14} />
      </div>
    ))}
  </div>
);

/** Kira Ledger / Parties table skeleton rows using LoadingTableCell. */
export const SkeletonTableRows: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 8,
  cols = 5,
}) => (
  <div role="status" aria-busy="true" aria-label="Loading table" className="divide-y divide-[#eaedf2] bg-white">
    {Array.from({ length: rows }).map((_, r) => (
      <div
        key={r}
        className="grid items-center gap-4 px-4 py-3"
        style={{ gridTemplateColumns: `32px repeat(${Math.max(1, cols - 1)}, minmax(0, 1fr))` }}
      >
        <SkeletonCircle size={28} />
        {Array.from({ length: Math.max(1, cols - 1) }).map((__, c) => (
          <LoadingTableCell
            key={c}
            width={c === cols - 2 ? "65%" : c === 0 ? "85%" : "75%"}
          />
        ))}
      </div>
    ))}
  </div>
);

/** Kira PolicyEditorApplication check list skeleton. */
export const SkeletonCheckSidebar: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div role="status" aria-busy="true" aria-label="Loading checks" className="space-y-3 p-2">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-2.5 py-1.5 px-2">
        <SkeletonCircle size={22} />
        <SkeletonPill width={i % 2 === 0 ? "62%" : "48%"} height={13} />
        <div className="flex-1" />
        <SkeletonCircle size={10} color="#EAEDF2" />
      </div>
    ))}
  </div>
);

/** Kira PolicyEditorApplication instruction body skeleton (Yi / _f494da5 in PolicyEditorApplication-CTM3tbKm.js). */
export const SkeletonAgentInstructions: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading agent instructions"
    style={{ display: "flex", flexDirection: "column", gap: "10px", minHeight: "32px", padding: "8px 0" }}
  >
    <SkeletonPill width="100%" height={14} />
    <SkeletonPill width="85%" height={14} />
    <SkeletonPill width="65%" height={14} />
    <SkeletonPill width="40%" height={14} />
  </div>
);

/** Kira PolicyEditorApplication dry-run preview skeleton (48px pill, 32px icon, 40% text, 20% amount). */
export const SkeletonPreviewList: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div role="status" aria-busy="true" aria-label="Loading preview items" className="krc-preview">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-3 py-2 px-1">
        <SkeletonPill width={48} height={14} />
        <SkeletonCircle size={32} />
        <SkeletonPill width="40%" height={14} />
        <div className="flex-1" />
        <SkeletonPill width="20%" height={14} />
      </div>
    ))}
  </div>
);

/** Clean Kira detail page skeleton card for Transaction, Reconciliation, Bill, Settings. */
export const SkeletonPageCard: React.FC<{ className?: string; label?: string; rows?: number }> = ({
  className = "",
  label = "Loading page",
  rows = 4,
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    className={`max-w-[760px] mx-auto my-8 rounded-[16px] bg-white border border-[#eaedf2] p-6 space-y-6 ${className}`}
  >
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <SkeletonCircle size={36} />
        <div className="space-y-2">
          <SkeletonPill width={180} height={18} />
          <SkeletonPill width={120} height={12} color="#EAEDF2" />
        </div>
      </div>
      <SkeletonPill width={96} height={28} />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <SkeletonBar height={52} radius={10} color="#F5F6F9" />
      <SkeletonBar height={52} radius={10} color="#F5F6F9" />
    </div>
    <SkeletonStatementRows rows={rows} />
  </div>
);
