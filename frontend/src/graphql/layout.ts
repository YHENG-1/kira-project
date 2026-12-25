// The dashboard's layout: named sections of rows, each row one to four widgets (see
// backend/app/dashboard_layout.py). Anyone can read it; only an admin can change it.
import { gql } from "../api";

export type LayoutWidget = { id: string; type: string; text: string; /** Runway: months of net burn averaged (1, 3 or 6). */ lookback?: number | null };
export type LayoutRow = { id: string; widgets: LayoutWidget[] };
export type LayoutSection = { id: string; title: string; rows: LayoutRow[] };
export type DashboardLayout = { sections: LayoutSection[] };

const SHAPE = `sections { id title rows { id widgets { id type text lookback } } }`;

let cachedLayout: DashboardLayout | null = null;
export const peekDashboardLayout = () => cachedLayout;

export const getDashboardLayout = (): Promise<DashboardLayout> =>
  gql(`query DashboardLayout { dashboard_layout { ${SHAPE} } }`).then((d) => {
    cachedLayout = d.dashboard_layout;
    return d.dashboard_layout;
  });

export const saveDashboardLayout = (layout: DashboardLayout): Promise<DashboardLayout> =>
  gql(`mutation SaveDashboardLayout($layout: DashboardLayoutInput!) { save_dashboard_layout(layout: $layout) { ${SHAPE} } }`, {
    layout: {
      sections: layout.sections.map((s) => ({
        id: s.id,
        title: s.title,
        rows: s.rows.map((r) => ({ id: r.id, widgets: r.widgets.map((w) => ({ id: w.id, type: w.type, text: w.text || "", lookback: w.lookback ?? null })) })),
      })),
    },
  }).then((d) => {
    cachedLayout = d.save_dashboard_layout;
    return d.save_dashboard_layout;
  });

export const newLayoutId = () => Math.random().toString(36).slice(2, 14);
