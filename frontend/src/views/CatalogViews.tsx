import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DSvgArrowUp,
  DSvgChevronDown,
  DSvgChevronRight,
  DSvgChevronRightSolid,
  DSvgFilterFunnel02,
  DSvgFilterFunnel02Solid,
  DSvgLayersThree01,
  DSvgLayoutLeft,
  DSvgPackage,
  DSvgParagraphSpacing,
  DSvgParagraphSpacing02,
  DSvgPlus,
  DSvgSearchSm,
  DSvgTagDollar,
  DSvgUploadCloud01,
  DSvgXClose,
  DSvgZapFast,
  GROUP_ICONS,
  groupIcon,
} from "../components/KiraPageIcons";
import { KiraCheckbox } from "../components/KiraUI";
import {
  createCatalogGroup,
  listCatalog,
  listDiscounts,
  saveCatalogItem,
  saveDiscount,
  type CatalogDiscount,
  type CatalogGroup,
  type CatalogItem,
  type CatalogSummary,
  type DiscountSummary,
} from "../graphql/catalog";
import "../catalog.css";

const money = (n: number) =>
  `${n < 0 ? "-" : ""}RM ${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const wholeMoney = (n: number) => `RM ${Math.round(n).toLocaleString("en-US")}`;
const initial = (name: string) => (name || "?").trim().charAt(0).toUpperCase();
const AVATARS = ["#c2410c", "#6685dc", "#00a69c", "#96895a", "#5e5be9", "#dc812d"];
export const avatarColor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATARS[h % AVATARS.length];
};

type StatusFilter = "all" | "active" | "inactive";

/** Kira' line under Top Sellers: "This 1 item drives 100% of product revenue" (plural wording inferred). */
const topShare = (tops: { amount: number }[], items: CatalogItem[]) => {
  const all = items.reduce((sum, i) => sum + (i.revenue > 0 ? i.revenue : 0), 0);
  const share = all > 0 ? Math.round((tops.reduce((sum, t) => sum + t.amount, 0) / all) * 100) : 0;
  return tops.length === 1
    ? `This 1 item drives ${share}% of product revenue`
    : `These ${tops.length} items drive ${share}% of product revenue`;
};

/** The band's portal target and the page-header toggle live in App; these hook into them. */
function usePortal(id: string) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setEl(document.getElementById(id)), [id]);
  return el;
}

function StatusTabs({
  value,
  onChange,
  counts,
}: {
  value: StatusFilter;
  onChange: (v: StatusFilter) => void;
  counts: Record<StatusFilter, number>;
}) {
  return (
    <div className="kcat-seg" role="radiogroup" aria-label="Status">
      {(["all", "active", "inactive"] as const).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          className={value === k ? "on" : ""}
          onClick={() => onChange(k)}
        >
          {k === "all" ? "All" : k === "active" ? "Active" : "Inactive"}
          <span>{counts[k]}</span>
        </button>
      ))}
    </div>
  );
}

/** Kira' catalog filters (Products & Services and Discounts): a "Filters" card with one Source section. Its upload
 * icon turns into a round chevron on hover / when open; open, it shows a Lookup box over the Sources ticks. */
function SourceFilter({
  sources,
  chosen,
  onChange,
}: {
  sources: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState(false);
  const [lookup, setLookup] = useState("");
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);
  const q = lookup.trim().toLowerCase();
  const shown = sources.filter((s) => !q || s.toLowerCase().includes(q));
  return (
    <div className="kcat-filter-wrap" ref={ref}>
      <button
        type="button"
        aria-label="Open catalog filters"
        className={`kcat-icon-btn kcat-funnel ${open ? "on" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        {chosen.length > 0 ? <DSvgFilterFunnel02Solid size={20} /> : <DSvgFilterFunnel02 size={20} />}
      </button>
      {open && (
        <div role="dialog" aria-label="Filters" className="kcat-filter-pop">
          <div className="kcat-filter-head">Filters</div>
          <button type="button" aria-label="Close filters" className="kcat-filter-x" onClick={() => setOpen(false)}>
            <DSvgXClose size={20} />
          </button>
          <button type="button" aria-expanded={section} className={`kcat-filter-sec ${section ? "open" : ""}`} onClick={() => setSection((s) => !s)}>
            <span className="kcat-filter-ic">
              <span className="kcat-filter-icon">
                <DSvgUploadCloud01 size={24} />
              </span>
              <span className="kcat-filter-chev">
                <DSvgChevronRightSolid size={16} />
              </span>
            </span>
            <span className="kcat-filter-label">Source</span>
            {chosen.length > 0 && <span className="kcat-count">{chosen.length}</span>}
          </button>
          {section && (
            <div role="region" aria-label="Source" className="kcat-filter-region">
              <div className="kcat-lookup-wrap">
                <label className="kcat-lookup">
                  <DSvgSearchSm size={16} />
                  <input type="text" aria-label="Lookup sources" placeholder="Lookup…" value={lookup} onChange={(e) => setLookup(e.target.value)} />
                  <span role="button" aria-label="Clear" className={`kcat-lookup-clear ${lookup ? "on" : ""}`} onClick={() => setLookup("")} />
                </label>
              </div>
              <div className="kcat-filter-list">
                {shown.length ? (
                  <>
                    <span className="kcat-filter-sub">Sources</span>
                    {shown.map((s) => (
                      <div key={s} className="kcat-check-row">
                        <span className="kcat-avatar dark" style={{ background: "#5b6070" }}>
                          {initial(s)}
                        </span>
                        <span className="kcat-check-name">{s}</span>
                        <KiraCheckbox
                          aria-label={`Filter by ${s}`}
                          checked={chosen.includes(s)}
                          onChange={(on) => onChange(on ? [...chosen, s] : chosen.filter((x) => x !== s))}
                        />
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="kcat-filter-none">No sources found</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Kira puts the chosen sources in the search box as chips: avatar, name, ✕. */
function SourceChips({ chosen, onChange }: { chosen: string[]; onChange: (next: string[]) => void }) {
  return (
    <>
      {chosen.map((s) => (
        <span key={s} className="kcat-chip">
          <span className="kcat-avatar dark kcat-chip-av" style={{ background: "#5b6070" }}>
            {initial(s)}
          </span>
          <span>{s}</span>
          <button type="button" aria-label={`Remove ${s} source filter`} onClick={() => onChange(chosen.filter((x) => x !== s))}>
            <DSvgXClose size={16} />
          </button>
        </span>
      ))}
    </>
  );
}

/** Kira' Edit view lays a checkered sheet behind the page (fixed, under everything); it goes once the tick column
 * has closed (0.2s). */
function EditBackdrop({ on }: { on: boolean }) {
  const [shown, setShown] = useState(on);
  useEffect(() => {
    if (on) {
      setShown(true);
      return;
    }
    const t = window.setTimeout(() => setShown(false), 200);
    return () => window.clearTimeout(t);
  }, [on]);
  return shown ? createPortal(<div className="kcat-edit-backdrop" aria-hidden="true" />, document.body) : null;
}

/** The row a person opened stays outlined (Kira' `highlighted`: 2px #00ffbe inside the row) while the page opens,
 * and for 1.35s after they come back to the list. */
const lastOpened: { item: number | null; discount: number | null } = { item: null, discount: null };
const OPEN_DELAY_MS = 300;
const RETURN_HIGHLIGHT_MS = 1350;
function useRowOpen(kind: "item" | "discount", onOpen: (id: number) => void) {
  const [hl, setHl] = useState<number | null>(() => lastOpened[kind]);
  const opening = useRef(false);
  useEffect(() => {
    if (lastOpened[kind] === null) return;
    const t = window.setTimeout(() => {
      setHl(null);
      lastOpened[kind] = null;
    }, RETURN_HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [kind]);
  const open = (id: number) => {
    if (opening.current) return;
    opening.current = true;
    lastOpened[kind] = id;
    setHl(id);
    window.setTimeout(() => onOpen(id), OPEN_DELAY_MS);
  };
  return { hl, open };
}

/** Kira' bulk bar in Edit mode: Status, ✕, "Apply to N" (enabled once the status differs). */
function BulkBar({
  count,
  current,
  onCancel,
  onApply,
  busy,
}: {
  count: number;
  current: "active" | "inactive" | "mixed";
  onCancel: () => void;
  onApply: (status: "active" | "inactive") => void;
  busy: boolean;
}) {
  const [status, setStatus] = useState<"" | "active" | "inactive">(current === "mixed" ? "" : current);
  useEffect(() => setStatus(current === "mixed" ? "" : current), [current]);
  const changed = status !== "" && status !== current;
  return createPortal(
    <div className="kcat-bulkbar" role="toolbar" aria-label="Bulk edit">
      <label className="kcat-bulk-field">
        <span>Status</span>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          {current === "mixed" && <option value="">Multiple</option>}
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </label>
      <div className="kcat-bulk-actions">
        <button type="button" aria-label="Cancel" className="kcat-bulk-x" onClick={onCancel}>
          <DSvgXClose size={18} />
        </button>
        <button
          type="button"
          className="kcat-bulk-apply"
          disabled={!changed || busy}
          onClick={() => changed && onApply(status as "active" | "inactive")}
        >
          <DSvgZapFast size={18} />
          Apply to {count}
        </button>
      </div>
    </div>,
    document.body
  );
}

export function NewGroupModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (g: CatalogGroup) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("package");
  const [color, setColor] = useState("#6c7fa6");
  const [picker, setPicker] = useState<"" | "icon" | "color">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setIcon("package");
      setColor("#6c7fa6");
      setError("");
      setPicker("");
    }
  }, [open]);
  if (!open) return null;
  const Icon = groupIcon(icon);
  const COLORS = ["#6c7fa6", "#2490ce", "#00a69c", "#5e5be9", "#c026d3", "#dc812d", "#da576e", "#96895a"];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onCreated(await createCatalogGroup({ name, description, icon, color }));
    } catch (err: any) {
      setError(err?.message || "Could not create the group.");
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <div className="kcat-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form role="dialog" aria-modal="true" aria-label="New Group" className="kcat-dialog" onSubmit={save}>
        <div className="kcat-dialog-head">
          <DSvgLayersThree01 size={22} />
          <span>New Group</span>
        </div>
        <div className="kcat-dialog-card">
          <div className="kcat-group-grid">
            <div className="kcat-mini-field">
              <span>Icon</span>
              <button
                type="button"
                aria-label="Choose icon"
                className="kcat-group-icon"
                style={{ background: color }}
                onClick={() => setPicker((p) => (p === "icon" ? "" : "icon"))}
              >
                <Icon size={22} />
              </button>
              {picker === "icon" && (
                <div className="kcat-picker">
                  {GROUP_ICONS.map(({ key, Icon: I }) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={key}
                      className={key === icon ? "on" : ""}
                      onClick={() => {
                        setIcon(key);
                        setPicker("");
                      }}
                    >
                      <I size={20} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="kcat-mini-field grow">
              <span>Name</span>
              <input autoFocus value={name} placeholder="ex. Software" onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="kcat-mini-field">
              <span>Color</span>
              <button
                type="button"
                aria-label="Choose color"
                className="kcat-group-color"
                style={{ background: color }}
                onClick={() => setPicker((p) => (p === "color" ? "" : "color"))}
              />
              {picker === "color" && (
                <div className="kcat-picker colors">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={c}
                      className={c === color ? "on" : ""}
                      style={{ background: c }}
                      onClick={() => {
                        setColor(c);
                        setPicker("");
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
            <label className="kcat-mini-field grow">
              <span>Description</span>
              <input
                value={description}
                placeholder="ex. Software packages that are available to all customers"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>
          {error && <div className="kcat-error">{error}</div>}
        </div>
        <div className="kcat-dialog-foot">
          <button type="button" className="kcat-text-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="kcat-green-btn" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

// ------------------------------------------------------------------ Products & Services
export function ProductsServicesView({
  editMode,
  onOpenItem,
  onError,
  onChanged,
}: {
  editMode: boolean;
  onOpenItem: (target: "new" | number) => void;
  onError: (m: string) => void;
  onChanged: (m: string) => void;
}) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [summary, setSummary] = useState<CatalogSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusFilter>("active");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState(true);
  const [showItems, setShowItems] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sortDesc, setSortDesc] = useState(false);
  const [sources, setSources] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const band = usePortal("kira-band-portal");
  const menuRef = useRef<HTMLDivElement | null>(null);
  const rowOpen = useRowOpen("item", (id) => onOpenItem(id));

  const load = () =>
    listCatalog()
      .then((d) => {
        setItems(d.items);
        setGroups(d.groups);
        setSummary(d.summary);
      })
      .catch((e) => onError(e?.message || "Could not load the catalog."))
      .finally(() => setLoading(false));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!editMode) setSelected(new Set());
  }, [editMode]);
  useEffect(() => {
    const down = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenuOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);

  const counts = {
    all: items.length,
    active: items.filter((i) => i.active).length,
    inactive: items.filter((i) => !i.active).length,
  };
  const allSources = Array.from(new Set(items.map((i) => i.created_by).filter(Boolean))).sort();
  const shown = items
    .filter((i) => status === "all" || (status === "active" ? i.active : !i.active))
    .filter((i) => !query.trim() || `${i.name} ${i.sku} ${i.description} ${i.group_name}`.toLowerCase().includes(query.trim().toLowerCase()))
    .filter((i) => !sources.length || sources.includes(i.created_by))
    .sort((a, b) => (sortDesc ? -1 : 1) * a.name.localeCompare(b.name));

  const sections = useMemo(() => {
    const out: { key: string; title: string; sub: string; group: CatalogGroup | null; items: CatalogItem[] }[] = [];
    for (const g of groups) {
      const its = shown.filter((i) => i.group_id === g.id);
      if (its.length) out.push({ key: `g${g.id}`, title: g.name, sub: g.description, group: g, items: its });
    }
    const loose = shown.filter((i) => !i.group_id || !groups.some((g) => g.id === i.group_id));
    if (loose.length) out.push({ key: "ungrouped", title: "Ungrouped", sub: "Items without a group", group: null, items: loose });
    return out;
  }, [shown, groups]);

  const selectedItems = items.filter((i) => selected.has(i.id));
  const current: "active" | "inactive" | "mixed" = selectedItems.every((i) => i.active)
    ? "active"
    : selectedItems.every((i) => !i.active)
    ? "inactive"
    : "mixed";

  const applyStatus = async (next: "active" | "inactive") => {
    setBusy(true);
    try {
      for (const it of selectedItems) {
        await saveCatalogItem(
          {
            name: it.name,
            description: it.description,
            group_id: it.group_id,
            image: it.image,
            active: next === "active",
            purchases: it.purchases,
            variants_mode: it.variants_mode,
            variants: it.variants.map(({ id: _id, income_account_name, sell_department_name, sell_location_name, expense_account_name, buy_department_name, buy_location_name, ...v }) => v),
          },
          it.id
        );
      }
      onChanged(`Updated ${selectedItems.length} item${selectedItems.length === 1 ? "" : "s"}`);
      setSelected(new Set());
      await load();
    } catch (e: any) {
      onError(e?.message || "Could not update the items.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (ids: number[], on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });

  return (
    <>
      {band &&
        createPortal(
          <div className="kira-period-band pt-band kcat-band">
            <div />
            <div className="kcat-split" ref={menuRef}>
              <a
                href="#"
                className="kcat-split-main"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenItem("new");
                }}
              >
                <DSvgPlus size={18} />
                New Item
              </a>
              <button type="button" aria-label="New item actions" className="kcat-split-caret" onClick={() => setMenuOpen((o) => !o)}>
                <DSvgChevronDown size={16} />
              </button>
              {menuOpen && (
                <div role="menu" className="kcat-menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setGroupOpen(true);
                    }}
                  >
                    <DSvgLayersThree01 size={18} />
                    New Group…
                  </button>
                </div>
              )}
            </div>
          </div>,
          band
        )}

      {editMode && selected.size > 0 && (
        <BulkBar count={selected.size} current={current} busy={busy} onCancel={() => setSelected(new Set())} onApply={applyStatus} />
      )}
      <EditBackdrop on={editMode} />

      <NewGroupModal
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        onCreated={(g) => {
          setGroupOpen(false);
          onChanged(`Created group ${g.name}`);
          load();
        }}
      />

      {panel && (
        <aside aria-label="Product insights" className="pt-insights kcat-cards">
          <section className="kcat-card">
            <div className="kcat-card-row">
              <h2>Revenue</h2>
              <b>{wholeMoney(summary?.revenue || 0)}</b>
            </div>
            <div className="kcat-card-sub">{summary?.revenue_period || ""}</div>
            {!summary?.revenue && <div className="kcat-noact">No Activity</div>}
          </section>
          <section className="kcat-card">
            <h2>Top Sellers</h2>
            {summary?.top_sellers.length ? (
              <>
                {/* Kira: a numbered list (rank 12px/800 #5b6d99, name, amount), then the top sellers' share. */}
                <ol className="kcat-toplist ranked">
                  {summary.top_sellers.map((t, i) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => onOpenItem(t.id)}>
                        <span className="kcat-rank">{i + 1}</span>
                        <span className="kcat-top-name">{t.name}</span>
                        <b>{wholeMoney(t.amount)}</b>
                      </button>
                    </li>
                  ))}
                </ol>
                <div className="kcat-top-note">{topShare(summary.top_sellers, items)}</div>
              </>
            ) : (
              <div className="kcat-noact tall">No Activity</div>
            )}
          </section>
          <section className="kcat-card">
            <h2>Active Products</h2>
            <div className="kcat-big">
              <DSvgPackage size={20} />
              <span>{summary?.active_count ?? 0}</span>
            </div>
            <div className="kcat-card-lines">
              <div>Across {summary?.group_count ?? 0} Groups</div>
              <div>
                {summary?.total_count ?? 0} Total • {summary?.inactive_count ?? 0} Inactive
              </div>
            </div>
          </section>
        </aside>
      )}

      <section className="pt-main kcat-main">
        <div className="kcat-toolbar">
          <button type="button" aria-label={panel ? "Collapse Panel" : "Expand Panel"} title={panel ? "Collapse Panel" : "Expand Panel"} className="kcat-icon-btn" onClick={() => setPanel((p) => !p)}>
            <DSvgLayoutLeft size={18} />
          </button>
          <label className="kcat-search">
            <DSvgSearchSm size={16} />
            <SourceChips chosen={sources} onChange={setSources} />
            <input
              aria-label="Search items"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filter ${shown.length} item${shown.length === 1 ? "" : "s"}…`}
            />
          </label>
          <StatusTabs value={status} onChange={setStatus} counts={counts} />
          <div className="kcat-seg icons">
            <button type="button" aria-label="Show items" title="Show items" className={showItems ? "on" : ""} onClick={() => { setShowItems(true); setCollapsed(new Set()); }}>
              <DSvgParagraphSpacing size={16} />
            </button>
            <button type="button" aria-label="Collapse groups" title="Collapse groups" className={!showItems ? "on" : ""} onClick={() => { setShowItems(false); setCollapsed(new Set(sections.map((s) => s.key))); }}>
              <DSvgParagraphSpacing02 size={16} />
            </button>
          </div>
          <SourceFilter sources={allSources} chosen={sources} onChange={setSources} />
        </div>

        <div className="kcat-table">
          {loading ? (
            <div className="kcat-empty">Loading…</div>
          ) : sections.length === 0 ? (
            <div className="kcat-empty">
              <b>No items found</b>
              <span>{status === "active" ? "No active items yet." : status === "inactive" ? "No inactive items." : "No items yet."}</span>
            </div>
          ) : (
            sections.map((sec) => {
              const GIcon = sec.group ? groupIcon(sec.group.icon) : DSvgPackage;
              const open = !collapsed.has(sec.key);
              const ids = sec.items.map((i) => i.id);
              const allOn = ids.every((id) => selected.has(id));
              return (
                <div key={sec.key} className="kcat-section">
                  <div className="kcat-group-row">
                    <button
                      type="button"
                      aria-label={`${open ? "Collapse" : "Expand"} ${sec.title}`}
                      className="kcat-group-badge"
                      style={{ background: sec.group?.color || "#6c7fa6" }}
                      onClick={() =>
                        setCollapsed((c) => {
                          const n = new Set(c);
                          n.has(sec.key) ? n.delete(sec.key) : n.add(sec.key);
                          return n;
                        })
                      }
                    >
                      <GIcon size={20} />
                    </button>
                    <div className="kcat-group-text">
                      <b>{sec.title}</b>
                      <span>{sec.sub}</span>
                    </div>
                    <span className="kcat-group-count">
                      {sec.items.length} Item{sec.items.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  {open && (
                    <>
                      <div className={`kcat-head-row ${editMode ? "edit" : ""}`}>
                        <span className="kcat-sel">
                          {editMode && (
                            <KiraCheckbox
                              aria-label={`Select ${sec.title} items`}
                              checked={allOn}
                              indeterminate={!allOn && ids.some((id) => selected.has(id))}
                              onChange={(on) => toggle(ids, on)}
                            />
                          )}
                        </span>
                        <button type="button" className="kcat-sort" onClick={() => setSortDesc((d) => !d)}>
                          Name
                          <span style={{ transform: sortDesc ? "rotate(180deg)" : undefined }}>
                            <DSvgArrowUp size={12} />
                          </span>
                        </button>
                        <span>Source</span>
                        <span>Status</span>
                        <span className="num">Sell price</span>
                        <span />
                      </div>
                      {sec.items.map((it) => (
                        <div
                          key={it.id}
                          className={`kcat-row ${editMode ? "edit" : ""} ${selected.has(it.id) ? "sel" : ""} ${rowOpen.hl === it.id ? "hl" : ""}`}
                          onClick={() => !editMode && rowOpen.open(it.id)}
                        >
                          <span className="kcat-sel" onClick={(e) => e.stopPropagation()}>
                            {editMode && <KiraCheckbox aria-label={`Select ${it.name}`} checked={selected.has(it.id)} onChange={(on) => toggle([it.id], on)} />}
                          </span>
                          <div className="kcat-name-cell">
                            <span className="kcat-thumb">{it.image ? <img src={it.image} alt="" /> : <DSvgPackage size={18} />}</span>
                            <div>
                              <div className="kcat-name">
                                {it.name}
                                <small> · {it.variant_count} variant{it.variant_count === 1 ? "" : "s"}</small>
                              </div>
                              <div className="kcat-sub">Kira Item</div>
                            </div>
                          </div>
                          <span>
                            <span className="kcat-avatar dark" title={it.created_by} style={{ background: "#5b6070" }}>
                              {initial(it.created_by)}
                            </span>
                          </span>
                          <span>{!it.active && <span className="kcat-pill">Inactive</span>}</span>
                          <span className="num">{money(it.sell_price)}</span>
                          <button type="button" aria-label={`Open ${it.name}`} className="kcat-chev" onClick={(e) => { e.stopPropagation(); rowOpen.open(it.id); }}>
                            <DSvgChevronRight size={16} />
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}

// ------------------------------------------------------------------ Discounts
export function DiscountsView({
  editMode,
  onOpenDiscount,
  onError,
  onChanged,
}: {
  editMode: boolean;
  onOpenDiscount: (target: "new" | number) => void;
  onError: (m: string) => void;
  onChanged: (m: string) => void;
}) {
  const [rows, setRows] = useState<CatalogDiscount[]>([]);
  const [summary, setSummary] = useState<DiscountSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusFilter>("active");
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState(true);
  const [sortDesc, setSortDesc] = useState(false);
  const [sources, setSources] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const band = usePortal("kira-band-portal");
  const rowOpen = useRowOpen("discount", (id) => onOpenDiscount(id));

  const load = () =>
    listDiscounts()
      .then((d) => {
        setRows(d.discounts);
        setSummary(d.summary);
      })
      .catch((e) => onError(e?.message || "Could not load discounts."))
      .finally(() => setLoading(false));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!editMode) setSelected(new Set());
  }, [editMode]);

  const counts = { all: rows.length, active: rows.filter((r) => r.active).length, inactive: rows.filter((r) => !r.active).length };
  const allSources = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean))).sort();
  const shown = rows
    .filter((r) => status === "all" || (status === "active" ? r.active : !r.active))
    .filter((r) => !query.trim() || `${r.name} ${r.description}`.toLowerCase().includes(query.trim().toLowerCase()))
    .filter((r) => !sources.length || sources.includes(r.created_by))
    .sort((a, b) => (sortDesc ? -1 : 1) * a.name.localeCompare(b.name));
  const sel = rows.filter((r) => selected.has(r.id));
  const current: "active" | "inactive" | "mixed" = sel.every((r) => r.active) ? "active" : sel.every((r) => !r.active) ? "inactive" : "mixed";
  const ids = shown.map((r) => r.id);

  const applyStatus = async (next: "active" | "inactive") => {
    setBusy(true);
    try {
      for (const d of sel) {
        await saveDiscount(
          { name: d.name, description: d.description, kind: d.kind, percent: d.percent, amount: d.amount, category_id: d.category_id, image: d.image, active: next === "active" },
          d.id
        );
      }
      onChanged(`Updated ${sel.length} discount${sel.length === 1 ? "" : "s"}`);
      setSelected(new Set());
      await load();
    } catch (e: any) {
      onError(e?.message || "Could not update the discounts.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {band &&
        createPortal(
          <div className="kira-period-band pt-band kcat-band">
            <div />
            <a
              href="#"
              className="kcat-split-main solo"
              onClick={(e) => {
                e.preventDefault();
                onOpenDiscount("new");
              }}
            >
              <DSvgPlus size={18} />
              New Discount
            </a>
          </div>,
          band
        )}

      {editMode && selected.size > 0 && (
        <BulkBar count={selected.size} current={current} busy={busy} onCancel={() => setSelected(new Set())} onApply={applyStatus} />
      )}
      <EditBackdrop on={editMode} />

      {panel && (
        <aside aria-label="Discount insights" className="pt-insights kcat-cards">
          <section className="kcat-card">
            <h2>Top Discounts</h2>
            {summary?.top_discounts.length ? (
              <div className="kcat-toplist">
                {summary.top_discounts.map((t) => (
                  <button key={t.id} type="button" onClick={() => onOpenDiscount(t.id)}>
                    <span>{t.name}</span>
                    <b>{wholeMoney(t.amount)}</b>
                  </button>
                ))}
              </div>
            ) : (
              <div className="kcat-noact tall">No Activity</div>
            )}
          </section>
          <section className="kcat-card">
            <h2>Active Discounts</h2>
            <div className="kcat-big">
              <DSvgTagDollar size={20} />
              <span>{summary?.active_count ?? 0}</span>
            </div>
            <div className="kcat-card-lines">
              <div>All Time</div>
              <div>
                {summary?.total_count ?? 0} Total • {summary?.inactive_count ?? 0} Inactive
              </div>
            </div>
          </section>
        </aside>
      )}

      <section className="pt-main kcat-main">
        <div className="kcat-toolbar">
          <button type="button" aria-label={panel ? "Collapse Panel" : "Expand Panel"} title={panel ? "Collapse Panel" : "Expand Panel"} className="kcat-icon-btn" onClick={() => setPanel((p) => !p)}>
            <DSvgLayoutLeft size={18} />
          </button>
          <label className="kcat-search">
            <DSvgSearchSm size={16} />
            <SourceChips chosen={sources} onChange={setSources} />
            <input
              aria-label="Search discounts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filter ${shown.length} discount${shown.length === 1 ? "" : "s"}…`}
            />
          </label>
          <StatusTabs value={status} onChange={setStatus} counts={counts} />
          <SourceFilter sources={allSources} chosen={sources} onChange={setSources} />
        </div>
        <div className="kcat-table">
          {loading ? (
            <div className="kcat-empty">Loading…</div>
          ) : shown.length === 0 ? (
            <div className="kcat-empty">
              <b>No discounts found</b>
              <span>{status === "active" ? "No active discounts yet." : status === "inactive" ? "No inactive discounts." : "No discounts yet."}</span>
            </div>
          ) : (
            <>
              <div className={`kcat-head-row disc ${editMode ? "edit" : ""}`}>
                <span className="kcat-sel">
                  {editMode && (
                    <KiraCheckbox
                      aria-label="Select visible discounts"
                      checked={ids.length > 0 && ids.every((id) => selected.has(id))}
                      indeterminate={ids.some((id) => selected.has(id)) && !ids.every((id) => selected.has(id))}
                      onChange={(on) =>
                        setSelected((s) => {
                          const n = new Set(s);
                          ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
                          return n;
                        })
                      }
                    />
                  )}
                </span>
                <button type="button" className="kcat-sort" onClick={() => setSortDesc((d) => !d)}>
                  Name
                  <span style={{ transform: sortDesc ? "rotate(180deg)" : undefined }}>
                    <DSvgArrowUp size={12} />
                  </span>
                </button>
                <span>Source</span>
                <span>Type</span>
                <span>Status</span>
                <span className="num">Rate</span>
                <span />
              </div>
              {shown.map((d) => (
                <div
                  key={d.id}
                  className={`kcat-row disc ${editMode ? "edit" : ""} ${selected.has(d.id) ? "sel" : ""} ${rowOpen.hl === d.id ? "hl" : ""}`}
                  onClick={() => !editMode && rowOpen.open(d.id)}
                >
                  <span className="kcat-sel" onClick={(e) => e.stopPropagation()}>
                    {editMode && (
                      <KiraCheckbox
                        aria-label={`Select ${d.name}`}
                        checked={selected.has(d.id)}
                        onChange={(on) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            on ? n.add(d.id) : n.delete(d.id);
                            return n;
                          })
                        }
                      />
                    )}
                  </span>
                  <button
                    type="button"
                    aria-label={`View ${d.name}`}
                    className="kcat-name-cell as-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!editMode) rowOpen.open(d.id);
                    }}
                  >
                    <span className="kcat-thumb">{d.image ? <img src={d.image} alt="" /> : <DSvgTagDollar size={18} />}</span>
                    <div>
                      <div className="kcat-name">{d.name}</div>
                      <div className="kcat-sub">{d.description || "No description"}</div>
                    </div>
                  </button>
                  <span>
                    <span className="kcat-avatar" title={d.created_by} style={{ background: avatarColor(d.created_by) }}>
                      {initial(d.created_by)}
                    </span>
                  </span>
                  <span>{d.kind === "percentage" ? "Percentage" : "Fixed"}</span>
                  <span>{!d.active && <span className="kcat-pill">Inactive</span>}</span>
                  <span className="num">{d.kind === "percentage" ? `-${d.percent}%` : money(-d.amount)}</span>
                  <button type="button" aria-label={`Open ${d.name}`} className="kcat-chev" onClick={(e) => { e.stopPropagation(); rowOpen.open(d.id); }}>
                    <DSvgChevronRight size={16} />
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </section>
    </>
  );
}
