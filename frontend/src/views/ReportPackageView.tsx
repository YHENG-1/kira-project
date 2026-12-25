// Kira' report package page and builder (/@entity/report/<id>[/edit[/options | /layout/<page> | /options/layout/<page>]]),
// read from Kira' ReportsDetails and measured on a live draft 2026-11-20. The cover (title, the entity, the period,
// "Prepared by", the cover picture, the footer) and the pages: every page is rows of components — the Executive
// Summary's text, analyses, metric charts, lists and KPIs, or a full statement with Kira' options. Editing has
// Kira' side panels: Activity Log, Cover Options, Add Graphs (Metrics / Statements / Lists / Dimensions / Custom,
// with a Filter) and the page's Options (its title, each component's, the statement options, Delete Page…), a "+"
// between pages to add one, and saves on its own. Publishing follows Kira (see publishing below).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { getDashboard } from "../graphql/books";
import type { LayoutWidget } from "../graphql/layout";
import { REPORT_PDF_MODE, WORKSPACE_SLUG, type Period } from "../routing";
import { DSvgAlertTriangle, DSvgArrowNarrowLeft, DSvgCheck, DSvgChevronDown, DSvgDownload01, DSvgEdit02, DSvgFile02, DSvgMessageSquare02, DSvgPlus, DSvgRefreshCw01, DSvgSettings01, DSvgShieldTick, DSvgTrash01, DSvgType01, DSvgXClose } from "../components/KiraPageIcons";
import { sizeFor, specOf, useWidgetData, Widget, WIDGETS, type WidgetTab } from "../components/DashboardWidgets";
import { TABS } from "./DashboardEditView";
import { ThreadPanel } from "../components/Threads";
import { DimensionChooser, TimePeriodPicker, type ComponentPeriod } from "./ReportPickers";
import type { ReportPackageInfo } from "./CustomReportsView";
import "../dashboard-edit.css";
import "./custom-reports.css";
import "../components/report-schedule.css";
import "./report-builder.css";

// ---------------------------------------------------------------- the model (backend/app/report_builder.py)
export type CoverStyle = "abstract" | "industry" | "cityscape" | "scenic" | "pink";
interface StatementOptions {
  drill_by: "" | "department" | "location";
  drill_ids: (number | string)[];
  hide_other: boolean;
  hide_unassigned: boolean;
  number_format: "rounded" | "decimal";
  trendline: boolean;
  monthly_breakdown: boolean;
  mom: boolean;
  show_total: boolean;
  pct_income: boolean;
  pct_total: boolean;
  yoy: boolean;
  ytd: boolean;
  collapsed: string[];
}
interface RWidget {
  id: string;
  type: string;
  title: string;
  text: string;
  value?: string;
  options?: StatementOptions;
  frozen?: StatementView;
  /** Its own Time Period (Kira' component Time Period); none = the report's period. */
  period?: ComponentPeriod | null;
}
interface RRow {
  id: string;
  widgets: RWidget[];
}
interface RSection {
  id: string;
  title: string;
  rows: RRow[];
}
interface Layout {
  cover: {
    title: string;
    prepared_by: "author" | "firm" | "none";
    custom_footer: string;
    show_account_numbers: "auto" | "off";
    cover: CoverStyle;
  };
  sections: RSection[];
}
interface StatementView {
  columns: { label: string; kind: "value" | "pct" }[];
  blocks: {
    type: "section" | "summary";
    key: string;
    title: string;
    highlight?: boolean;
    values: (number | null)[];
    trend?: number[] | null;
    rows?: {
      key: string;
      code: string;
      name: string;
      values: (number | null)[];
      trend?: number[] | null;
    }[];
  }[];
  drill_by: string;
}
interface ReportDetail extends ReportPackageInfo {
  layout: Layout;
  activity: { kind: string; who: string; at: string }[];
  disclaimer: string;
  le_name: string;
  affiliated: boolean;
  can_edit: boolean;
  firm_name: string;
}
interface Recipients {
  recipients: { name: string; email: string }[];
  total: number;
  client_org: string;
}

const STATEMENT_TYPES: Record<string, { kind: "profit_and_loss" | "balance_sheet" | "cash_flow"; title: string }> = {
  StatementProfitAndLoss: { kind: "profit_and_loss", title: "Profit & Loss" },
  StatementBalanceSheet: { kind: "balance_sheet", title: "Balance Sheet" },
  StatementCashFlow: { kind: "cash_flow", title: "Cash Flow" },
};
const DEFAULT_OPTIONS: StatementOptions = {
  drill_by: "",
  drill_ids: [],
  hide_other: false,
  hide_unassigned: false,
  number_format: "rounded",
  trendline: false,
  monthly_breakdown: false,
  mom: false,
  show_total: false,
  pct_income: false,
  pct_total: false,
  yoy: false,
  ytd: false,
  collapsed: [],
};
// Kira' statement Options, in its order; which statement offers which.
const TOGGLES: { key: keyof StatementOptions; label: string; on: string[] }[] = [
  {
    key: "trendline",
    label: "Show trendline",
    on: ["profit_and_loss", "balance_sheet", "cash_flow"],
  },
  {
    key: "monthly_breakdown",
    label: "Monthly Breakdown",
    on: ["profit_and_loss", "balance_sheet", "cash_flow"],
  },
  {
    key: "mom",
    label: "Month over Month",
    on: ["profit_and_loss", "balance_sheet", "cash_flow"],
  },
  { key: "show_total", label: "Show total", on: ["profit_and_loss"] },
  {
    key: "pct_income",
    label: "Show percentage of income",
    on: ["profit_and_loss"],
  },
  {
    key: "pct_total",
    label: "Show percentage of total",
    on: ["profit_and_loss", "balance_sheet"],
  },
  {
    key: "yoy",
    label: "Year over Year",
    on: ["profit_and_loss", "balance_sheet", "cash_flow"],
  },
  {
    key: "ytd",
    label: "Year to Date (YTD)",
    on: ["profit_and_loss", "cash_flow"],
  },
];
export const COVERS: { key: CoverStyle; label: string }[] = [
  { key: "abstract", label: "Abstract" },
  { key: "industry", label: "Industry" },
  { key: "cityscape", label: "Cityscape" },
  { key: "scenic", label: "Scenic" },
  { key: "pink", label: "Pink & Sparkly" },
];
// Kira' tab order in Add Graphs: Metrics, Statements, Lists, Dimensions, Custom.
const DRAWER_TABS: WidgetTab[] = ["metrics", "statements", "lists", "dimensions", "custom"];
const DRAWER_EXTRA: { type: string; tab: WidgetTab; title: string }[] = [
  {
    type: "StatementProfitAndLoss",
    tab: "statements",
    title: "Profit & Loss Statement",
  },
  {
    type: "StatementBalanceSheet",
    tab: "statements",
    title: "Balance Sheet Statement",
  },
  {
    type: "StatementCashFlow",
    tab: "statements",
    title: "Cash Flow Statement",
  },
  { type: "KPI", tab: "custom", title: "KPI" },
];

