// Kira' back pill on its own pages (recorded 2026-11-15): when "Back to …" names a page other than the Dashboard,
// a home segment sits flush against it ("Go to Dashboard", Home02 20px, 41x32, rounded on the right), and the back
// button loses its right-hand rounding. From the Dashboard there's only the single back pill.
import React from "react";
import { Home02 } from "@untitled-ui/icons-react";
import "../home-button.css";

export const DASHBOARD_BACK = "Back to Dashboard";

/** Whether the home segment shows beside a back button with this label. */
export const showsHome = (backLabel: string | undefined, onHome?: () => void) =>
  Boolean(onHome && backLabel && backLabel !== DASHBOARD_BACK);

/** The class for the element holding the back button (first) and the home segment. */
export const pairClass = (backLabel: string | undefined, onHome?: () => void) =>
  `kbp-pair ${showsHome(backLabel, onHome) ? "with-home" : ""}`;

export function HomeButton({ backLabel, onHome }: { backLabel?: string; onHome?: () => void }) {
  if (!showsHome(backLabel, onHome)) return null;
  return (
    <button type="button" className="kbp-home" aria-label="Go to Dashboard" title="Go to Dashboard" onClick={onHome}>
      <Home02 width={20} height={20} />
    </button>
  );
}
