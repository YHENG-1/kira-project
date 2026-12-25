import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowUpRight, ChevronRight, Clock, GitBranch01, Pencil01, Plus, RefreshCcw01, SearchSm, XClose } from "@untitled-ui/icons-react";
import { Change, monthName, TrendChart, useTrend, type TrendWho } from "../components/TrendChart";
import { HomeButton, pairClass } from "../components/HomeButton";
import { KiraCheckbox } from "../components/KiraUI";
import { KiraMark } from "../components/KiraMark";
import { SkeletonListRows } from "../components/Skeleton";
import { fmtCurrency } from "../api";
import {
  SvgBarChartSlash01,
  SvgDataflow04,
  SvgFile02,
  SvgFilterFunnel02,
  SvgFilterFunnel02Solid,
  SvgMarkerPin02,
  type KiraSvg,
} from "../components/CategoryIcons";
import { ConfirmDialog, GREY, Picker, TypeIcon, useDialogEscape, useOutside, type PickOption } from "./CategoriesView";
import "../categories.css";
import "./dimensions.css";
import { createDimension, listDimensions, updateDimension } from "../graphql/books";

export type DimensionKind = "department" | "location";

export interface Dimension {
  id: number;
  kind: DimensionKind;
  name: string;
  parent_id: number | null;
  line_count: number;
  /** Kira' Deactivate: false when it was deactivated itself. */
  active?: boolean;
  /** Whether new transactions can be booked to it (it and everything above it are active). */
  available?: boolean;
  /** Kira' Description (Optional). */
  description?: string;
}

/** Kira' Departments and Locations (recorded 2026-11-26 on the sandbox client): the colour and icon of each kind. */
const KINDS: Record<
  DimensionKind,
  { one: string; many: string; color: string; Icon: KiraSvg; example: string; add: string }
> = {
  department: { one: "Department", many: "Departments", color: "#2C9D80", Icon: SvgDataflow04, example: "ex. Sales", add: "Add Department" },
  location: { one: "Location", many: "Locations", color: "#33BDD0", Icon: SvgMarkerPin02, example: "ex. San Francisco", add: "New Location" },
};

function useDimensionsState(kind: DimensionKind, version: unknown = 0) {
  const [rows, setRows] = useState<Dimension[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    listDimensions(kind)
      .then((r) => live && setRows(r))
      .catch(() => undefined)
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [kind, version]);
  return { rows, loading };
}

/** Departments or locations, loaded once and kept fresh when `version` changes. */
export function useDimensions(kind: DimensionKind, version: unknown = 0) {
  return useDimensionsState(kind, version).rows;
}

/** Picker options laid out as a tree, with a "None" choice first. For tagging (`bookable`), deactivated ones are
 * left out, except the one a line already carries (`keep`), as Kira keeps existing tags. */
