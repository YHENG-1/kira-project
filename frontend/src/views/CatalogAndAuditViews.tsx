import React, { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Plus,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
  ArrowRight,
} from "lucide-react";
import { api, fmtCurrency } from "../api";
import { SkeletonTableRows } from "../components/Skeleton";

export const ProductsServicesView: React.FC = () => {
  const [mounted, setMounted] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [group, setGroup] = useState("SaaS Subscriptions");
  const [unitPrice, setUnitPrice] = useState("499");
  const [incomeCategory, setIncomeCategory] = useState("SaaS Revenue");

  useLayoutEffect(() => {
    setMounted(true);
  }, []);

  const loadItems = () => {
    api("/api/products-services")
      .then((res: any) => setItems(Array.isArray(res) ? res : res?.items || []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadItems();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api("/api/products-services", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        group: group.trim() || "General",
        unitPrice: Number(unitPrice) || 0,
        incomeCategory: incomeCategory.trim() || "Revenue",
      }),
    });
    setName("");
    setModalOpen(false);
    loadItems();
  };

  const filtered = items.filter((item) => {
    const matchStatus = statusFilter === "all" || item.status === statusFilter;
    const matchQuery =
      !search.trim() ||
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      (item.group || "").toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchQuery;
  });

  const activeCount = items.filter((i) => i.status === "active").length;
  const inactiveCount = items.length - activeCount;
  const groupsCount = new Set(items.map((i) => i.group || "Default")).size;
  const totalRevenue = items.reduce((s, i) => s + Number(i.revenueYtd || i.unitPrice * 12 || 0), 0);

  const bandTarget = mounted ? document.getElementById("kira-band-portal") : null;

  return (
    <>
      {bandTarget &&
        createPortal(
          <div className="kira-period-band pt-band">
            <div />
            <button
              type="button"
              className="kira-pill-btn"
              onClick={() => setModalOpen(true)}
            >
              <Plus size={18} strokeWidth={2} /> New Item
            </button>
          </div>,
          bandTarget
        )}

      {modalOpen &&
        createPortal(
          <div
            className="pt-modal-backdrop"
            onClick={() => setModalOpen(false)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreate}
              className="lg-modal"
            >
              <div className="lg-modal-head">
                <h3>New Item</h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="lg-icon-btn"
                >
                  <X size={16} />
                </button>
              </div>
              <label className="pt-field">
                <span>Item Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Enterprise Autonomous Tier"
                />
              </label>
              <div className="pt-identity-row2">
                <label className="pt-field">
                  <span>Product Group</span>
                  <input
                    type="text"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                  />
                </label>
                <label className="pt-field">
                  <span>Unit Price (RM)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                  />
                </label>
              </div>
              <label className="pt-field">
                <span>Income Category</span>
                <input
                  type="text"
                  value={incomeCategory}
                  onChange={(e) => setIncomeCategory(e.target.value)}
                />
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="pt-btn-cancel"
                >
                  Cancel
                </button>
                <button type="submit" className="pt-btn-save">
                  Save Item
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {!panelCollapsed && (
        <aside aria-label="Product insights" className="pt-insights">
          <section role="region" aria-label="Revenue" className="pt-insight-card">
            <div className="pt-insight-head">
              <h2>Revenue</h2>
              <span className="pt-insight-pill">Past Year</span>
            </div>
            <div className="pt-insight-metric">{fmtCurrency(totalRevenue)}</div>
          </section>

          <section role="region" aria-label="Top Sellers" className="pt-insight-card">
            <div className="pt-insight-head">
              <h2>Top Sellers</h2>
              <span className="pt-insight-pill">Past Year</span>
            </div>
            <div className="kd-list" style={{ paddingTop: 0 }}>
              {items.slice(0, 3).map((item) => (
                <div key={item.id} className="kd-list-line">
                  <span>{item.name}</span>
                  <b>{fmtCurrency(item.revenueYtd || item.unitPrice * 12)}</b>
                </div>
              ))}
            </div>
          </section>

          <section role="region" aria-label="Active Products" className="pt-insight-card">
            <div className="pt-insight-head">
              <h2>Active Products</h2>
              <span className="pt-insight-pill">Across {groupsCount} Groups</span>
            </div>
            <div className="pt-insight-metric">{activeCount}</div>
            <div className="pt-insight-empty">
              {items.length} Total • {inactiveCount} Inactive
            </div>
          </section>
        </aside>
      )}

      <section className="pt-main">
        <div role="toolbar" aria-label="Product directory controls" className="pt-toolbar">
          <div className="pt-toolbar-left">
            <button
              type="button"
              onClick={() => setPanelCollapsed((v) => !v)}
              aria-label={panelCollapsed ? "Expand Panel" : "Collapse Panel"}
              title={panelCollapsed ? "Expand Panel" : "Collapse Panel"}
              className="lg-icon-btn"
            >
              {panelCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <label className="pt-search">
              <Search size={15} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                aria-label="Search products and services"
              />
            </label>
          </div>

          <div className="lg-seg" role="group" aria-label="Status filter">
            {(["all", "active", "inactive"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={statusFilter === st ? "active" : ""}
                style={{ width: "auto", padding: "0 10px", fontSize: 12, fontWeight: 700, textTransform: "capitalize" }}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-table-wrap">
          <table className="pt-table" aria-label="Products and services directory">
            <thead>
              <tr>
                <th>Item</th>
                <th>Group</th>
                <th>Income Category</th>
                <th>Status</th>
                <th className="num">Unit Price</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr aria-busy="true">
                  <td colSpan={5} style={{ padding: 0, border: 0 }}>
                    <SkeletonTableRows rows={5} cols={5} />
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="pt-row">
                    <td>
                      <span className="pt-party-cell">
                        <b>{item.name}</b>
                        {item.sku && <small>{item.sku}</small>}
                      </span>
                    </td>
                    <td>{item.group}</td>
                    <td className="lg-muted">{item.incomeCategory}</td>
                    <td>
                      <span className="pt-insight-pill" style={{ textTransform: "capitalize" }}>
                        {item.status}
                      </span>
                    </td>
                    <td className="num strong">{fmtCurrency(item.unitPrice)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
};

export const DiscountsView: React.FC = () => {
  const [mounted, setMounted] = useState(false);
  const [discounts, setDiscounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [rate, setRate] = useState("15");

  useLayoutEffect(() => {
    setMounted(true);
  }, []);

  const loadDiscounts = () => {
    api("/api/discounts")
      .then((res: any) => setDiscounts(Array.isArray(res) ? res : res?.items || []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDiscounts();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api("/api/discounts", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        discountType,
        rate: Number(rate) || 0,
      }),
    });
    setName("");
    setModalOpen(false);
    loadDiscounts();
  };

  const filtered = discounts.filter((d) => {
    const matchStatus = statusFilter === "all" || d.status === statusFilter;
    const matchQuery = !search.trim() || d.name.toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchQuery;
  });

  const activeCount = discounts.filter((d) => d.status === "active").length;
  const bandTarget = mounted ? document.getElementById("kira-band-portal") : null;

  return (
    <>
      {bandTarget &&
        createPortal(
          <div className="kira-period-band pt-band">
            <div />
            <button
              type="button"
              className="kira-pill-btn"
              onClick={() => setModalOpen(true)}
            >
              <Plus size={18} strokeWidth={2} /> New Discount
            </button>
          </div>,
          bandTarget
        )}

      {modalOpen &&
        createPortal(
          <div
            className="pt-modal-backdrop"
            onClick={() => setModalOpen(false)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreate}
              className="lg-modal"
            >
              <div className="lg-modal-head">
                <h3>New Discount</h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="lg-icon-btn"
                >
                  <X size={16} />
                </button>
              </div>
              <label className="pt-field">
                <span>Discount Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Annual Prepay (15% Off)"
                />
              </label>
              <div className="pt-identity-row2">
                <label className="pt-field">
                  <span>Type</span>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as any)}
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (RM)</option>
                  </select>
                </label>
                <label className="pt-field">
                  <span>Rate</span>
                  <input
                    type="number"
                    step="0.01"
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="pt-btn-cancel"
                >
                  Cancel
                </button>
                <button type="submit" className="pt-btn-save">
                  Save Discount
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {!panelCollapsed && (
        <aside aria-label="Discount insights" className="pt-insights">
          <section role="region" aria-label="Top Discounts" className="pt-insight-card">
            <div className="pt-insight-head">
              <h2>Top Discounts</h2>
              <span className="pt-insight-pill">Past Year</span>
            </div>
            <div className="kd-list" style={{ paddingTop: 0 }}>
              {discounts.slice(0, 3).map((d) => (
                <div key={d.id} className="kd-list-line">
                  <span>{d.name}</span>
                  <b>{d.discountType === "percentage" ? `${d.rate}%` : fmtCurrency(d.rate)}</b>
                </div>
              ))}
            </div>
          </section>

          <section role="region" aria-label="Active Discounts" className="pt-insight-card">
            <div className="pt-insight-head">
              <h2>Active Discounts</h2>
              <span className="pt-insight-pill">All Time</span>
            </div>
            <div className="pt-insight-metric">{activeCount}</div>
            <div className="pt-insight-empty">
              {discounts.length} Total • {discounts.length - activeCount} Inactive
            </div>
          </section>
        </aside>
      )}

      <section className="pt-main">
        <div role="toolbar" aria-label="Discount directory controls" className="pt-toolbar">
          <div className="pt-toolbar-left">
            <button
              type="button"
              onClick={() => setPanelCollapsed((v) => !v)}
              aria-label={panelCollapsed ? "Expand Panel" : "Collapse Panel"}
              title={panelCollapsed ? "Expand Panel" : "Collapse Panel"}
              className="lg-icon-btn"
            >
              {panelCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <label className="pt-search">
              <Search size={15} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                aria-label="Search discounts"
              />
            </label>
          </div>

          <div className="lg-seg" role="group" aria-label="Status filter">
            {(["all", "active", "inactive"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={statusFilter === st ? "active" : ""}
                style={{ width: "auto", padding: "0 10px", fontSize: 12, fontWeight: 700, textTransform: "capitalize" }}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-table-wrap">
          <table className="pt-table" aria-label="Discounts directory">
            <thead>
              <tr>
                <th>Name</th>
                <th>Source</th>
                <th>Type</th>
                <th>Status</th>
                <th className="num">Rate</th>
              </tr>
            </thead>
            <tbody>
              {loading && discounts.length === 0 ? (
                <tr aria-busy="true">
                  <td colSpan={5} style={{ padding: 0, border: 0 }}>
                    <SkeletonTableRows rows={5} cols={5} />
                  </td>
                </tr>
              ) : (
                filtered.map((d) => (
                  <tr key={d.id} className="pt-row">
                    <td>
                      <b>{d.name}</b>
                    </td>
                    <td className="lg-muted">{d.source || "Kira Invoicing"}</td>
                    <td style={{ textTransform: "capitalize" }}>{d.discountType}</td>
                    <td>
                      <span className="pt-insight-pill" style={{ textTransform: "capitalize" }}>
                        {d.status}
                      </span>
                    </td>
                    <td className="num strong">
                      {d.discountType === "percentage" ? `${d.rate}%` : fmtCurrency(d.rate)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
};

export const AuditLogView: React.FC = () => {
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);

  useEffect(() => {
    api("/api/audit-log")
      .then((res: any) => {
        const list = Array.isArray(res) ? res : res?.items || [];
        setEvents(list);
        if (list.length > 0) setSelectedEvent(list[0]);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const filtered = events.filter((ev) => {
    const matchSource = sourceFilter === "all" || ev.source === sourceFilter;
    const matchQuery =
      !search.trim() ||
      ev.summary.toLowerCase().includes(search.toLowerCase()) ||
      ev.actor.toLowerCase().includes(search.toLowerCase()) ||
      ev.targetName.toLowerCase().includes(search.toLowerCase());
    return matchSource && matchQuery;
  });

  return (
    <div className="space-y-4 pb-20">
      <div className="bg-white border border-[#E4EBF2] px-5 py-3.5 rounded-xl shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-extrabold text-[#223358] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#00A69C]" />
            Audit Log
          </h1>
          <p className="text-xs text-[#7080A5]">
            Log complete as of October 1, 2026 • Immutable ledger &amp; policy trail
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#C1C8D9] text-xs font-bold text-[#223358] bg-white"
          >
            <option value="all">All Sources</option>
            <option value="Kira AI">Kira AI</option>
            <option value="User">User</option>
            <option value="Plaid Sync">Plaid Sync</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7080A5] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search audit events…"
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F6F9] border border-[#C1C8D9] text-xs text-[#182429]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-xl bg-white border border-[#E4EBF2] shadow-2xs overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F6F9] text-[#7080A5] uppercase text-[10.5px] font-extrabold border-b border-[#EAEDF2]">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-3">User / Actor</th>
                <th className="py-3 px-3">Source</th>
                <th className="py-3 px-3">Event</th>
                <th className="py-3 px-4">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEDF2]">
              {loading && events.length === 0 ? (
                <tr aria-busy="true">
                  <td colSpan={5} style={{ padding: 0, border: 0 }}>
                    <SkeletonTableRows rows={6} cols={5} />
                  </td>
                </tr>
              ) : (
                filtered.map((ev) => {
                const active = selectedEvent?.id === ev.id;
                return (
                  <tr
                    key={ev.id}
                    onClick={() => setSelectedEvent(ev)}
                    className={`cursor-pointer transition ${
                      active ? "bg-[#7597E8]/15" : "kira-row-hover"
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-[11px] text-[#7080A5]">
                      {ev.timestamp}
                    </td>
                    <td className="py-3 px-3 font-bold text-[#223358]">{ev.actor}</td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded bg-[#F5F6F9] border border-[#EAEDF2] font-mono text-[10.5px] font-bold text-[#32497f]">
                        {ev.source}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#32497f] font-semibold">{ev.summary}</td>
                    <td className="py-3 px-4 font-bold text-[#223358]">{ev.targetName}</td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>

        {/* Right Field-Diff Slide-Over Panel */}
        <div className="lg:col-span-4">
          {selectedEvent ? (
            <div className="rounded-xl bg-white border border-[#E4EBF2] p-5 shadow-2xs space-y-4">
              <div>
                <div className="text-[10.5px] font-mono uppercase text-[#7080A5]">
                  Event #{selectedEvent.id} • {selectedEvent.timestamp}
                </div>
                <h3 className="text-sm font-extrabold text-[#223358] mt-1">
                  {selectedEvent.summary}
                </h3>
                <p className="text-xs text-[#7080A5] mt-0.5">
                  Actor: <b className="text-[#32497f]">{selectedEvent.actor}</b> ({selectedEvent.source})
                </p>
              </div>

              <div className="border-t border-[#EAEDF2] pt-3 space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                  Field Changes
                </div>
                {(selectedEvent.changes || []).map((chg: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#F5F6F9] border border-[#EAEDF2] space-y-1 text-xs"
                  >
                    <div className="font-extrabold text-[#223358]">{chg.field}</div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="line-through text-[#c92a2f]">{chg.before || "None"}</span>
                      <ArrowRight className="w-3 h-3 text-[#7080A5]" />
                      <span className="font-bold text-[#00746d]">{chg.after}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
