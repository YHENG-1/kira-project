// Kira' transaction-table columns (read from its DimensionHeader / DimensionCell code and tested on Banks & Cards,
// 2026-11-20): one column shows Category, Department or Location, a choice every transaction table shares and keeps
// (Kira' `transaction-dimension-column`). "Show All" maximizes the panel (`expanded-view`, the same as the Maximize
// button) and is offered only while it isn't maximized; maximized, the three columns sit side by side once the table
// has about 1,200px (Kira: 1198px still one column, 1238px three).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type DimensionColumn = "category" | "department" | "location";
export const ALL_COLUMNS_MIN_WIDTH = 1200;

const COLUMN_KEY = "kira.transaction-dimension-column";
const EXPANDED_KEY = "kira.expanded-view";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode: kept for this visit only.
  }
}

const listeners = new Set<() => void>();
let column: DimensionColumn = ((v) => (v === "department" || v === "location" ? v : "category"))(read(COLUMN_KEY));
let expanded = read(EXPANDED_KEY) === "true";
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function setDimensionColumn(next: DimensionColumn) {
  column = next;
  write(COLUMN_KEY, next);
  emit();
}
export function setExpandedView(next: boolean) {
  expanded = next;
  write(EXPANDED_KEY, String(next));
  emit();
}

/** The panel's Maximize / Minimize state, kept between visits as on Kira. */
export function useExpandedView(): [boolean, (next: boolean) => void] {
  return [useSyncExternalStore(subscribe, () => expanded), setExpandedView];
}

/** The chosen dimension column, shared by every transaction table. */
export function useDimensionColumn(): [DimensionColumn, (next: DimensionColumn) => void] {
  return [useSyncExternalStore(subscribe, () => column), setDimensionColumn];
}

/** An element's width, kept up to date. */
export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.getBoundingClientRect().width)));
    ro.observe(el);
    setWidth(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref as React.RefObject<T>, width];
}

/**
 * What a transaction table shows: "all" (Category, Department and Location) when the panel is maximized and the
 * table is wide enough and there's a department or location to show; otherwise the one chosen column.
 */
export function useTransactionColumns<T extends HTMLElement>(hasDimensions: boolean) {
  const [chosen, choose] = useDimensionColumn();
  const [isExpanded, setExpanded] = useExpandedView();
  const [ref, width] = useElementWidth<T>();
  const all = hasDimensions && isExpanded && width >= ALL_COLUMNS_MIN_WIDTH;
  const shown: DimensionColumn = hasDimensions ? chosen : "category";
  return {
    ref,
    columns: (all ? "all" : shown) as DimensionColumn | "all",
    column: shown,
    choose,
    expanded: isExpanded,
    showAll: () => setExpanded(true),
  };
}
