import React from "react";
import { SvgChevronDownSolid } from "./CategoryIcons";
import "./group-toggle.css";

/** Kira' collapsible group heading icon (Transactions grouped by account; Schedules): the group's icon, which turns
 * into a round chevron button when the heading is hovered. Put `kg-head` on the heading (plus `collapsed` when it's
 * folded) and the whole heading toggles, as in Kira.
 *  - "swap" (Transactions): the icon is swapped for a 24px #f5f6f9 circle with a 16px solid chevron; folded, the
 *    chevron points right, turning over .2s ease-in-out.
 *  - "fade" (Schedules): the icon and the chevron cross-fade over .2s, and a folded group keeps showing the chevron. */
export const GroupToggleIcon: React.FC<{
  collapsed: boolean;
  label: string;
  onToggle: () => void;
  variant?: "swap" | "fade";
  children: React.ReactNode;
}> = ({ collapsed, label, onToggle, variant = "swap", children }) => (
  <button
    type="button"
    className={`kg-toggle ${variant}`}
    aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
    aria-expanded={!collapsed}
    onClick={(e) => {
      e.stopPropagation();
      onToggle();
    }}
  >
    <span className="kg-chev" aria-hidden="true">
      <SvgChevronDownSolid />
    </span>
    <span className="kg-icon">{children}</span>
  </button>
);
