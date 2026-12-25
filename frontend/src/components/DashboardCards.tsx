import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Period } from "../routing";
import { KiraMark } from "./KiraMark";
import { getDashboardLayout, peekDashboardLayout, saveDashboardLayout, type DashboardLayout, type LayoutWidget } from "../graphql/layout";
import { DashboardGrid } from "./DashboardWidgets";
import "../chart-page.css";
import "../dashboard-edit.css";

const BANNER_KEY = "kira.importBannerDismissed";

// Called as a function: Recharts ignores custom components placed inside a chart.
export const chartGradient = (id: string) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#33BDD0" stopOpacity={0.65} />
      <stop offset="100%" stopColor="#00FFBE" stopOpacity={0.22} />
    </linearGradient>
  </defs>
);

export const Card: React.FC<{
  title: string;
  subtitle: string;
  badge?: string;
  value?: string;
  className?: string;
  /** Opens the figure's own page; the title becomes a link to it. */
  onOpen?: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, badge, value, className = "", onOpen, children }) => (
  <div className={`kd-card ${className}`}>
    <div className="kd-head">
      <div className="kd-title">
        {onOpen ? (
          <button type="button" className="kd-title-link" onClick={onOpen}>
            {title}
          </button>
        ) : (
          title
        )}
        {badge && <span className="kd-badge">{badge}</span>}
      </div>
      <div className="kd-sub">{subtitle}</div>
    </div>
    <div className="kd-body">
      {value !== undefined && <div className="kd-value">{value}</div>}
      <div className="kd-chart">{children}</div>
    </div>
  </div>
);

export const DashboardCards: React.FC<{
  data: any;
  period: Period;
  onNavigate: (tab: string) => void;
  onDrilldown: (accountId: number, label?: string) => void;
  /** Opens a figure's chart page (TotalCash, GrossIncome, NetBurn, RunwayChart, CashSummaryChart). */
  onOpenChart?: (metric: string, period?: Period, search?: string) => void;
  onInspectTxn?: (id: number) => void;
  onOpenEntity?: (kind: "category" | "party", id: string, role: string, period: Period) => void;
  /** Whoever may change the layout gets an "Edit dashboard" button when it is empty. */
  canEdit?: boolean;
  onEdit?: () => void;
}> = ({ data, period, onNavigate, onDrilldown, onOpenChart, onInspectTxn, onOpenEntity, canEdit = false, onEdit }) => {
  const [bannerOpen, setBannerOpen] = useState(() => {
    try {
      return localStorage.getItem(BANNER_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [layout, setLayout] = useState<DashboardLayout | null>(peekDashboardLayout);
  useEffect(() => {
    getDashboardLayout()
      .then(setLayout)
      .catch(() => setLayout({ sections: [{ id: "none", title: "Overview", rows: [] }] }));
  }, []);

  // A widget's own setting (Runway's lookback) is kept with the layout, as Kira keeps it.
  function changeWidget(widget: LayoutWidget) {
    if (!layout) return;
    const next = {
      sections: layout.sections.map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, widgets: r.widgets.map((w) => (w.id === widget.id ? widget : w)) })) })),
    };
    setLayout(next);
    saveDashboardLayout(next).catch(() => undefined);
  }

  function dismissBanner() {
    setBannerOpen(false);
    try {
      localStorage.setItem(BANNER_KEY, "1");
    } catch {
      // Non-essential convenience only.
    }
  }

  return (
    <>
      {bannerOpen && (
        <div className="kd-banner">
          <span className="kd-banner-mark">
            <KiraMark size={18} />
          </span>
          <div className="kd-banner-text">
            <b>Coming from another accounting system?</b>
            <span>Start with your existing chart of accounts so anything you import fits right in.</span>
          </div>
          <button type="button" className="kd-banner-btn" onClick={() => onNavigate("coa")}>
            Import chart of accounts
          </button>
          <button type="button" className="kd-banner-close" title="Dismiss" onClick={dismissBanner}>
            <X size={18} strokeWidth={1.7} />
          </button>
        </div>
      )}
      <div className={bannerOpen ? "" : "kw-no-banner"}>
        <DashboardGrid
          layout={layout}
          period={period}
          data={data}
          canEdit={canEdit}
          onEdit={onEdit}
          onOpenChart={onOpenChart}
          onNavigate={onNavigate}
          onDrilldown={onDrilldown}
          onInspectTxn={onInspectTxn}
          onWidgetChange={canEdit ? changeWidget : undefined}
          onOpenEntity={onOpenEntity}
        />
      </div>
    </>
  );
};
