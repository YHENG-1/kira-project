// The pickers on a report component's Options (Kira' report builder, opened on a live draft 2026-11-20):
// the Time Period menu behind the "Custom" pill (This Month … All Time, with group separators and a bar on the chosen
// one), and the department / location chooser under "Drill down by" (Find …, Select All, one checkbox each, nested).
import React, { useEffect, useMemo, useRef, useState } from "react";
import { periodLabel, periodRange, presetPeriod, type Period } from "../routing";
import { DSvgDataflow04, DSvgMarkerPin02, DSvgSearchSm } from "../components/KiraPageIcons";
import { useDimensions } from "./DimensionsView";

export interface ComponentPeriod {
  preset: string;
  start: string;
  end: string;
  p: Period;
}

// Kira' groups, in its order; "Custom" goes back to the report's own period.
const GROUPS = [
  ["This Month", "Last Month", "Last 3 Months", "Last 12 Months"],
  ["This Quarter", "Last Quarter"],
  ["This Year", "Last Year", "Year to Date"],
  ["Last 10 Years"],
  ["All Time"],
];

/** Closes a popover on an outside click or Escape (Escape inside the builder must not leave the page). */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, close]);
  return ref;
}

export const periodText = (p: Period) => periodLabel(p).filter(Boolean).join(" ");

export function componentPeriod(preset: string): ComponentPeriod {
  const p = presetPeriod(preset);
  return { preset, ...periodRange(p), p };
}

export const TimePeriodPicker: React.FC<{
  value?: ComponentPeriod | null;
  reportPeriodName: string;
  onChange: (next: ComponentPeriod | null) => void;
}> = ({ value, reportPeriodName, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const label = value ? periodText(value.p) : reportPeriodName;
  const [first, ...rest] = label.split(" ");
  const choose = (next: ComponentPeriod | null) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <div className="rb-period" ref={ref}>
      <button type="button" className="rb-custom" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {value ? value.preset : "Custom"}
      </button>
      <span className="rb-period-text" title={value ? `${value.start} to ${value.end}` : undefined}>
        <b>{first}</b> {rest.join(" ")}
      </span>
      {open && (
        <div className="rb-pmenu" role="menu" aria-label="Time Period">
          {GROUPS.map((group, gi) => (
            <div key={gi} className="rb-pmenu-group">
              {group.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  role="menuitemradio"
                  aria-checked={value?.preset === preset}
                  className={value?.preset === preset ? "on" : ""}
                  onClick={() => choose(componentPeriod(preset))}
                >
                  {preset}
                </button>
              ))}
            </div>
          ))}
          <div className="rb-pmenu-group">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={!value}
              className={!value ? "on" : ""}
              title={`The report's period: ${reportPeriodName}`}
              onClick={() => choose(null)}
            >
              Custom
              <span className="rb-pmenu-sub">{reportPeriodName}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

type Kind = "department" | "location";
const NAMES: Record<Kind, { many: string; Icon: typeof DSvgMarkerPin02 }> = {
  department: { many: "Departments", Icon: DSvgDataflow04 },
  location: { many: "Locations", Icon: DSvgMarkerPin02 },
};

/** Kira' chooser: none ticked means all of them, as columns. */
export const DimensionChooser: React.FC<{
  kind: Kind;
  chosen: (number | string)[];
  hideOther: boolean;
  hideUnassigned: boolean;
  onChange: (patch: { drill_ids?: number[]; hide_other?: boolean; hide_unassigned?: boolean }) => void;
}> = ({ kind, chosen, hideOther, hideUnassigned, onChange }) => {
  const rows = useDimensions(kind);
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const ref = useDismiss(open, () => setOpen(false));
  const { many, Icon } = NAMES[kind];
  const ids = useMemo(() => new Set(chosen.map(Number)), [chosen]);
  const tree = useMemo(() => {
    const kids = new Map<number | null, typeof rows>();
    rows.forEach((d) => kids.set(d.parent_id, [...(kids.get(d.parent_id) || []), d]));
    const out: { id: number; name: string; depth: number }[] = [];
    const walk = (parent: number | null, depth: number) => {
      for (const d of (kids.get(parent) || []).sort((a, b) => a.name.localeCompare(b.name))) {
        out.push({ id: d.id, name: d.name, depth });
        walk(d.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [rows]);
  const shown = find.trim() ? tree.filter((d) => d.name.toLowerCase().includes(find.trim().toLowerCase())) : tree;
  const allOn = tree.length > 0 && tree.every((d) => ids.has(d.id));
  const names = tree.filter((d) => ids.has(d.id)).map((d) => d.name);
  const summary = !names.length || allOn ? `All ${many}` : names.length <= 2 ? names.join(", ") : `${names.length} ${many}`;
  const toggle = (id: number) => onChange({ drill_ids: ids.has(id) ? [...ids].filter((x) => x !== id) : [...ids, id] });
  return (
    <div className="rb-chooser" ref={ref}>
      <button type="button" className="rb-chooser-box" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon size={16} />
        <span>{summary}</span>
        <svg className="rb-caret" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
          <path d="M0 0h10L5 6z" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="rb-chooser-pop" role="listbox" aria-multiselectable="true" aria-label={many}>
          <label className="rb-find">
            <DSvgSearchSm size={18} />
            <input autoFocus placeholder={`Find ${many}`} value={find} onChange={(e) => setFind(e.target.value)} />
          </label>
          {!find.trim() && (
            <label className="rb-opt all">
              <span>Select All</span>
              <input type="checkbox" checked={allOn} onChange={() => onChange({ drill_ids: allOn ? [] : tree.map((d) => d.id) })} />
            </label>
          )}
          {shown.map((d) => (
            <label key={d.id} className="rb-opt" style={{ paddingLeft: 12 + (d.depth + 1) * 12 }}>
              <span>{d.name}</span>
              <input type="checkbox" checked={ids.has(d.id)} onChange={() => toggle(d.id)} />
            </label>
          ))}
          {!shown.length && <div className="rb-opt-empty">{tree.length ? `No ${many.toLowerCase()} match.` : `There are no ${many.toLowerCase()} yet.`}</div>}
        </div>
      )}
      <label className="rb-check">
        <input type="checkbox" checked={hideOther} disabled={!ids.size || allOn} onChange={(e) => onChange({ hide_other: e.target.checked })} />
        <span>Hide Other {many}</span>
      </label>
      <label className="rb-check">
        <input type="checkbox" checked={hideUnassigned} onChange={(e) => onChange({ hide_unassigned: e.target.checked })} />
        <span>Hide Unassigned {many}</span>
      </label>
    </div>
  );
};
