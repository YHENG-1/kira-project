import React from "react";

export type ZeroStateVariant = "bar" | "line" | "stack" | "flow" | "aging" | "list";

const BAR_HEIGHTS = [58, 64, 49, 43, 46, 45, 36, 36, 52, 64, 61, 33];
const AGING_HEIGHTS = [82, 56, 38, 26, 18];

/**
 * Animated breathing chart silhouette shown when a metric or report has no activity,
 * matching Kira' lineZeroStates / barZeroStates empty-state frames.
 */
export const ChartZeroState: React.FC<{
  variant?: ZeroStateVariant;
  label?: string;
  height?: number;
  busy?: boolean;
  className?: string;
}> = ({ variant = "bar", label = "No Activity", height = 168, busy = false, className = "" }) => {
  return (
    <div
      className={`dch-zero ${busy ? "is-busy" : ""} ${className}`.trim()}
      style={{ height }}
      aria-busy={busy || undefined}
      role="status"
    >
      {variant === "list" ? (
        <div className="dch-zero-list" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="dch-zero-list-row" style={{ animationDelay: `${i * 0.14}s` }}>
              <span className="dch-zero-dot" />
              <span className="dch-zero-bar-line" style={{ width: `${56 - i * 8}%` }} />
              <span className="dch-zero-bar-amt" />
            </div>
          ))}
        </div>
      ) : (
        <svg
          className="dch-zero-svg"
          viewBox="0 0 360 120"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="dch-zero-breathe" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#EAEDF2" />
              <stop offset="50%" stopColor="#DDE6F2" />
              <stop offset="100%" stopColor="#EAEDF2" />
            </linearGradient>
            <linearGradient id="dch-zero-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D6E6EF" stopOpacity={0.75} />
              <stop offset="100%" stopColor="#EAEDF2" stopOpacity={0.22} />
            </linearGradient>
          </defs>

          {variant === "bar" &&
            BAR_HEIGHTS.map((pct, i) => {
              const step = 360 / BAR_HEIGHTS.length;
              const bw = Math.max(8, step * 0.42);
              const bx = i * step + (step - bw) / 2;
              const bh = (pct / 100) * 96;
              return (
                <rect
                  key={i}
                  x={bx}
                  y={110 - bh}
                  width={bw}
                  height={bh}
                  rx={4}
                  className="dch-zero-shape"
                  style={{ animationDelay: `${(i % 6) * 0.16}s` }}
                />
              );
            })}

          {variant === "aging" &&
            AGING_HEIGHTS.map((pct, i) => {
              const step = 360 / AGING_HEIGHTS.length;
              const bw = Math.max(18, step * 0.48);
              const bx = i * step + (step - bw) / 2;
              const bh = (pct / 100) * 96;
              return (
                <rect
                  key={i}
                  x={bx}
                  y={110 - bh}
                  width={bw}
                  height={bh}
                  rx={4}
                  className="dch-zero-shape"
                  style={{ animationDelay: `${i * 0.18}s` }}
                />
              );
            })}

          {variant === "line" && (
            <>
              <path
                d="M0,88 C45,86 72,62 115,66 C158,70 184,42 232,48 C278,54 316,28 360,32 L360,114 L0,114 Z"
                className="dch-zero-area"
              />
              <path
                d="M0,88 C45,86 72,62 115,66 C158,70 184,42 232,48 C278,54 316,28 360,32"
                fill="none"
                stroke="#DCE3EE"
                strokeWidth={3}
                strokeLinecap="round"
                className="dch-zero-stroke"
              />
            </>
          )}

          {(variant === "stack" || variant === "flow") && (
            <>
              <path
                d="M0,92 C60,84 120,76 180,82 C240,88 300,64 360,70 L360,114 L0,114 Z"
                className="dch-zero-area"
              />
              <path
                d="M0,74 C60,64 120,56 180,62 C240,68 300,44 360,50 L360,70 C300,64 240,88 180,82 C120,76 60,84 0,92 Z"
                className="dch-zero-shape"
                style={{ opacity: 0.65 }}
              />
              <path
                d="M0,56 C60,46 120,38 180,44 C240,48 300,26 360,30 L360,50 C300,44 240,68 180,62 C120,56 60,64 0,74 Z"
                className="dch-zero-shape"
                style={{ opacity: 0.4 }}
              />
            </>
          )}
        </svg>
      )}
      {label && <div className="dch-zero-label">{label}</div>}
    </div>
  );
};