const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Unable to load report. Please try again.");
const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : `${Date.now()}${Math.random()}`.replace(".", ""));
const ACTIVITY: Record<string, string> = {
  created: "Created the report",
  updated: "Last updated the report",
  published_draft: "Published a draft report",
  published_final: "Published the final report",
};
const stamp = (iso: string) => {
  const d = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()}`;
};
/** Kira' recipient list: up to four names, else three and "N others". */
function recipientList(names: string[], total: number): string {
  const shown = names.slice(0, total <= 4 ? total : 3);
  const rest = total - shown.length;
  const parts = [...shown, ...(rest ? [`${rest} ${rest === 1 ? "other" : "others"}`] : [])];
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
/** "Executive Summary" → <b>Executive</b> Summary, as Kira sets page titles. */
const SplitTitle: React.FC<{ text: string }> = ({ text }) => {
  const [first, ...rest] = (text || "Untitled").split(" ");
  return (
    <>
      <b>{first}</b>
      {rest.length ? ` ${rest.join(" ")}` : ""}
    </>
  );
};
const money = (v: number | null | undefined, decimal: boolean) => {
  if (v === null || v === undefined) return "";
  const abs = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: decimal ? 2 : 0,
    maximumFractionDigits: decimal ? 2 : 0,
  });
  return v < 0 ? `-RM ${abs}` : `RM ${abs}`;
};
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "" : `${v.toFixed(1)}%`);

// ---------------------------------------------------------------- a statement page's table
const Sparkline: React.FC<{ values?: number[] | null }> = ({ values }) => {
  if (!values || values.length < 2) return null;
  const w = 64,
    h = 18;
  const min = Math.min(...values),
    max = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${max === min ? h / 2 : h - ((v - min) / (max - min)) * h}`).join(" ");
  return (
    <svg className="rb-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.4} />
    </svg>
  );
};