export function dimensionOptions(rows: Dimension[], kind: DimensionKind, exclude?: number, bookable?: { keep?: number | string | null }): PickOption[] {
  const kids = new Map<number | null, Dimension[]>();
  rows.forEach((d) => kids.set(d.parent_id, [...(kids.get(d.parent_id) || []), d]));
  const out: PickOption[] = [{ value: "", label: `No ${KINDS[kind].one}` }];
  const Icon = KINDS[kind].Icon;
  const walk = (parent: number | null, depth: number) => {
    for (const d of (kids.get(parent) || []).sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.id === exclude) continue;
      if (bookable && d.available === false && String(d.id) !== String(bookable.keep ?? "")) {
        walk(d.id, depth + 1);
        continue;
      }
      out.push({ value: String(d.id), label: d.name, icon: <Icon width={18} height={18} className="cm-pick-glyph" />, depth });
      walk(d.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// ---------------------------------------------------------------- the manager
type Status = "active" | "inactive";

/** One row of the list: the kind's automatic top ("root"), a department / location, or the one being created. */
interface Row {
  key: string;
  d?: Dimension;
  depth: number;
  placeholder?: string;
}

interface Props {
  kind: DimensionKind;
  /** What's open on the right: "" (the top), "new", "<id>", "root" or "<id>/edit". */
  sub: string;
  search: string;
  onRoute: (sub: string, search: string, replace?: boolean) => void;
  onBack: () => void;
  backLabel?: string;
  onHome?: () => void;
  onChanged: (message?: string) => Promise<void> | void;
  onError: (message: string) => void;
  /** View Details: the department's / location's own page ("root" for the top). */
  onOpenPage: (id: string) => void;
  overlayOpen?: boolean;
  onCloseOverlay?: () => void;
}

/** Accounting → Departments / Locations: Kira' manager (/dimension/Department|Location), laid out like the
 * category manager — the list with the kind's automatic top first, and a panel on the right with the open one's card and
 * chart, or the New / Edit form. */
export function DimensionsView({
  kind,
  sub,
  search,
  onRoute,
  onBack,
  backLabel = "Back to Dashboard",
  onHome,
  onChanged,
  onError,
  onOpenPage,
  overlayOpen,
  onCloseOverlay,
}: Props) {
  const K = KINDS[kind];
  const [version, setVersion] = useState(0);
  const { rows, loading } = useDimensionsState(kind, version);
  const byId = useMemo(() => new Map(rows.map((d) => [d.id, d])), [rows]);
  const kids = useMemo(() => {
    const m = new Map<number | null, Dimension[]>();
    rows.forEach((d) => {
      const parent = d.parent_id !== null && byId.has(d.parent_id) ? d.parent_id : null;
      m.set(parent, [...(m.get(parent) || []), d]);
    });
    m.forEach((list) => list.sort((a, b) => a.name.localeCompare(b.name)));
    return m;
  }, [rows, byId]);

  // ---------------------------------------------------------------- the address: ?status=ACTIVE|INACTIVE|ALL&q=
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const statusParam = params.get("status");
  const statuses = useMemo(() => {
    if (statusParam === "ALL") return new Set<Status>(["active", "inactive"]);
    if (statusParam === "INACTIVE") return new Set<Status>(["inactive"]);
    if (statusParam === "NONE") return new Set<Status>();
    return new Set<Status>(["active"]);
  }, [statusParam]);
  const q = params.get("q") || "";
  const [query, setQuery] = useState(q);
  useEffect(() => setQuery(q), [q]);

  const editMatch = /^(\d+|root)\/edit$/.exec(sub);
  const mode: "view" | "edit" | "new" = sub === "new" ? "new" : editMatch ? "edit" : "view";
  const selectedKey = editMatch ? editMatch[1] : mode === "view" ? sub || "root" : null;
  const selected = selectedKey && selectedKey !== "root" ? byId.get(Number(selectedKey)) : undefined;

  // A link to one that no longer exists, or editing the automatic top, falls back to the list.
  useEffect(() => {
    if (loading) return;
    if (selectedKey && selectedKey !== "root" && !selected) onRoute("", search, true);
    else if (mode === "edit" && selectedKey === "root") onRoute("", search, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, selectedKey, selected, mode]);

  function setParams(change: (p: URLSearchParams) => void, nextSub = sub) {
    const p = new URLSearchParams(search);
    change(p);
    onRoute(nextSub, p.toString(), true);
  }
  const putStatuses = (next: Set<Status>) =>
    setParams((p) => {
      if (next.size === 2) p.set("status", "ALL");
      else if (next.has("inactive")) p.set("status", "INACTIVE");
      else if (next.size === 0) p.set("status", "NONE");
      else p.delete("status");
    });
  const toggleStatus = (s: Status) => {
    const next = new Set(statuses);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    putStatuses(next);
  };
  // As on Kira, the lookup filters as it's typed and is kept in the address (?q=).
  const typeQuery = (v: string) => {
    setQuery(v);
    setParams((p) => (v ? p.set("q", v) : p.delete("q")));
  };
  const clearAll = () => {
    setQuery("");
    setParams((p) => {
      p.delete("q");
      p.set("status", "NONE");
    });
  };
  const resetFilters = () => {
    setQuery("");
    setParams((p) => {
      p.delete("q");
      p.delete("status");
    });
  };

  // ---------------------------------------------------------------- the list
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<{ name: string; parent: string }>({ name: "", parent: "root" });
  useEffect(() => {
    if (mode === "new") {
      const p = params.get("parentId");
      setDraft({ name: "", parent: p && byId.has(Number(p)) ? p : "root" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, params.get("parentId"), rows.length]);

  const isOff = (d: Dimension) => d.active === false;
  const statusOk = (d: Dimension) => statuses.size === 0 || statuses.has(isOff(d) ? "inactive" : "active");
  const lookup = query.trim().toLowerCase();
  const matches = (d: Dimension) => statusOk(d) && (!lookup || [d.name, d.description || ""].some((t) => t.toLowerCase().includes(lookup)));

  const visible = useMemo(() => {
    const out = new Map<number, boolean>();
    const walk = (d: Dimension): boolean => {
      const childShown = (kids.get(d.id) || []).map(walk).some(Boolean);
      const v = matches(d) || childShown;
      out.set(d.id, v);
      return v;
    };
    (kids.get(null) || []).forEach(walk);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kids, statuses, lookup]);

  const list: Row[] = [];
  if (lookup) {
    // A lookup lists the matches flat, as Kira does, without the top.
    const walkAll = (d: Dimension) => {
      if (matches(d)) list.push({ key: String(d.id), d, depth: 0 });
      (kids.get(d.id) || []).forEach(walkAll);
    };
    (kids.get(null) || []).forEach(walkAll);
  } else {
    list.push({ key: "root", depth: 0 });
    const walk = (parent: number | null, depth: number) => {
      const parentKey = parent === null ? "root" : String(parent);
      if (collapsed.has(parentKey)) return;
      // The one being created shows first under its parent, with the typed name.
      if (mode === "new" && draft.parent === parentKey) list.push({ key: "new", depth, placeholder: draft.name.trim() || `New ${K.one}` });
      for (const d of kids.get(parent) || []) {
        if (!visible.get(d.id)) continue;
        list.push({ key: String(d.id), d, depth });
        walk(d.id, depth + 1);
      }
    };
    walk(null, 1);
  }
  const hasKids = (key: string) =>
    key === "root" ? (kids.get(null) || []).some((d) => visible.get(d.id)) : (kids.get(Number(key)) || []).some((d) => visible.get(d.id));
  const toggle = (key: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ---------------------------------------------------------------- navigation inside the page
  const keep = () => {
    const p = new URLSearchParams(search);
    p.delete("parentId");
    return p.toString();
  };
  const openNode = (key: string) => onRoute(key, keep());
  const openEdit = (key: string) => onRoute(`${key}/edit`, keep());
  const openNew = (parentKey?: string) => {
    const p = new URLSearchParams(keep());
    if (parentKey && parentKey !== "root") p.set("parentId", parentKey);
    onRoute("new", p.toString());
  };

  // As on Kira, Escape leaves the page for the dashboard; Kira's assistant and the page's dialogs close first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (overlayOpen) {
        onCloseOverlay?.();
        return;
      }
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  useOutside(filtersOpen, [filterRef], () => setFiltersOpen(false));
  const anyFilter = statuses.size > 0 || Boolean(lookup);

  const chips = [
    ...(statuses.has("active") ? [{ key: "active", label: "Active", dot: "active", remove: () => toggleStatus("active") }] : []),
    ...(statuses.has("inactive") ? [{ key: "inactive", label: "Inactive", dot: "deactivated", remove: () => toggleStatus("inactive") }] : []),
  ];

  const nameOf = (key: string) => (key === "root" ? K.many : byId.get(Number(key))?.name || "");
  const whoOf = (key: string): TrendWho =>
    key === "root" ? { dimension: kind } : kind === "department" ? { department_id: Number(key) } : { location_id: Number(key) };

  return (
    <div className="cm-page dm-page" style={{ ["--cm-accent" as string]: K.color }}>
      <header className="cm-topbar">
        <div className="cm-topbar-inner">
          <div className={pairClass(backLabel, onHome)}>
            <button type="button" className="cm-back" onClick={onBack}>
              <ArrowLeft width={20} height={20} /> {backLabel}
            </button>
            <HomeButton backLabel={backLabel} onHome={onHome} />
          </div>
          <div className="cm-top-actions">
            <button type="button" className="cm-split-main dm-new" onClick={() => openNew()}>
              <Plus width={20} height={20} /> New {K.one}
            </button>
          </div>
        </div>
      </header>

      <div className="cm-grid">
        <section className="cm-list" aria-label={K.many}>
          <div className="cm-list-head">
            <K.Icon width={24} height={24} />
            <h1>{K.many}</h1>
          </div>

          <div className="cm-filterbar">
            <div className="cm-filter-wrap" ref={filterRef}>
              <button
                type="button"
                className="cm-funnel"
                data-solid={anyFilter || undefined}
                aria-label="Filters"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                {anyFilter ? <SvgFilterFunnel02Solid width={20} height={20} /> : <SvgFilterFunnel02 width={20} height={20} />}
              </button>
              {filtersOpen && (
                <div className="cm-filters dm-filters" role="dialog" aria-label="Filters">
                  <div className="cm-filters-head">
                    <b>Filters</b>
                    <button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)}>
                      <XClose width={20} height={20} />
                    </button>
                  </div>
                  <div className="cm-filters-body">
                    <div className="cm-filter-section">
                      <div className="cm-filter-title dm-filter-title">
                        <Clock width={20} height={20} />
                        <span>Status</span>
                      </div>
                      <div className="cm-filter-options">
                        {(
                          [
                            { key: "active", label: "Active", dot: "active" },
                            { key: "inactive", label: "Deactivated", dot: "deactivated" },
                          ] as const
                        ).map((o) => (
                          <label key={o.key} className="cm-check">
                            <span className={`cm-dot ${o.dot}`} />
                            <span className="cm-check-label">{o.label}</span>
                            <KiraCheckbox checked={statuses.has(o.key)} aria-label={o.label} onChange={() => toggleStatus(o.key)} />
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="cm-search">
              <div className="cm-chips">
                <SearchSm width={16} height={16} className="cm-search-icon dm-search-icon" />
                {chips.map((c) => (
                  <span key={c.key} className="cm-chip">
                    <span className={`cm-dot ${c.dot}`} />
                    <span>{c.label}</span>
                    <button type="button" aria-label={`Remove ${c.label}`} onClick={c.remove}>
                      <XClose width={16} height={16} />
                    </button>
                  </span>
                ))}
                <input
                  value={query}
                  onChange={(e) => typeQuery(e.target.value)}
                  placeholder={`Lookup ${K.one.toLowerCase()}…`}
                  aria-label={`Lookup ${K.one.toLowerCase()}`}
                />
              </div>
              {/* Kira shows Clear once something is typed. */}
              {query && (
                <button type="button" className="cm-clear" onClick={clearAll}>
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="cm-scroll">
            <div className="cm-colhead">
              <span className="cm-colhead-cat">{K.one}</span>
              <div className="cm-row-main">
                <span />
                <span className="cm-colhead-conn">Source</span>
              </div>
              <span />
            </div>
            {loading && rows.length === 0 ? (
              <div className="p-4" aria-busy="true">
                <SkeletonListRows rows={4} withAvatar={false} />
              </div>
            ) : list.length === 0 ? (
              <div className="cm-empty">
                <p>No {K.many.toLowerCase()} found</p>
                <button type="button" onClick={resetFilters}>
                  <RefreshCcw01 width={18} height={18} /> Reset Filters
                </button>
              </div>
            ) : (
              list.map((r) => {
                if (r.placeholder !== undefined) {
                  return (
                    <div key="new" className="cm-row dm-placeholder" data-highlighted style={{ paddingLeft: 16 + r.depth * 42 }}>
                      <div className="cm-row-icon">
                        <TypeIcon color={GREY} Icon={K.Icon} />
                      </div>
                      <div className="cm-row-main">
                        <div className="cm-row-text">
                          <div className="cm-row-title">
                            <span className="cm-name">{r.placeholder}</span>
                          </div>
                        </div>
                        <div className="cm-row-conn" />
                      </div>
                      <div className="cm-row-actions" />
                    </div>
                  );
                }
                const d = r.d;
                const off = d ? isOff(d) : false;
                const name = d ? d.name : K.many;
                const open = !collapsed.has(r.key);
                const toggles = !lookup && hasKids(r.key);
                // The top is shown on the right when nothing is open, but only highlighted once it's picked.
                const highlighted = (sub || "") !== "" && selectedKey === r.key;
                return (
                  <div
                    key={r.key}
                    className={`cm-row ${off ? "off" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-current={highlighted || undefined}
                    data-highlighted={highlighted || undefined}
                    style={{ paddingLeft: 16 + r.depth * 42 }}
                    onClick={() => openNode(r.key)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openNode(r.key);
                      } else if (e.key === "ArrowRight" && toggles && !open) toggle(r.key);
                      else if (e.key === "ArrowLeft" && toggles && open) toggle(r.key);
                    }}
                  >
                    <div className="cm-row-icon">
                      <span className={toggles ? "cm-has-toggle" : ""}>
                        <TypeIcon color={off ? GREY : K.color} Icon={K.Icon} />
                      </span>
                      {toggles && (
                        <button
                          type="button"
                          className="cm-toggle"
                          aria-label={open ? `Collapse ${name}` : `Expand ${name}`}
                          aria-expanded={open}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(r.key);
                          }}
                        >
                          <ChevronRight width={20} height={20} className={open ? "open" : ""} />
                        </button>
                      )}
                    </div>
                    <div className="cm-row-main">
                      <div className="cm-row-text">
                        <div className="cm-row-title">
                          <span className="cm-name">{name}</span>
                          {off && (
                            <span className="dm-tag">
                              <SvgBarChartSlash01 width={14} height={14} />
                              <span>Deactivated</span>
                            </span>
                          )}
                        </div>
                        {d?.description && <span className="cm-desc">{d.description}</span>}
                      </div>
                      <div className="cm-row-conn">
                        <span className="cm-conn-mark" aria-label="Source: Kira">
                          <KiraMark size={14} />
                        </span>
                      </div>
                    </div>
                    <div className="cm-row-actions">
                      {!off && (
                        <button
                          type="button"
                          data-tip="Add child"
                          aria-label={`Add a ${K.one.toLowerCase()} under ${name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openNew(r.key);
                          }}
                        >
                          <GitBranch01 width={20} height={20} />
                        </button>
                      )}
                      {r.key !== "root" && (
                        <button
                          type="button"
                          data-tip={`Edit ${K.one}`}
                          aria-label={`Edit ${name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(r.key);
                          }}
                        >
                          <Pencil01 width={20} height={20} />
                        </button>
                      )}
                      <button
                        type="button"
                        data-tip={highlighted ? "View Details" : `View ${K.one}`}
                        aria-label={highlighted ? `View ${name} details` : `View ${name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (highlighted) onOpenPage(r.key);
                          else openNode(r.key);
                        }}
                      >
                        {highlighted ? <ArrowUpRight width={20} height={20} /> : <ChevronRight width={20} height={20} />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <aside className="cm-side" aria-label={mode === "view" ? `${K.one} details` : mode === "new" ? `New ${K.one}` : `Edit ${K.one}`}>
          {mode === "view" && selectedKey && (selectedKey === "root" || selected) && (
            <>
              <div className="cm-side-head center">
                <span className="cm-head-pill" aria-label="Details">
                  <SvgFile02 width={20} height={20} />
                </span>
              </div>
              <div className="cm-side-body">
                <div className="cm-card cm-detail dm-detail">
                  <TypeIcon color={selected && isOff(selected) ? GREY : K.color} Icon={K.Icon} />
                  <div className="cm-detail-main">
                    <div className="cm-detail-title">
                      <b>{nameOf(selectedKey)}</b>
                    </div>
                    {selected?.description && <p>{selected.description}</p>}
                  </div>
                  <div className="cm-detail-tools">
                    {!(selected && isOff(selected)) && (
                      <button type="button" data-tip="Add child" aria-label={`Add a ${K.one.toLowerCase()} under this one`} onClick={() => openNew(selectedKey)}>
                        <GitBranch01 width={16} height={16} />
                      </button>
                    )}
                    {selectedKey !== "root" && (
                      <button type="button" data-tip={`Edit ${K.one}`} aria-label={`Edit ${K.one.toLowerCase()}`} onClick={() => openEdit(selectedKey)}>
                        <Pencil01 width={16} height={16} />
                      </button>
                    )}
                  </div>
                </div>
                <DimensionTrend key={`${kind}:${selectedKey}`} who={whoOf(selectedKey)} name={nameOf(selectedKey)} Glyph={K.Icon} goodWhenUp={kind === "location"} />
              </div>
            </>
          )}

          {mode === "new" && (
            <DimensionForm
              kind={kind}
              rows={rows}
              value={{ ...draft, description: "" }}
              onDraft={(v) => setDraft({ name: v.name, parent: v.parent })}
              onCancel={() => onRoute("", keep())}
              onSaved={async (made, message) => {
                setVersion((v) => v + 1);
                await onChanged(message);
                onRoute(String(made.id), keep());
              }}
              onError={onError}
            />
          )}

          {mode === "edit" && selected && (
            <DimensionForm
              key={selected.id}
              kind={kind}
              rows={rows}
              editing={selected}
              value={{ name: selected.name, parent: selected.parent_id && byId.has(selected.parent_id) ? String(selected.parent_id) : "root", description: selected.description || "" }}
              onCancel={() => onRoute(String(selected.id), keep())}
              onSaved={async (made, message) => {
                setVersion((v) => v + 1);
                await onChanged(message);
                onRoute(String(made.id), keep());
              }}
              onStatus={async (message) => {
                setVersion((v) => v + 1);
                await onChanged(message);
              }}
              onError={onError}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

/** The side panel's chart card: twelve months of what's tagged with it and everything under it — a department's
 * spending, a location's profit (Kira' department / location summaries). */
function DimensionTrend({ who, name, Glyph, goodWhenUp }: { who: TrendWho; name: string; Glyph: KiraSvg; goodWhenUp: boolean }) {
  const trend = useTrend(who);
  const pts = trend?.points || [];
  const i = pts.length - 1;
  const p = pts[i];
  const offset = (trend?.all.length || 0) - pts.length;
  return (
    <div className="cm-card cm-chart-card tc-card side">
      <div className="tc-head">
        <span className="tc-title">
          <Glyph width={24} height={24} />
          <b>{name}</b>
        </span>
        <b className="tc-value">{p ? fmtCurrency(p.value) : ""}</b>
      </div>
      <div className="tc-sub">
        <span>{p ? monthName(p.month) : ""}</span>
        {p && trend && <Change all={trend.all} i={i + offset} goodWhenUp={goodWhenUp} />}
      </div>
      {trend === null ? (
        <div className="cm-bars loading" aria-hidden="true" />
      ) : pts.length ? (
        <TrendChart trend={trend} variant="side" goodWhenUp={goodWhenUp} label={`${name}, last 12 months`} />
      ) : null}
    </div>
  );
}

/** The New / Edit form on the right (Kira: Parent, Name, Description (Optional); Edit adds Deactivate / Reactivate). */
function DimensionForm({
  kind,
  rows,
  editing,
  value,
  onDraft,
  onCancel,
  onSaved,
  onStatus,
  onError,
}: {
  kind: DimensionKind;
  rows: Dimension[];
  editing?: Dimension;
  value: { name: string; parent: string; description: string };
  /** New: the typed name and parent, for the placeholder row in the list. */
  onDraft?: (v: { name: string; parent: string }) => void;
  onCancel: () => void;
  onSaved: (made: Dimension, message: string) => Promise<void>;
  onStatus?: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const K = KINDS[kind];
  const [name, setName] = useState(value.name);
  const [parent, setParent] = useState(value.parent);
  const [description, setDescription] = useState(value.description);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // New: the parent follows Add child (?parentId=) until it's changed here.
  useEffect(() => {
    if (!editing) setParent(value.parent);
  }, [editing, value.parent]);
  useEffect(() => {
    onDraft?.({ name, parent });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, parent]);

  // Parent choices: the kind's top, then the tree; never itself or anything under it, nor a deactivated one.
  const options = useMemo(() => {
    const below = new Set<number>();
    if (editing) {
      const walk = (id: number) => {
        below.add(id);
        rows.filter((d) => d.parent_id === id).forEach((d) => walk(d.id));
      };
      walk(editing.id);
    }
    const chosen = <TypeIcon color={K.color} Icon={K.Icon} />;
    const out: PickOption[] = [{ value: "root", label: K.many, icon: <K.Icon width={20} height={20} className="cm-pick-glyph" />, valueIcon: chosen, depth: 0 }];
    for (const o of dimensionOptions(rows, kind)) {
      if (!o.value) continue;
      const d = rows.find((r) => String(r.id) === o.value);
      if (!d || below.has(d.id) || d.active === false) continue;
      out.push({ ...o, icon: <K.Icon width={20} height={20} className="cm-pick-glyph" />, valueIcon: chosen, depth: (o.depth || 0) + 1 });
    }
    return out;
  }, [rows, editing, kind, K]);
  const parentId = parent === "root" ? null : Number(parent);
  const changed = !editing || name.trim() !== editing.name || description.trim() !== (editing.description || "") || parentId !== (editing.parent_id ?? null);
  const off = editing?.active === false;

  async function save() {
    setBusy(true);
    try {
      const body = { name: name.trim(), parent_id: parentId, description: description.trim() };
      if (editing) {
        const made: Dimension = await updateDimension(editing.id, body);
        await onSaved(made, `${K.one} ${made.name} saved`);
      } else {
        const made: Dimension = await createDimension({ ...body, kind });
        await onSaved(made, `${K.one} ${made.name} created`);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : `Couldn't save the ${K.one.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  }

  async function setActive(active: boolean) {
    if (!editing) return;
    setBusy(true);
    try {
      await updateDimension(editing.id, { active });
      setConfirming(false);
      await onStatus?.(`${K.one} ${editing.name} ${active ? "reactivated" : "deactivated"}`);
    } catch (e) {
      setConfirming(false);
      onError(e instanceof Error ? e.message : `Couldn't update the ${K.one.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  }

  const formId = editing ? "dm-edit-form" : "dm-new-form";
  return (
    <>
      <div className="cm-side-head">
        {editing ? <Pencil01 width={24} height={24} /> : <Plus width={24} height={24} />}
        <h2>{editing ? `Edit ${K.one}` : `New ${K.one}`}</h2>
      </div>
      <div className="cm-side-body">
        <form
          className="cm-card cm-form"
          id={formId}
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && name.trim() && !busy) void save();
          }}
        >
          <div className="cm-field">
            <span className="cm-label">Parent {K.one}</span>
            <Picker
              label={`Parent ${K.one}`}
              value={parent}
              options={options}
              placeholder={`Select parent…`}
              searchable
              searchPlaceholder={`Find ${K.one.toLowerCase()}…`}
              onChange={setParent}
            />
          </div>
          <label className="cm-field">
            <span className="cm-label">{K.one} Name</span>
            <input className="cm-input" value={name} maxLength={120} placeholder={K.example} autoFocus={!editing} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="cm-field">
            <span className="cm-label">Description (Optional)</span>
            <textarea
              className="cm-input"
              rows={3}
              maxLength={2000}
              value={description}
              placeholder="Enter a description…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </form>
        {editing && (
          <div className="cm-card cm-danger-card">
            {off ? (
              <button type="button" className="cm-activate" disabled={busy} onClick={() => void setActive(true)}>
                Reactivate {K.one}
              </button>
            ) : (
              <button type="button" className="cm-deactivate" disabled={busy} onClick={() => setConfirming(true)}>
                Deactivate {K.one}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="cm-side-foot">
        <button type="button" className="cm-btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" form={formId} className="cm-btn-primary" disabled={!changed || busy || !name.trim()}>
          {editing ? "Save" : "Create"}
        </button>
      </div>
      {confirming && editing && (
        <ConfirmDialog
          title={`Are you sure you want to deactivate ${editing.name}?`}
          body={`Transactions will no longer be automatically or manually booked to this ${K.one} and any of the children, unless activated again.`}
          confirmLabel="Deactivate"
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void setActive(false)}
        />
      )}
    </>
  );
}

/** The Add form, opened from a Department or Location list (Ledger) with the typed name filled in. */
export function NewDimensionDialog({
  kind,
  name,
  onCancel,
  onCreated,
  onError,
}: {
  kind: DimensionKind;
  name: string;
  onCancel: () => void;
  onCreated: (d: Dimension) => void;
  onError: (message: string) => void;
}) {
  const rows = useDimensions(kind);
  const [editing, setEditing] = useState<{ name: string; parent: string }>({ name, parent: "" });
  async function save() {
    try {
      const created: Dimension = await createDimension({ kind, name: editing.name, parent_id: editing.parent ? Number(editing.parent) : null });
      onCreated(created);
    } catch (e) {
      onError(e instanceof Error ? e.message : `Couldn't add the ${KINDS[kind].one.toLowerCase()}.`);
    }
  }
  return createPortal(
    <div className="ld-bulk-host ld-dialogs">
      <DimensionDialog kind={kind} editing={editing} parentOptions={dimensionOptions(rows, kind)} onChange={setEditing} onCancel={onCancel} onSave={save} />
    </div>,
    document.body
  );
}

function DimensionDialog({
  kind,
  editing,
  parentOptions,
  onChange,
  onCancel,
  onSave,
}: {
  kind: DimensionKind;
  editing: { name: string; parent: string };
  parentOptions: PickOption[];
  onChange: (e: { name: string; parent: string }) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  useDialogEscape(onCancel);
  const K = KINDS[kind];
  return (
    <div className="dv-dialog-host">
      <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
        <form
          className="cm-modal dv-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={`New ${K.one}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (editing.name.trim()) onSave();
          }}
        >
          <div className="cm-modal-head">
            <K.Icon width={22} height={22} />
            <h2>New {K.one}</h2>
          </div>
          <div className="dv-dialog-body">
            <label className="cm-field">
              <span className="cm-label">{K.one} Name</span>
              <input className="cm-input" autoFocus maxLength={120} value={editing.name} onChange={(e) => onChange({ ...editing, name: e.target.value })} />
            </label>
            <div className="cm-field">
              <span className="cm-label">Parent {K.one} (Optional)</span>
              <Picker label={`Parent ${K.one}`} value={editing.parent} options={parentOptions} placeholder={`No ${K.one}`} onChange={(v) => onChange({ ...editing, parent: v })} />
            </div>
          </div>
          <div className="cm-modal-foot">
            <span className="cm-spacer" />
            <button type="button" className="cm-btn-ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="cm-btn-primary" disabled={!editing.name.trim()}>
              Add
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
