import React from "react";
import { KiraMark } from "./KiraMark";

export type RingLogoPosition = "Unset" | "RelativeCenter" | "AbsoluteCenter";
export type RingLogoDelay = "None" | "PageLoad";

interface RingLogoProps {
  position?: RingLogoPosition;
  delay?: RingLogoDelay;
  isComplete?: boolean;
  color?: string;
  diameter?: number;
  borderWidth?: number;
  statusText?: string;
  className?: string;
}

/**
 * Blocking / workflow progress mark modelled on Kira' RingLogo (`RingLogo-TgkjyFqv.js`
 * + `Ring-BhyIUERJ.js`): 4 staggered green arcs rotating around the centered brand mark,
 * settling into a closed ring when `isComplete` is true.
 */
export const RingLogo: React.FC<RingLogoProps> = ({
  position = "RelativeCenter",
  delay = "None",
  isComplete = false,
  color = "#00a69c",
  diameter = 140,
  borderWidth = 2,
  statusText,
  className = "",
}) => {
  const logoSize = Math.round(diameter * 0.5);
  const logoOffset = Math.round((diameter - logoSize) / 2);

  return (
    <div
      className={`kira-ring-logo ${className}`.trim()}
      role="status"
      aria-label={statusText || "Processing"}
      data-position={position === "Unset" ? undefined : position}
      data-delay={delay === "None" ? undefined : delay}
      style={
        {
          "--ring-diameter": `${diameter}px`,
          "--ring-border-width": `${borderWidth}px`,
          "--ring-color": color,
        } as React.CSSProperties
      }
    >
      <div className="kira-ring-wrap">
        <div
          className="kira-ring"
          data-complete={isComplete ? "true" : undefined}
        >
          <div className="kira-ring-arc kira-ring-arc-1" />
          <div className="kira-ring-arc kira-ring-arc-2" />
          <div className="kira-ring-arc kira-ring-arc-3" />
          <div className="kira-ring-arc kira-ring-arc-4" />
        </div>
        <span
          className="kira-ring-mark"
          style={{
            width: `${logoSize}px`,
            height: `${logoSize}px`,
            top: `${logoOffset}px`,
            left: `${logoOffset}px`,
          }}
        >
          <KiraMark size={logoSize} color={color} />
        </span>
      </div>
      {statusText && <div className="kira-ring-status">{statusText}</div>}
    </div>
  );
};
