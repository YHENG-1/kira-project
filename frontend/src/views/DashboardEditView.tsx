// The dashboard's Edit page, as Kira has it (/home/edit/<period>): the dashboard's widgets in
// their rows, each with a remove button; a side panel named after the dashboard (rename it in
// place, up to 24 characters) with Metrics, Statements, Lists and Custom tabs (and Dimensions
// once there are departments or locations), a Filter that searches every tab, and a card for
// each widget not yet on the dashboard. Cards are dragged in: into a new row between rows, or
// into a row beside the widgets already there (four at most). Widgets on the dashboard are
// dragged the same way to move them, or back onto the side panel to take them off. Every
// change is saved on its own half a second later, and again on leaving; Done just closes.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChartColumnBig, Pencil, Search, X } from "lucide-react";
import { getDashboardLayout, newLayoutId, peekDashboardLayout, saveDashboardLayout, type DashboardLayout, type LayoutSection, type LayoutWidget } from "../graphql/layout";
import { Period } from "../routing";
import { rowColumns, sizeFor, specOf, useWidgetData, Widget, WIDGETS, type WidgetTab } from "../components/DashboardWidgets";
import { SkeletonDashboardGrid } from "../components/Skeleton";
import { useDimensions } from "./DimensionsView";
import "../chart-page.css";
import "../dashboard-edit.css";

const MAX_PER_ROW = 4;
const NAME_MAX = 24;
const SAVE_AFTER_MS = 500;

type SvgIcon = React.FC<{ className?: string }>;

/** Kira `svgs-YFJQ5zAP.js` exact tab icons (SvgTrendUp01, SvgFile02, SvgDotpoints01, SvgRollerBrush, SvgDataflow04). */
const MetricsTabIcon: SvgIcon = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="m22 7-7.869 7.869c-.396.396-.594.594-.822.668a1 1 0 0 1-.618 0c-.228-.074-.426-.272-.822-.668L9.13 12.13c-.396-.396-.594-.594-.822-.668a1 1 0 0 0-.618 0c-.228.074-.426.272-.822.668L2 17M22 7h-7m7 0v7"
    />
  </svg>
);

const StatementsTabIcon: SvgIcon = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M14 11H8m2 4H8m8-8H8m12-.2v10.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 22 16.88 22 15.2 22H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 19.72 4 18.88 4 17.2V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8"
    />
  </svg>
);

const ListsTabIcon: SvgIcon = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      d="M21 12H9m12-6H9m12 12H9m-4-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0m0-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0m0 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0"
    />
  </svg>
);

const CustomTabIcon: SvgIcon = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M19 4.5c0 .465 0 .697-.038.89a2 2 0 0 1-1.572 1.572C17.197 7 16.965 7 16.5 7h-11c-.465 0-.697 0-.89-.038A2 2 0 0 1 3.038 5.39C3 5.197 3 4.965 3 4.5s0-.697.038-.89A2 2 0 0 1 4.61 2.038C4.803 2 5.035 2 5.5 2h11c.465 0 .697 0 .89.038a2 2 0 0 1 1.572 1.572c.038.193.038.425.038.89m0 0c.932 0 1.398 0 1.765.152a2 2 0 0 1 1.083 1.083C22 6.102 22 6.568 22 7.5v.3c0 1.12 0 1.68-.218 2.108a2 2 0 0 1-.874.874C20.48 11 19.92 11 18.8 11h-3.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C12 12.52 12 13.08 12 14.2v.8m-.4 7h.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C14 21.24 14 20.96 14 20.4v-3.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C13.24 15 12.96 15 12.4 15h-.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C10 15.76 10 16.04 10 16.6v3.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C10.76 22 11.04 22 11.6 22"
    />
  </svg>
);