const ReportStatement: React.FC<{
  packageId: string;
  widget: RWidget;
  showCodes: boolean;
  collapsedAll: "" | "collapse" | "expand";
  onToggleSection?: (key: string) => void;
  registerCsv?: (id: string, csv: () => string) => void;
}> = ({ packageId, widget, showCodes, collapsedAll, onToggleSection, registerCsv }) => {
  const meta = STATEMENT_TYPES[widget.type];
  const o = { ...DEFAULT_OPTIONS, ...(widget.options || {}) };
  const [view, setView] = useState<StatementView | null>(widget.frozen || null);
  const [error, setError] = useState("");
  const optionsKey = JSON.stringify({ ...o, collapsed: [], period: widget.period || null });
  useEffect(() => {
    if (widget.frozen) {
      setView(widget.frozen);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      api<StatementView>(`/api/reports/${packageId}/statement`, {
        method: "POST",
        body: JSON.stringify({
          widget_id: widget.id,
          kind: meta.kind,
          options: { ...o, collapsed: [] },
          period: widget.period || null,
        }),
      }).then(
        (v) => live && setView(v),
        (e) => live && setError(errorText(e)),
      );
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [packageId, widget.id, optionsKey, !!widget.frozen]);
  const decimal = o.number_format === "decimal";
  const collapsed = new Set(o.collapsed);
  const isCollapsed = (key: string) => (collapsedAll === "collapse" ? true : collapsedAll === "expand" ? false : collapsed.has(key));
  const cell = (v: number | null | undefined, kind: "value" | "pct") => (kind === "pct" ? pct(v) : money(v, decimal));
  useEffect(() => {
    if (!registerCsv || !view) return;
    registerCsv(widget.id, () => {
      const lines = [["", ...view.columns.map((c) => c.label)].map((c) => `"${c}"`).join(",")];
      for (const b of view.blocks) {
        if (b.type === "section") {
          lines.push(`"${b.title}"`);
          for (const r of b.rows || []) lines.push([`"${showCodes && r.code ? `${r.code} ` : ""}${r.name}"`, ...r.values.map((v) => v ?? "")].join(","));
          lines.push([`"Total ${b.title}"`, ...b.values.map((v) => v ?? "")].join(","));
        } else lines.push([`"${b.title}"`, ...b.values.map((v) => v ?? "")].join(","));
      }
      return lines.join("\n");
    });
  }, [view, showCodes]);
  if (error) return <div className="cr-error">{error}</div>;
  if (!view) return <div className="rb-statement rb-loading" aria-busy="true" />;
  return (
    <div className="rb-statement">
      {widget.title && <div className="rb-widget-title">{widget.title}</div>}
      <table className={`rb-table ${view.columns.length + (o.trendline ? 1 : 0) > 7 ? "dense" : ""}`}>
        <thead>
          <tr>
            <th />
            {o.trendline && <th />}
            {view.columns.map((c, i) => (
              <th key={i}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.blocks.map((b) =>
            b.type === "section" ? (
              <React.Fragment key={b.key}>
                <tr className="rb-sec">
                  <td colSpan={view.columns.length + (o.trendline ? 2 : 1)}>
                    <button
                      type="button"
                      className="rb-sec-toggle"
                      aria-label="Collapse section"
                      aria-expanded={!isCollapsed(b.key)}
                      onClick={() => onToggleSection?.(b.key)}
                    >
                      {b.title.toUpperCase()}
                    </button>
                  </td>
                </tr>
                {!isCollapsed(b.key) &&
                  (b.rows || []).map((r) => (
                    <tr key={r.key} className="rb-row">
                      <td className="rb-name">
                        {showCodes && r.code && <span className="rb-code">{r.code}</span>}
                        {r.name}
                      </td>
                      {o.trendline && (
                        <td className="rb-trend">
                          <Sparkline values={r.trend} />
                        </td>
                      )}
                      {r.values.map((v, i) => (
                        <td key={i}>{cell(v, view.columns[i]?.kind || "value")}</td>
                      ))}
                    </tr>
                  ))}
                <tr className="rb-total">
                  <td>TOTAL {b.title.toUpperCase()}</td>
                  {o.trendline && (
                    <td className="rb-trend">
                      <Sparkline values={b.trend} />
                    </td>
                  )}
                  {b.values.map((v, i) => (
                    <td key={i}>{cell(v, view.columns[i]?.kind || "value")}</td>
                  ))}
                </tr>
              </React.Fragment>
            ) : (
              <tr key={b.key} className={`rb-summary ${b.highlight ? "strong" : ""}`}>
                <td>{b.title.toUpperCase()}</td>
                {o.trendline && (
                  <td className="rb-trend">
                    <Sparkline values={b.trend} />
                  </td>
                )}
                {b.values.map((v, i) => (
                  <td key={i}>{cell(v, view.columns[i]?.kind || "value")}</td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
};

/** Kira' Executive Summary text: "Add an Executive Summary…", a large Tt and "Click to edit" while it's empty. */
const ReportText: React.FC<{
  w: RWidget;
  onChange?: (text: string) => void;
}> = ({ w, onChange }) => {
  const [focus, setFocus] = useState(false);
  if (!onChange) return w.text ? <div className="rb-text">{w.text}</div> : null;
  return (
    <div className={`rb-text editing ${!w.text && !focus ? "empty" : ""}`}>
      <textarea
        aria-label="Executive Summary"
        value={w.text}
        maxLength={4000}
        placeholder="Add an Executive Summary…"
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => onChange(e.target.value)}
      />
      {!w.text && !focus && (
        <div className="rb-text-hint" aria-hidden="true">
          <DSvgType01 size={96} />
          <span>Click to edit</span>
        </div>
      )}
    </div>
  );
};

/** A graph with its own Time Period loads its own figures; otherwise it shares the report's. */
const PeriodWidget: React.FC<React.ComponentProps<typeof Widget> & { own?: Period }> = ({ own, ...props }) =>
  own ? <OwnPeriodWidget {...props} period={own} /> : <Widget {...props} />;
const OwnPeriodWidget: React.FC<React.ComponentProps<typeof Widget>> = (props) => {
  const types = useMemo(() => [props.widget.type], [props.widget.type]);
  const extra = useWidgetData(props.period, types);
  return <Widget {...props} extra={extra} />;
};

const KpiCard: React.FC<{ w: RWidget; onChange?: (w: RWidget) => void }> = ({ w, onChange }) => (
  <div className="kd-card rb-kpi">
    {onChange ? (
      <>
        <input
          className="rb-kpi-value"
          aria-label="KPI value"
          placeholder="0"
          value={w.value || ""}
          maxLength={40}
          onChange={(e) => onChange({ ...w, value: e.target.value })}
        />
        <input
          className="rb-kpi-label"
          aria-label="KPI label"
          placeholder="Add a label…"
          value={w.title}
          maxLength={120}
          onChange={(e) => onChange({ ...w, title: e.target.value })}
        />
      </>
    ) : (
      <>
        <div className="rb-kpi-value">{w.value || "—"}</div>
        <div className="rb-kpi-label">{w.title}</div>
      </>
    )}
  </div>
);

// ---------------------------------------------------------------- the page
export const ReportPackageView: React.FC<{
  id: string;
  /** undefined: viewing; "" the builder (Activity Log); "options" Cover Options; "layout/<page>" Add Graphs; "options/layout/<page>" the page's Options */
  panel?: string;
  onPanel: (panel?: string) => void;
  onBack: () => void;
  onInviteClients?: () => void;
  onError: (msg: string) => void;
}> = ({ id, panel, onPanel, onBack, onInviteClients, onError }) => {
  const [r, setR] = useState<ReportDetail | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<{
    mode: "draft" | "final";
    who: Recipients;
  } | null>(null);
  const [nobody, setNobody] = useState<Recipients | null>(null);
  const [save, setSave] = useState<"saved" | "pending" | "saving" | "error">("saved");
  const [plusAt, setPlusAt] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [collapseAll, setCollapseAll] = useState<Record<string, "" | "collapse" | "expand">>({});
  const [dlMenu, setDlMenu] = useState<string | null>(null);
  // Kira' report aside: Details (the Activity Log) and Comments.
  const [asideTab, setAsideTab] = useState<"details" | "comments">("details");
  const [newVersion, setNewVersion] = useState(false);
  const [tab, setTab] = useState<WidgetTab>("metrics");
  const [filter, setFilter] = useState("");
  const csvs = useRef<Record<string, () => string>>({});
  const latest = useRef<Layout | null>(null);
  latest.current = layout;
  const [dash, setDash] = useState<any>(null);

  const load = useCallback(() => {
    api<ReportDetail>(`/api/reports/${id}`).then(
      (d) => {
        setR(d);
        setLayout(d.layout);
      },
      (e) => setError(errorText(e)),
    );
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    getDashboard().then(setDash, () => setDash({}));
  }, []);

  const final = !!r && r.status === "published" && !r.published_as_draft;
  // ?pdf=1: the page Kira's server prints for Download Report PDF (no editing, no app chrome).
  const pdf = REPORT_PDF_MODE;
  const editing = !pdf && panel !== undefined && !!r?.can_edit && !final;
  const [ready, setReady] = useState(false);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    if (!pdf) return;
    document.body.classList.add("rb-pdf");
    return () => document.body.classList.remove("rb-pdf");
  }, [pdf]);
  // Ready once the report, its graphs' data and every statement are in.
  useEffect(() => {
    if (!pdf || !r || !dash) return;
    const timer = window.setInterval(() => {
      if (!document.querySelector(".rb-statement.rb-loading, [aria-busy=true]")) {
        window.clearInterval(timer);
        window.setTimeout(() => setReady(true), 1200);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [pdf, r, dash]);
  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const res = await fetch(`/api/reports/${id}/pdf`);
      if (!res.ok) {
        let message = "Unable to create the PDF right now. Please try again.";
        try {
          message = (await res.json()).detail || message;
        } catch {
          // keep the default
        }
        throw new Error(message);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "Report.pdf";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (e) {
      onError(errorText(e));
    } finally {
      setDownloading(false);
    }
  };
  // Kira saves the builder on its own, half a second after each change.
  useEffect(() => {
    if (save !== "pending") return;
    const t = window.setTimeout(() => {
      const now = latest.current;
      if (!now) return;
      setSave("saving");
      api<{ layout: Layout; activity: ReportDetail["activity"] }>(`/api/reports/${id}/layout`, { method: "PUT", body: JSON.stringify({ layout: now }) }).then(
        (d) => {
          setSave((s) => (s === "saving" ? "saved" : s));
          setR((x) => (x ? { ...x, activity: d.activity } : x));
        },
        (e) => {
          setSave("error");
          onError(errorText(e));
        },
      );
    }, 500);
    return () => window.clearTimeout(t);
  }, [save, layout, id, onError]);
  const change = (next: Layout) => {
    setLayout(next);
    setSave("pending");
  };
  const changeSection = (sid: string, f: (s: RSection) => RSection) =>
    layout &&
    change({
      ...layout,
      sections: layout.sections.map((s) => (s.id === sid ? f(s) : s)),
    });
  const changeWidget = (sid: string, w: RWidget) =>
    changeSection(sid, (s) => ({
      ...s,
      rows: s.rows.map((row) => ({
        ...row,
        widgets: row.widgets.map((x) => (x.id === w.id ? w : x)),
      })),
    }));
  const removeWidget = (sid: string, wid: string) =>
    changeSection(sid, (s) => ({
      ...s,
      rows: s.rows
        .map((row) => ({
          ...row,
          widgets: row.widgets.filter((x) => x.id !== wid),
        }))
        .filter((row) => row.widgets.length),
    }));
  const addWidget = (sid: string, type: string) => {
    const w: RWidget = {
      id: uid(),
      type,
      title: "",
      text: "",
      ...(STATEMENT_TYPES[type] ? { options: { ...DEFAULT_OPTIONS } } : {}),
      ...(type === "KPI" ? { value: "" } : {}),
    };
    changeSection(sid, (s) => ({
      ...s,
      rows: [...s.rows, { id: uid(), widgets: [w] }],
    }));
  };
  const addPage = (at: number, kind: "summary" | "profit_and_loss" | "balance_sheet" | "cash_flow") => {
    if (!layout) return;
    const page: RSection =
      kind === "summary"
        ? {
            id: uid(),
            title: "Executive Summary",
            rows: [
              {
                id: uid(),
                widgets: [{ id: uid(), type: "Text", title: "", text: "" }],
              },
            ],
          }
        : {
            id: uid(),
            title: {
              profit_and_loss: "Profit & Loss",
              balance_sheet: "Balance Sheet",
              cash_flow: "Cash Flow",
            }[kind],
            rows: [
              {
                id: uid(),
                widgets: [
                  {
                    id: uid(),
                    type: Object.keys(STATEMENT_TYPES).find((t) => STATEMENT_TYPES[t].kind === kind)!,
                    title: "",
                    text: "",
                    options: { ...DEFAULT_OPTIONS },
                  },
                ],
              },
            ],
          };
    const sections = [...layout.sections];
    sections.splice(at, 0, page);
    change({ ...layout, sections });
    setPlusAt(null);
    onPanel(`options/layout/${page.id}`);
  };

  // ---------------------------------------------------------------- publishing (Kira' PublishReportPackage)
  const publish = async (mode: "draft" | "final") => {
    setConfirm(null);
    setNobody(null);
    setBusy(true);
    try {
      const d = await api<ReportDetail>(`/api/reports/${id}/publish`, {
        method: "POST",
        body: JSON.stringify({ as_draft: mode === "draft", notify: true }),
      });
      setR(d);
      setLayout(d.layout);
      if (mode === "final") onPanel(undefined);
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const ask = async (mode: "draft" | "final") => {
    setMenu(false);
    try {
      const who = await api<Recipients>(`/api/reports/${id}/recipients`);
      if (!who.total) {
        if (mode === "draft") setNobody(who);
        else void publish("final");
        return;
      }
      setConfirm({ mode, who });
    } catch (e) {
      onError(errorText(e));
    }
  };

  const reportPeriod: Period | null = useMemo(() => {
    if (!r) return null;
    const s = new Date(`${r.period_start}T00:00:00`);
    return r.interval === "quarter"
      ? {
          type: "quarter",
          year: s.getFullYear(),
          value: Math.floor(s.getMonth() / 3) + 1,
        }
      : r.interval === "year"
        ? { type: "year", year: s.getFullYear(), value: 1 }
        : { type: "month", year: s.getFullYear(), value: s.getMonth() + 1 };
  }, [r?.period_start, r?.interval]);
  const types = useMemo(() => WIDGETS.map((w) => w.type), []);
  const extra = useWidgetData(reportPeriod || { type: "month", year: 2026, value: 1 }, types);

  if (error) {
    return (
      <div className="rb-shell">
        <div className="rb-top">
          <button type="button" className="rb-back" onClick={onBack}>
            <DSvgArrowNarrowLeft size={20} /> Back to Reports
          </button>
        </div>
        <div className="cr-error" role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (!r || !layout || !reportPeriod) return <div className="rb-shell" aria-busy="true" />;
  const draft = r.status === "draft";
  const sharedDraft = r.status === "published" && r.published_as_draft;
  const cover = layout.cover;
  const showCodes = cover.show_account_numbers !== "off";
  const preparedBy = cover.prepared_by === "none" ? "" : cover.prepared_by === "firm" ? r.firm_name || r.prepared_by : r.author;
  const when = r.published_at || r.draft_published_at || r.updated_at;
  const dateText = new Date(when.endsWith("Z") ? when : `${when}Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const footer = (
    <footer className="rb-footer">
      <div className="rb-powered">
        <b>Powered</b> by Kira
      </div>
      <div className="rb-confidential">
        <div>
          Confidential: {r.le_name} — {dateText}
        </div>
        {cover.custom_footer && <div>{cover.custom_footer}</div>}
      </div>
    </footer>
  );
  const sectionOfPanel = panel?.startsWith("layout/") ? panel.slice(7) : panel?.startsWith("options/layout/") ? panel.slice(15) : "";
  const panelSection = layout.sections.find((s) => s.id === sectionOfPanel);
  const isStatementPage = (s: RSection) => s.rows.some((row) => row.widgets.some((w) => STATEMENT_TYPES[w.type]));

  // ---------------------------------------------------------------- side panels
  const doneButton = (
    <button type="button" className="rb-done" onClick={() => onPanel("")}>
      <DSvgCheck size={20} /> Done
    </button>
  );
  const activityPanel = (
    <aside className="rb-panel rb-aside" aria-label={asideTab === "details" ? "Details" : "Comments"}>
      <div className="rb-aside-head" role="tablist">
        <button type="button" role="tab" aria-selected={asideTab === "details"} aria-label="Details" className={asideTab === "details" ? "on" : ""} onClick={() => setAsideTab("details")}>
          <DSvgFile02 size={24} />
        </button>
        <button type="button" role="tab" aria-selected={asideTab === "comments"} aria-label="Comments" className={asideTab === "comments" ? "on" : ""} onClick={() => setAsideTab("comments")}>
          <DSvgMessageSquare02 size={24} />
        </button>
      </div>
      <div className="rb-aside-body">
        <div className="rb-aside-card">
          {asideTab === "details" ? (
            <>
              <div className="rb-aside-title">Activity Log</div>
              {r.activity.length ? (
                [...r.activity].reverse().map((a, i) => (
                  <div key={i} className="rb-act">
                    <div className="rb-act-who">
                      <b>{a.who || "Kira"}</b>
                      <small>{stamp(a.at)}</small>
                    </div>
                    <span>{ACTIVITY[a.kind] || a.kind}</span>
                  </div>
                ))
              ) : (
                <div>This report has no recorded activity yet.</div>
              )}
            </>
          ) : (
            <ThreadPanel kind="report" objectId={id} objectName={`${cover.title || r.title} · ${r.period_name}`} link={`/@${WORKSPACE_SLUG}/report/${id}`} onError={onError} />
          )}
        </div>
      </div>
    </aside>
  );
  const coverPanel = (
    <aside className="rb-panel" aria-label="Cover Options">
      <div className="rb-panel-head">
        <span>Cover Options</span>
        {doneButton}
      </div>
      <label className="rb-field">
        <span className="strong">Title</span>
        <input value={cover.title} placeholder={r.title} maxLength={120} onChange={(e) => change({ ...layout, cover: { ...cover, title: e.target.value } })} />
      </label>
      <label className="rb-field">
        <span>Prepared by</span>
        <select
          className="rb-uselect wide"
          value={cover.prepared_by}
          onChange={(e) =>
            change({
              ...layout,
              cover: {
                ...cover,
                prepared_by: e.target.value as Layout["cover"]["prepared_by"],
              },
            })
          }
        >
          <option value="author">{r.author}</option>
          {(r.firm_name || r.prepared_by) && <option value="firm">{r.firm_name || r.prepared_by}</option>}
          <option value="none">None</option>
        </select>
      </label>
      <label className="rb-field">
        <span className="strong">Custom Footer</span>
        <textarea
          value={cover.custom_footer}
          maxLength={600}
          placeholder={r.disclaimer}
          onChange={(e) =>
            change({
              ...layout,
              cover: { ...cover, custom_footer: e.target.value },
            })
          }
        />
      </label>
      <label className="rb-field">
        <span>Show Account Numbers</span>
        <select
          className="rb-uselect wide"
          value={cover.show_account_numbers}
          onChange={(e) =>
            change({
              ...layout,
              cover: {
                ...cover,
                show_account_numbers: e.target.value as "auto" | "off",
              },
            })
          }
        >
          <option value="auto">Automatic</option>
          <option value="off">Off</option>
        </select>
      </label>
      <div className="rb-covers-head">Covers</div>
      <div className="rb-covers">
        {COVERS.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`rb-cover-tile ${cover.cover === c.key ? "on" : ""}`}
            aria-pressed={cover.cover === c.key}
            onClick={() => change({ ...layout, cover: { ...cover, cover: c.key } })}
          >
            <span className={`rb-cover-art cover-${c.key}`} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
    </aside>
  );
  const text = filter.trim().toLowerCase();
  const offered = [...WIDGETS.map((w) => ({ type: w.type, tab: w.tab, title: w.title })), ...DRAWER_EXTRA].filter((w) =>
    text ? w.title.toLowerCase().includes(text) : w.tab === tab,
  );
  const addPanel = panelSection && (
    <aside className="rb-panel rb-add" aria-label="Add Graphs">
      <div className="rb-panel-top">
        <div className="rb-panel-head">
          <span>Add Graphs</span>
          {doneButton}
        </div>
        <div className="kde-tabs rb-tabs" role="radiogroup" aria-label="Graph type">
          {DRAWER_TABS.map((t) => {
            const def = TABS.find((x) => x.tab === t)!;
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={tab === t}
                aria-label={def.label}
                className={tab === t && !text ? "on" : ""}
                onClick={() => setTab(t)}
              >
                <def.Icon />
              </button>
            );
          })}
        </div>
        <label className="rb-filter">
          <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
      </div>
      <div className="rb-cards">
        {offered.map((w) => (
          <button key={w.type} type="button" className="rb-card" title={`Add ${w.title}`} onClick={() => addWidget(panelSection.id, w.type)}>
            {STATEMENT_TYPES[w.type] ? (
              <div className="rb-card-plain">
                <b>{w.title}</b>
                <small>The full statement, with its own options</small>
              </div>
            ) : w.type === "KPI" ? (
              <div className="rb-card-plain">
                <b>KPI</b>
                <small>A figure and a label of your own</small>
              </div>
            ) : (
              <Widget
                widget={
                  {
                    id: `side-${w.type}`,
                    type: w.type,
                    text: "",
                  } as LayoutWidget
                }
                period={reportPeriod}
                data={dash}
                extra={extra}
                size="s"
                preview
              />
            )}
          </button>
        ))}
      </div>
    </aside>
  );
  const optionsPanel = panelSection && (
    <aside className="rb-panel rb-options" aria-label="Page Options">
      <div className="rb-panel-head">
        <span>{panelSection.title || "Page"}</span>
        {doneButton}
      </div>
      <label className="rb-field">
        <span className="strong">Page Title</span>
        <input
          value={panelSection.title}
          maxLength={120}
          onChange={(e) =>
            changeSection(panelSection.id, (s) => ({
              ...s,
              title: e.target.value,
            }))
          }
        />
      </label>
      {panelSection.rows
        .flatMap((row) => row.widgets)
        .map((w) => {
          const meta = STATEMENT_TYPES[w.type];
          const o = { ...DEFAULT_OPTIONS, ...(w.options || {}) };
          const set = (patch: Partial<StatementOptions>) =>
            changeWidget(panelSection.id, {
              ...w,
              options: { ...o, ...patch },
            });
          return (
            <div key={w.id} className="rb-opt-block">
              <div className="rb-opt-name">{meta?.title || specOf(w.type)?.title || w.type}</div>
              {w.type !== "Text" && w.type !== "KPI" && (
                <label className="rb-field">
                  <span>Title</span>
                  <input
                    value={w.title}
                    placeholder={meta?.title || specOf(w.type)?.title || ""}
                    maxLength={120}
                    onChange={(e) =>
                      changeWidget(panelSection.id, {
                        ...w,
                        title: e.target.value,
                      })
                    }
                  />
                </label>
              )}
              {w.type !== "Text" && w.type !== "KPI" && (
                <div className="rb-field">
                  <span className="strong rb-tp-label">Time Period</span>
                  <TimePeriodPicker value={w.period} reportPeriodName={r.period_name} onChange={(period) => changeWidget(panelSection.id, { ...w, period })} />
                </div>
              )}
              {meta && (
                <>
                  {meta.kind === "profit_and_loss" && (
                    <div className="rb-drill">
                      <div className="rb-inline">
                        <span>Drill down by</span>
                        <select
                          className="rb-uselect"
                          aria-label="Drill down by"
                          value={o.drill_by}
                          onChange={(e) =>
                            set({
                              drill_by: e.target.value as StatementOptions["drill_by"],
                              drill_ids: [],
                            })
                          }
                        >
                          <option value="">None</option>
                          <option value="department">Department</option>
                          <option value="location">Location</option>
                        </select>
                      </div>
                      {o.drill_by && (
                        <div className="rb-drill-more">
                          <DimensionChooser
                            kind={o.drill_by}
                            chosen={o.drill_ids}
                            hideOther={o.hide_other}
                            hideUnassigned={o.hide_unassigned}
                            onChange={(patch) => set(patch)}
                          />
                        </div>
                      )}
                    </div>
                  )}
                  <div className="rb-inline">
                    <span>Number Format</span>
                    <select
                      className="rb-uselect"
                      aria-label="Number Format"
                      value={o.number_format}
                      onChange={(e) =>
                        set({
                          number_format: e.target.value as "rounded" | "decimal",
                        })
                      }
                    >
                      <option value="rounded">Rounded</option>
                      <option value="decimal">Decimal</option>
                    </select>
                  </div>
                  {TOGGLES.filter((t) => t.on.includes(meta.kind)).map((t) => {
                    const disabled = !!o.drill_by && t.key !== "trendline";
                    const on = !!o[t.key] && !disabled;
                    return (
                      <div key={t.key} className={`rb-inline rb-toggle-row ${disabled ? "disabled" : ""}`}>
                        <span>{t.label}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={t.label}
                          className="rs-toggle"
                          data-on={on ? "" : undefined}
                          data-disabled={disabled ? "" : undefined}
                          onClick={() =>
                            set({
                              [t.key]: !o[t.key],
                            } as Partial<StatementOptions>)
                          }
                        >
                          <span />
                        </button>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          );
        })}
      <button type="button" className="rb-delete-page" onClick={() => setDeleting(panelSection.id)}>
        <DSvgTrash01 size={20} /> Delete Page…
      </button>
    </aside>
  );
  const sidePanel = !editing
    ? activityPanel
    : panel === "options"
      ? coverPanel
      : panel?.startsWith("layout/") && panelSection
        ? addPanel
        : panel?.startsWith("options/layout/") && panelSection
          ? optionsPanel
          : activityPanel;

  // ---------------------------------------------------------------- pages
  const plus = (at: number) =>
    editing && (
      <div className="rb-plus-row">
        <button type="button" className="rb-plus" aria-label="Add page" onClick={() => setPlusAt(plusAt === at ? null : at)}>
          <DSvgPlus size={16} />
        </button>
        {plusAt === at && (
          <div className="cr-menu rb-plus-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => addPage(at, "summary")}>
              Executive Summary
            </button>
            <button type="button" role="menuitem" onClick={() => addPage(at, "profit_and_loss")}>
              Profit & Loss
            </button>
            <button type="button" role="menuitem" onClick={() => addPage(at, "balance_sheet")}>
              Balance Sheet
            </button>
            <button type="button" role="menuitem" onClick={() => addPage(at, "cash_flow")}>
              Cash Flow
            </button>
          </div>
        )}
      </div>
    );
  return (
    <div className={`rb-shell ${editing ? "editing" : ""} ${pdf ? "rb-print" : ""}`} data-ready={pdf && ready ? "" : undefined}>
      <div className="rb-top">
        <button type="button" className="rb-back" onClick={onBack}>
          <DSvgArrowNarrowLeft size={20} /> Back to Reports
        </button>
        <div className="rb-actions">
          {editing && (
            <span className={`rb-save ${save}`} title={save === "saved" ? "All changes saved" : save === "error" ? "Not saved" : "Saving…"} aria-live="polite">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                <path d="M7 18a4.5 4.5 0 0 1-.9-8.9A6 6 0 0 1 17.7 8 4.5 4.5 0 0 1 17 18H7Z" strokeLinejoin="round" />
                {save === "saved" && <path d="m9.5 13 2 2 3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </span>
          )}
          {!editing && (
            <button
              type="button"
              className="cr-btn ghost rb-pdf-btn"
              aria-label="Download Report PDF"
              disabled={downloading}
              onClick={() => void downloadPdf()}
            >
              <span className="rb-pdf-badge" aria-hidden="true">
                PDF
              </span>{" "}
              {downloading ? "Preparing…" : "Download"}
            </button>
          )}
          {!editing && r.can_edit && draft && (
            <button type="button" className="cr-btn ghost" onClick={() => onPanel("options")}>
              <DSvgEdit02 size={20} /> Resume Editing
            </button>
          )}
          {!editing && r.can_edit && !draft && (
            <button type="button" className="cr-btn ghost" onClick={() => setNewVersion(true)}>
              <DSvgEdit02 size={20} /> New Version…
            </button>
          )}
          {r.can_edit && draft && !editing && (
            <button
              type="button"
              className="cr-btn ghost"
              title="Update this report with the latest data."
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const d = await api<ReportDetail>(`/api/reports/${id}/refresh`, { method: "POST" });
                  setR(d);
                } catch (e) {
                  onError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <DSvgRefreshCw01 size={20} /> Refresh
            </button>
          )}
          {r.can_edit && draft && r.affiliated && (
            <div className="cr-split">
              <button type="button" className="cr-btn primary split" disabled={busy} onClick={() => void ask("draft")}>
                <DSvgEdit02 size={20} /> {busy ? "Sending…" : "Publish Draft"}
              </button>
              <button type="button" className="cr-btn primary split-more" aria-label="More" disabled={busy} onClick={() => setMenu((v) => !v)}>
                <DSvgChevronDown size={20} />
              </button>
              {menu && (
                <div className="cr-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                  <button type="button" role="menuitem" onClick={() => void ask("final")}>
                    {busy ? "Sending…" : "Publish Final"}
                  </button>
                </div>
              )}
            </div>
          )}
          {r.can_edit && draft && !r.affiliated && (
            <button type="button" className="cr-btn primary" disabled={busy} onClick={() => void publish("final")}>
              {busy ? "Sending…" : "Publish Final"}
            </button>
          )}
          {r.can_edit && sharedDraft && (
            <button type="button" className="cr-btn primary" disabled={busy} onClick={() => void (r.affiliated ? ask("final") : publish("final"))}>
              <DSvgShieldTick size={20} /> {busy ? "Sending…" : "Publish Final Version"}
            </button>
          )}
        </div>
      </div>
      <div className="rb-body">
        <div className="rb-canvas">
          <section className={`rb-page rb-cover cover-${cover.cover}`}>
            {editing && (
              <button
                type="button"
                className={`rb-pill rb-cover-options ${panel === "options" ? "on" : ""}`}
                onClick={() => onPanel(panel === "options" ? "" : "options")}
              >
                <DSvgSettings01 size={20} /> Options
              </button>
            )}
            <div className="rb-cover-box">
              <div className="rb-cover-entity">{r.le_name}</div>
              <div className="rb-cover-title">{cover.title || r.title}</div>
              <div className="rb-cover-period">{r.period_name}</div>
              {preparedBy && <div className="rb-cover-by">Prepared by {preparedBy}</div>}
            </div>
            {(draft || sharedDraft) && <div className="rb-draft">DRAFT</div>}
            {footer}
          </section>
          {plus(0)}
          {layout.sections.map((s, si) => (
            <React.Fragment key={s.id}>
              <section className={`rb-page rb-section ${sectionOfPanel === s.id ? "focused" : ""}`}>
                <header className="rb-page-head">
                  <h2>
                    <SplitTitle text={s.title} />
                  </h2>
                  <div className="rb-page-actions">
                    {isStatementPage(s) && (
                      <div className="rb-collapse" role="group" aria-label="Sections">
                        <button
                          type="button"
                          title="Collapse Sections"
                          aria-label="Collapse Sections"
                          className={collapseAll[s.id] === "collapse" ? "on" : ""}
                          onClick={() =>
                            setCollapseAll({
                              ...collapseAll,
                              [s.id]: "collapse",
                            })
                          }
                        >
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.5}>
                            <rect x="4" y="5" width="16" height="14" rx="2" />
                            <path d="M4 12h16" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="Collapse Parent Sections"
                          aria-label="Collapse Parent Sections"
                          onClick={() =>
                            setCollapseAll({
                              ...collapseAll,
                              [s.id]: "collapse",
                            })
                          }
                        >
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.5}>
                            <rect x="4" y="5" width="16" height="14" rx="2" />
                            <path d="M4 10h16M4 14h16" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="Expand Sections"
                          aria-label="Expand Sections"
                          className={collapseAll[s.id] !== "collapse" ? "on" : ""}
                          onClick={() => setCollapseAll({ ...collapseAll, [s.id]: "expand" })}
                        >
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.5}>
                            <rect x="5" y="5" width="14" height="14" rx="2" />
                          </svg>
                        </button>
                      </div>
                    )}
                    {editing && (
                      <>
                        <button
                          type="button"
                          className={`rb-pill ${panel === `options/layout/${s.id}` ? "on" : ""}`}
                          onClick={() => onPanel(`options/layout/${s.id}`)}
                        >
                          <DSvgSettings01 size={20} /> Options
                        </button>
                        <button type="button" className={`rb-pill ${panel === `layout/${s.id}` ? "on" : ""}`} onClick={() => onPanel(`layout/${s.id}`)}>
                          <DSvgPlus size={20} /> Add
                        </button>
                      </>
                    )}
                    {isStatementPage(s) && (
                      <div className="rb-dl">
                        <button type="button" className="rb-icon-btn" aria-label="Download options" onClick={() => setDlMenu(dlMenu === s.id ? null : s.id)}>
                          <DSvgDownload01 size={20} />
                        </button>
                        {dlMenu === s.id && (
                          <div className="cr-menu" role="menu" onMouseLeave={() => setDlMenu(null)}>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setDlMenu(null);
                                const parts = s.rows
                                  .flatMap((row) => row.widgets)
                                  .map((w) => csvs.current[w.id]?.())
                                  .filter(Boolean);
                                const blob = new Blob([parts.join("\n\n")], {
                                  type: "text/csv",
                                });
                                const a = document.createElement("a");
                                a.href = URL.createObjectURL(blob);
                                a.download = `${r.le_name} ${s.title} ${r.period_name}.csv`;
                                a.click();
                              }}
                            >
                              Download CSV
                            </button>
                            <button type="button" role="menuitem" onClick={() => (setDlMenu(null), void downloadPdf())}>
                              Download PDF
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </header>
                <div className="rb-page-body">
                  {s.rows.map((row) => (
                    <div
                      key={row.id}
                      className="rb-row-grid"
                      style={{
                        gridTemplateColumns: `repeat(${row.widgets.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {row.widgets.map((w) => (
                        <div key={w.id} className="rb-widget">
                          {STATEMENT_TYPES[w.type] ? (
                            <ReportStatement
                              packageId={id}
                              widget={w}
                              showCodes={showCodes}
                              collapsedAll={collapseAll[s.id] || ""}
                              registerCsv={(wid, f) => (csvs.current[wid] = f)}
                              onToggleSection={(key) => {
                                const o = {
                                  ...DEFAULT_OPTIONS,
                                  ...(w.options || {}),
                                };
                                const next = o.collapsed.includes(key) ? o.collapsed.filter((k) => k !== key) : [...o.collapsed, key];
                                setCollapseAll({ ...collapseAll, [s.id]: "" });
                                if (editing)
                                  changeWidget(s.id, {
                                    ...w,
                                    options: { ...o, collapsed: next },
                                  });
                                else
                                  setLayout({
                                    ...layout,
                                    sections: layout.sections.map((x) =>
                                      x.id !== s.id
                                        ? x
                                        : {
                                            ...x,
                                            rows: x.rows.map((rr) => ({
                                              ...rr,
                                              widgets: rr.widgets.map((y) =>
                                                y.id === w.id
                                                  ? {
                                                      ...y,
                                                      options: {
                                                        ...o,
                                                        collapsed: next,
                                                      },
                                                    }
                                                  : y,
                                              ),
                                            })),
                                          },
                                    ),
                                  });
                              }}
                            />
                          ) : w.type === "Text" ? (
                            <ReportText w={w} onChange={editing ? (text) => changeWidget(s.id, { ...w, text }) : undefined} />
                          ) : w.type === "KPI" ? (
                            <KpiCard w={w} onChange={editing ? (nw) => changeWidget(s.id, nw) : undefined} />
                          ) : (
                            <>
                              {w.title && <div className="rb-widget-title">{w.title}</div>}
                              <PeriodWidget
                                own={w.period?.p}
                                widget={w as unknown as LayoutWidget}
                                period={reportPeriod}
                                data={dash}
                                extra={extra}
                                size={sizeFor(row.widgets.length)}
                                editing={editing}
                                onTextChange={
                                  editing && w.type === "Text"
                                    ? (value) =>
                                        changeWidget(s.id, {
                                          ...w,
                                          text: value,
                                        })
                                    : undefined
                                }
                              />
                            </>
                          )}
                          {editing && (
                            <button
                              type="button"
                              className="rb-x"
                              aria-label={`Remove ${STATEMENT_TYPES[w.type]?.title || specOf(w.type)?.title || w.type}`}
                              title="Remove"
                              onClick={() => removeWidget(s.id, w.id)}
                            >
                              <DSvgXClose size={18} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                  {!s.rows.length && <div className="rb-empty">This page is empty. {editing ? "Use Add to put graphs, lists and text on it." : ""}</div>}
                </div>
                {footer}
              </section>
              {plus(si + 1)}
            </React.Fragment>
          ))}
        </div>
        <React.Fragment key={panel ?? "view"}>{sidePanel}</React.Fragment>
      </div>
      {newVersion && (
        <div className="cr-overlay" role="presentation">
          <div className="cr-modal cr-alert" role="alertdialog" aria-label="Create a New Version?">
            <div className="cr-modal-head">
              <DSvgAlertTriangle size={22} /> Create a New Version?
            </div>
            <div className="cr-modal-body">Any changes will not be visible to others until you publish the report again.</div>
            <div className="cr-modal-foot">
              <button type="button" className="cr-btn ghost" onClick={() => setNewVersion(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="cr-btn primary"
                disabled={busy}
                onClick={async () => {
                  setNewVersion(false);
                  if (!final) {
                    onPanel("");
                    return;
                  }
                  setBusy(true);
                  try {
                    const copy = await api<ReportDetail>(`/api/reports/${id}/duplicate`, { method: "POST" });
                    window.location.assign(`/@${WORKSPACE_SLUG}/report/${copy.id}/edit`);
                  } catch (e) {
                    onError(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                New Version
              </button>
            </div>
          </div>
        </div>
      )}
      {deleting && (
        <div className="cr-overlay" role="presentation">
          <div className="cr-modal cr-alert" role="alertdialog" aria-label="Delete this page?">
            <div className="cr-modal-head">
              <DSvgAlertTriangle size={22} /> Delete this page?
            </div>
            <div className="cr-modal-body">Everything on this page will be removed from the report.</div>
            <div className="cr-modal-foot">
              <button type="button" className="cr-btn ghost" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="cr-btn error"
                onClick={() => {
                  change({
                    ...layout,
                    sections: layout.sections.filter((x) => x.id !== deleting),
                  });
                  setDeleting(null);
                  onPanel("");
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {confirm && (
        <div className="cr-overlay" role="presentation">
          <div className="cr-modal cr-alert" role="alertdialog" aria-label={confirm.mode === "draft" ? "Publish Draft?" : "Publish Final?"}>
            <div className="cr-modal-head">
              <DSvgAlertTriangle size={22} /> {confirm.mode === "draft" ? "Publish Draft?" : "Publish Final?"}
            </div>
            <div className="cr-modal-body">
              Publishing this {confirm.mode === "draft" ? "draft" : "final version"} will send the report to{" "}
              {recipientList(
                confirm.who.recipients.map((p) => p.name),
                confirm.who.total,
              )}
            </div>
            <div className="cr-modal-foot">
              <button type="button" className="cr-btn ghost" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button type="button" className="cr-btn primary" onClick={() => void publish(confirm.mode)}>
                {confirm.mode === "draft" ? "Publish Draft" : "Publish Final"}
              </button>
            </div>
          </div>
        </div>
      )}
      {nobody && (
        <div className="cr-overlay" role="presentation">
          <div className="cr-modal cr-alert" role="alertdialog" aria-label={`No clients on ${nobody.client_org}`}>
            <div className="cr-modal-head">
              <DSvgAlertTriangle size={22} /> No clients on {nobody.client_org}
            </div>
            <div className="cr-modal-body">
              No clients have been added to {nobody.client_org} on Kira. Invite clients so they are notified of newly published reports.
            </div>
            <div className="cr-modal-foot">
              <button type="button" className="cr-btn ghost" onClick={() => void publish("draft")}>
                Publish Draft
              </button>
              <button type="button" className="cr-btn primary" disabled={!onInviteClients} onClick={() => (setNobody(null), onInviteClients?.())}>
                Invite Clients
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
