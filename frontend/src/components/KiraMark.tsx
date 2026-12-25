import React from "react";

/** Placeholder Kira logo: a plain geometric K. */
export const KiraMark: React.FC<{ size?: number; color?: string }> = ({
  size = 18,
  color = "#223358",
}) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path
      d="M5 3v14M15 3.5 8 10l7 6.5"
      stroke={color}
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