const DimensionsTabIcon: SvgIcon = ({ className }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M4 18v-.2c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 13 7.12 13 8.8 13h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 15.28 20 16.12 20 17.8v.2M4 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4m16 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 0V8M6 8h12c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C21 6.398 21 5.932 21 5s0-1.398-.152-1.765a2 2 0 0 0-1.083-1.083C19.398 2 18.932 2 18 2H6c-.932 0-1.398 0-1.765.152a2 2 0 0 0-1.083 1.083C3 3.602 3 4.068 3 5s0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C4.602 8 5.068 8 6 8"
    />
  </svg>
);

export const TABS: { tab: WidgetTab; label: string; Icon: SvgIcon }[] = [
  { tab: "metrics", label: "Metrics", Icon: MetricsTabIcon },
  { tab: "statements", label: "Statements", Icon: StatementsTabIcon },
  { tab: "lists", label: "Lists", Icon: ListsTabIcon },
  { tab: "custom", label: "Custom", Icon: CustomTabIcon },
  { tab: "dimensions", label: "Dimensions", Icon: DimensionsTabIcon },
];

type Drag = { kind: "new"; type: string } | { kind: "move"; id: string };
type Target = { kind: "row"; index: number } | { kind: "col"; rowId: string; index: number } | { kind: "panel" };

// ---------------------------------------------------------------- changing the layout
function without(section: LayoutSection, id: string): LayoutSection {
  return {
    ...section,
    rows: section.rows.map((r) => ({ ...r, widgets: r.widgets.filter((w) => w.id !== id) })).filter((r) => r.widgets.length > 0),
  };
}

/** Puts a widget where it was dropped, taking it from where it was if it was moved. */
function place(section: LayoutSection, widget: LayoutWidget, target: Target): LayoutSection {
  const from = section.rows.findIndex((r) => r.widgets.some((w) => w.id === widget.id));
  const fromRow = from >= 0 ? section.rows[from] : null;
  const fromIndex = fromRow ? fromRow.widgets.findIndex((w) => w.id === widget.id) : -1;
  if (target.kind === "row") {
    // A row emptied by the move, above where it lands, no longer counts.
    const emptied = fromRow && fromRow.widgets.length === 1 && from < target.index ? 1 : 0;
    const rest = without(section, widget.id);
    const at = target.index - emptied;
    return { ...rest, rows: [...rest.rows.slice(0, at), { id: newLayoutId(), widgets: [widget] }, ...rest.rows.slice(at)] };
  }
  if (target.kind === "col") {
    let index = target.index;
    if (fromRow && fromRow.id === target.rowId) {
      if (fromIndex === index || fromIndex + 1 === index) return section;
      if (fromIndex < index) index -= 1;
    }
    const rest = without(section, widget.id);
    return {
      ...rest,
      rows: rest.rows.map((r) => (r.id === target.rowId ? { ...r, widgets: [...r.widgets.slice(0, index), widget, ...r.widgets.slice(index)] } : r)),
    };
  }
  return without(section, widget.id);
}

// ---------------------------------------------------------------- the page
export const DashboardEditView: React.FC<{
  period: Period;
  data: any;
  isAdmin: boolean;
  onBack: () => void;
  onError: (message: string) => void;
}> = ({ period, data, isAdmin, onBack, onError }) => {
  const [layout, setLayout] = useState<DashboardLayout | null>(peekDashboardLayout);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<WidgetTab>("metrics");
  const [filter, setFilter] = useState("");
  const [name, setName] = useState(() => peekDashboardLayout()?.sections[0]?.title || "");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string>("");
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const hasDimensions = departments.length + locations.length > 0;
  const cardsRef = useRef<HTMLDivElement>(null);
  const latest = useRef<{ layout: DashboardLayout | null; dirty: boolean }>({ layout: null, dirty: false });
  latest.current = { layout, dirty };

  useEffect(() => {
    if (!isAdmin) {
      onError("Only an admin can edit the dashboard.");
      onBack();
      return;
    }
    getDashboardLayout()
      .then((l) => {
        setLayout(l);
        setName(l.sections[0]?.title || "");
      })
      .catch((e) => onError(e.message));
  }, []);

  const save = useCallback(() => {
    const { layout: now, dirty: changed } = latest.current;
    if (!now || !changed) return Promise.resolve();
    setDirty(false);
    return saveDashboardLayout(now).then(
      () => undefined,
      (e) => {
        setDirty(true);
        onError(e.message);
      }
    );
  }, [onError]);
  // Saved on its own shortly after each change, when the page is hidden, and on leaving.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(save, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, layout, save]);
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      save();
    };
  }, [save]);

  const section = layout?.sections[0] || null;
  const change = (next: LayoutSection) => {
    if (!layout) return;
    setLayout({ ...layout, sections: [next, ...layout.sections.slice(1)] });
    setDirty(true);
  };
  const types = useMemo(() => WIDGETS.map((w) => w.type), []);
  const extra = useWidgetData(period, types);

  // The side panel keeps placed widgets visible in the drawer (as on Kira): the open tab's widgets, or with a filter, every tab's.
  const text = filter.trim().toLowerCase();
  const offered = WIDGETS.filter((w) => w.tab !== "dimensions" || hasDimensions).filter((w) => (text ? w.title.toLowerCase().includes(text) : w.tab === tab));

  // ---------------------------------------------------------------- dragging
  const widgetOf = (d: Drag): LayoutWidget | null => {
    if (d.kind === "new") return { id: newLayoutId(), type: d.type, text: "" };
    for (const r of section?.rows || []) for (const w of r.widgets) if (w.id === d.id) return w;
    return null;
  };
  const allowed = (target: Target) => {
    if (!drag || !section) return false;
    if (target.kind === "panel") return drag.kind === "move";
    if (target.kind === "row") return true;
    const row = section.rows.find((r) => r.id === target.rowId);
    const inRow = drag.kind === "move" && row?.widgets.some((w) => w.id === drag.id);
    return !!row && (inRow || row.widgets.length < MAX_PER_ROW);
  };
  const keyOf = (t: Target) => (t.kind === "row" ? `row:${t.index}` : t.kind === "col" ? `col:${t.rowId}:${t.index}` : "panel");
  const dropProps = (target: Target) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!allowed(target)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== keyOf(target)) setOver(keyOf(target));
    },
    onDragLeave: () => over === keyOf(target) && setOver(""),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const d = drag;
      setDrag(null);
      setOver("");
      if (!d || !section || !allowed(target)) return;
      const widget = widgetOf(d);
      if (widget) change(place(section, widget, target));
    },
  });
  const dragProps = (d: Drag, label: string) => ({
    draggable: true,
    "aria-roledescription": "draggable",
    "aria-label": label,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", d.kind === "new" ? d.type : d.id);
      setDrag(d);
    },
    onDragEnd: () => {
      setDrag(null);
      setOver("");
    },
  });
  const gutter = (target: Target, className: string) => (
    <div className={`${className} ${drag && allowed(target) ? "live" : ""} ${over === keyOf(target) ? "over" : ""}`} data-target={keyOf(target)} {...dropProps(target)} />
  );

  // ---------------------------------------------------------------- the name
  const rename = () => {
    if (!section) return;
    const clean = name.trim();
    if (!clean) setName(section.title);
    else if (clean !== section.title) change({ ...section, title: clean });
    else setName(section.title);
  };

  const done = () => {
    save();
    onBack();
  };

  return (
    <div className={`kch-page kde-page ${drag ? "dragging" : ""}`}>
      <div className="kde-top">
        <button type="button" className="kch-back" onClick={done}>
          <ArrowLeft size={18} /> Back to Dashboard
        </button>
        <button type="button" className="kde-done" onClick={done}>
          Done
        </button>
      </div>
      <div className="kde-stage">
        <main className="kde-main" aria-label="Dashboard layout">
          {!section ? (
            <div className="kde-empty" aria-busy="true">
              <SkeletonDashboardGrid cards={6} />
            </div>
          ) : section.rows.length === 0 ? (
            <div className={`kde-empty ${over === "row:0" ? "over" : ""}`} data-target="row:0" {...dropProps({ kind: "row", index: 0 })}>
              <ChartColumnBig size={40} strokeWidth={1.4} aria-hidden="true" />
              <div>{drag ? "Drop the chart here…" : "Drag & drop charts, financial statements, insights, and more…"}</div>
            </div>
          ) : (
            <>
              {section.rows.map((row, r) => (
                <React.Fragment key={row.id}>
                  {gutter({ kind: "row", index: r }, "kde-gap-row")}
                  <div className="kde-row" style={rowColumns(row)} data-row={r}>
                    {row.widgets.map((w, i) => (
                      <div key={w.id} className={`kde-item ${drag?.kind === "move" && drag.id === w.id ? "moving" : ""}`} {...dragProps({ kind: "move", id: w.id }, specOf(w.type)?.title || w.type)}>
                        {gutter({ kind: "col", rowId: row.id, index: i }, "kde-gap-col before")}
                        {i === row.widgets.length - 1 && gutter({ kind: "col", rowId: row.id, index: i + 1 }, "kde-gap-col after")}
                        <Widget
                          widget={w}
                          period={period}
                          data={data}
                          extra={extra}
                          size={sizeFor(row.widgets.length)}
                          editing
                          onTextChange={(value) => change({ ...section, rows: section.rows.map((x) => ({ ...x, widgets: x.widgets.map((y) => (y.id === w.id ? { ...y, text: value } : y)) })) })}
                        />
                        <button type="button" className="kde-x" aria-label={`Remove ${specOf(w.type)?.title || w.type}`} title="Remove" onClick={() => change(without(section, w.id))}>
                          <X size={22} strokeWidth={1.6} />
                        </button>
                      </div>
                    ))}
                  </div>
                </React.Fragment>
              ))}
              {gutter({ kind: "row", index: section.rows.length }, "kde-gap-row last")}
            </>
          )}
        </main>

        <aside className={`kde-side ${over === "panel" ? "over" : ""}`} aria-label="Add to the dashboard" data-target="panel" {...dropProps({ kind: "panel" })}>
          <div className="kde-side-head">
            <div className="kde-name-row">
              <div className="kde-name-wrap">
                <input
                  className="kde-name"
                  aria-label="Dashboard name"
                  value={name}
                  maxLength={NAME_MAX}
                  placeholder="Enter dashboard name…"
                  readOnly={!section}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={rename}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
                {section && <Pencil className="kde-name-pencil" size={14} strokeWidth={1.6} aria-hidden="true" />}
              </div>
            </div>
            <div className="kde-tabs" role="radiogroup" aria-label="Widget kinds">
              {TABS.filter((t) => t.tab !== "dimensions" || hasDimensions).map(({ tab: t, label, Icon }) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={tab === t}
                  aria-label={label}
                  title={label}
                  className={tab === t ? "on" : ""}
                  onClick={() => {
                    setTab(t);
                    setFilter("");
                    cardsRef.current?.scrollTo({ top: 0 });
                  }}
                >
                  <Icon className={t === "dimensions" ? "kde-tab-dim" : "kde-tab-ico"} />
                </button>
              ))}
            </div>
            <label className="kde-filter">
              <Search size={16} />
              <input value={filter} placeholder="Filter…" aria-label="Filter" onChange={(e) => setFilter(e.target.value)} />
              {filter && (
                <button
                  type="button"
                  className="kde-filter-clear"
                  aria-label="Clear filter"
                  onClick={(e) => {
                    e.preventDefault();
                    setFilter("");
                  }}
                >
                  <X size={14} strokeWidth={2} />
                </button>
              )}
            </label>
          </div>
          <div ref={cardsRef} className="kde-cards">
            {offered.length === 0 ? (
              <p className="kde-none">{text ? "Nothing matches that filter." : "No widgets in this category."}</p>
            ) : (
              offered.map((w) => (
                <div key={w.type} className="kde-card" {...dragProps({ kind: "new", type: w.type }, w.title)}>
                  <Widget widget={{ id: `side-${w.type}`, type: w.type, text: "" }} period={period} data={data} extra={extra} size="s" preview />
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
