// The Ledger's Filters panel: narrow the rows on screen by party, amount, who or what they
// came from, whether they were matched, and what kind of transaction they are.
// One section is open at a time. Each filter that is set also shows as a chip in the ledger's
// filter box, and is kept in the page's address so a filtered view can be reloaded or shared.
// Everything here works on the rows already loaded for the period, except Review Status,
// which the server filters.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, BookOpen, ClipboardCheck, FileText, HandCoins, Receipt, ScrollText, Search, Store, X } from "lucide-react";
import { Building02, CurrencyDollar, Dataflow04, File05, LayersTwo01, MarkerPin02, UploadCloud01 } from "@untitled-ui/icons-react";
import { useDimensions } from "./DimensionsView";
import { fmtCurrency } from "../api";
import { KiraCheckbox } from "../components/KiraUI";
import { DSvgChevronRightSolid } from "../components/KiraPageIcons";
import "../ledger-filters.css";

export type TxnType = "pay_in" | "pay_out" | "journal" | "transfer" | "invoice" | "bill";
export type Matched = "matched" | "unmatched";
export type PanelFilters = {
  /** Party names; "" stands for rows with no party. */
  parties: string[];
  /** Bounds on the size of the amount, whichever way the money went. */
  min: number | null;
  max: number | null;
  /** People who entered rows by hand. */
  users: string[];
  /** Ids of the bank and card accounts whose feed brought rows in. */
  sources: number[];
  matched: Matched[];
  types: TxnType[];
  /** Department / location ids; 0 stands for "Unassigned". */
  departments: number[];
  locations: number[];
};
export const NO_FILTERS: PanelFilters = { parties: [], min: null, max: null, users: [], sources: [], matched: [], types: [], departments: [], locations: [] };

const TYPES: { id: TxnType; label: string; param: string; Icon: typeof Store }[] = [
  { id: "pay_in", label: "Pay In", param: "PayIn", Icon: HandCoins },
  { id: "pay_out", label: "Pay Out", param: "PayOut", Icon: Receipt },
  { id: "journal", label: "Journal", param: "JournalEntry", Icon: BookOpen },
  { id: "transfer", label: "Transfer", param: "Transfer", Icon: ArrowRightLeft },
  { id: "invoice", label: "Invoice", param: "Invoice", Icon: FileText },
  { id: "bill", label: "Bill", param: "Bill", Icon: ScrollText },
];
const MATCHED: { id: Matched; label: string }[] = [
  { id: "matched", label: "Matched" },
  { id: "unmatched", label: "Unmatched" },
];

type AccountLookup = { get: (id: number) => { subtype?: string; name?: string } | undefined };

/** What kind of transaction a ledger row is: a hand-made entry says so itself, a bank
 *  transaction is told by where its other side landed. */
export function typeOf(t: any, accounts: AccountLookup): TxnType {
  if (t.journal) return (["pay_in", "pay_out", "transfer"].includes(t.journal.kind) ? t.journal.kind : "journal") as TxnType;
  const other = accounts.get(t.category?.id || 0)?.subtype;
  if (other === "bank" || other === "credit_card") return "transfer";
  if (other === "ar") return "invoice";
  if (other === "ap") return "bill";
  return t.amount >= 0 ? "pay_in" : "pay_out";
}

/** Who entered a row by hand; empty for one that came from a bank feed. */
export const enteredBy = (t: any): string => t.created_by || "";

/** How many of the panel's filters are set. */
export const activeCount = (f: PanelFilters) =>
  (f.parties.length ? 1 : 0) + (f.min !== null || f.max !== null ? 1 : 0) + (f.users.length || f.sources.length ? 1 : 0) + (f.matched.length ? 1 : 0) + (f.types.length ? 1 : 0) +
  ((f.departments || []).length ? 1 : 0) + ((f.locations || []).length ? 1 : 0);

export function applyFilters(items: any[], f: PanelFilters, accounts: AccountLookup): any[] {
  if (!activeCount(f)) return items;
  return items.filter((t) => {
    const size = Math.abs(t.amount);
    if (f.parties.length && !f.parties.includes(t.party?.name || "")) return false;
    if (f.min !== null && size < f.min) return false;
    if (f.max !== null && size > f.max) return false;
    if (f.users.length || f.sources.length) {
      const who = enteredBy(t);
      // A row has one source: the person who entered it, or else the feed it arrived on.
      if (!(who ? f.users.includes(who) : f.sources.includes(t.source_account?.id))) return false;
    }
    if (f.matched.length && !f.matched.includes((t.matched_count || 0) > 0 ? "matched" : "unmatched")) return false;
    if (f.types.length && !f.types.includes(typeOf(t, accounts))) return false;
    if ((f.departments || []).length && !f.departments.includes(t.department_id || 0)) return false;
    if ((f.locations || []).length && !f.locations.includes(t.location_id || 0)) return false;
    return true;
  });
}

// ---------------------------------------------------------------- chips and the page address
export type Chip = { key: string; label: string; Icon?: React.ComponentType<any>; initial?: string; remove: (f: PanelFilters) => PanelFilters };

/** One chip per value that is set, in the order the panel lists its sections. */
export function chipsOf(f: PanelFilters, accounts: AccountLookup, dims?: { departments: Map<number, string>; locations: Map<number, string> }): Chip[] {
  const chips: Chip[] = [];
  f.parties.forEach((p) => chips.push({ key: `party:${p}`, label: p || "No Party", initial: (p || "N").charAt(0).toUpperCase(), remove: (x) => ({ ...x, parties: x.parties.filter((v) => v !== p) }) }));
  if (f.min !== null || f.max !== null) {
    const label = f.min !== null && f.max !== null ? `${fmtCurrency(f.min)} – ${fmtCurrency(f.max)}` : f.min !== null ? `At least ${fmtCurrency(f.min)}` : `At most ${fmtCurrency(f.max as number)}`;
    chips.push({ key: "amount", label, Icon: CurrencyDollar, remove: (x) => ({ ...x, min: null, max: null }) });
  }
  f.users.forEach((u) => chips.push({ key: `user:${u}`, label: u, initial: u[0]?.toUpperCase(), remove: (x) => ({ ...x, users: x.users.filter((v) => v !== u) }) }));
  f.sources.forEach((id) =>
    chips.push({ key: `source:${id}`, label: accounts.get(id)?.name || "Bank feed", Icon: UploadCloud01, remove: (x) => ({ ...x, sources: x.sources.filter((v) => v !== id) }) })
  );
  f.matched.forEach((m) => chips.push({ key: `matched:${m}`, label: MATCHED.find((x) => x.id === m)!.label, Icon: LayersTwo01, remove: (x) => ({ ...x, matched: x.matched.filter((v) => v !== m) }) }));
  f.types.forEach((id) => {
    const type = TYPES.find((x) => x.id === id)!;
    chips.push({ key: `type:${id}`, label: type.label, Icon: type.Icon, remove: (x) => ({ ...x, types: x.types.filter((v) => v !== id) }) });
  });
  (f.departments || []).forEach((id) =>
    chips.push({ key: `dept:${id}`, label: id ? dims?.departments.get(id) || "Department" : "Unassigned", Icon: Dataflow04, remove: (x) => ({ ...x, departments: x.departments.filter((v) => v !== id) }) })
  );
  (f.locations || []).forEach((id) =>
    chips.push({ key: `loc:${id}`, label: id ? dims?.locations.get(id) || "Location" : "Unassigned", Icon: MarkerPin02, remove: (x) => ({ ...x, locations: x.locations.filter((v) => v !== id) }) })
  );
  return chips;
}

/** The filters as the query part of the page's address, e.g. "types=JournalEntry,PayIn&users=Ana". */
export function toQuery(f: PanelFilters): string {
  const q = new URLSearchParams();
  if (f.parties.length) q.set("parties", f.parties.map((p) => p || "none").join(","));
  if (f.min !== null) q.set("min", String(f.min));
  if (f.max !== null) q.set("max", String(f.max));
  if (f.users.length) q.set("users", f.users.join(","));
  if (f.sources.length) q.set("sources", f.sources.join(","));
  if (f.matched.length) q.set("matched", f.matched.join(","));
  if (f.types.length) q.set("types", f.types.map((id) => TYPES.find((x) => x.id === id)!.param).join(","));
  if ((f.departments || []).length) q.set("departments", f.departments.join(","));
  if ((f.locations || []).length) q.set("locations", f.locations.join(","));
  return q.toString();
}

export function fromQuery(search: string): PanelFilters {
  const q = new URLSearchParams(search);
  const list = (key: string) => (q.get(key) || "").split(",").filter(Boolean);
  const number = (key: string) => (q.get(key) !== null && !Number.isNaN(Number(q.get(key))) ? Number(q.get(key)) : null);
  return {
    parties: list("parties").map((p) => (p === "none" ? "" : p)),
    min: number("min"),
    max: number("max"),
    users: list("users"),
    sources: list("sources").map(Number).filter((n) => !Number.isNaN(n)),
    matched: list("matched").filter((m): m is Matched => m === "matched" || m === "unmatched"),
    types: list("types")
      .map((p) => TYPES.find((x) => x.param === p)?.id)
      .filter((id): id is TxnType => Boolean(id)),
    departments: list("departments").map(Number).filter((n) => !Number.isNaN(n)),
    locations: list("locations").map(Number).filter((n) => !Number.isNaN(n)),
  };
}

// ---------------------------------------------------------------- the panel
const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

function Row({ label, checked, disabled, onChange, Icon, color, initial, count, depth = 0, heading }: { label: string; checked: boolean; disabled?: boolean; onChange: () => void; Icon?: React.ComponentType<any>; color?: string; initial?: string; count?: number; depth?: number; heading?: boolean }) {
  return (
    <label className={`lf-row ${disabled ? "off" : ""} ${heading ? "heading" : ""}`} style={depth ? { paddingLeft: 16 + depth * 20 } : undefined}>
      {Icon ? <Icon width={20} height={20} size={20} strokeWidth={1.5} /> : initial ? <i className="lf-avatar">{initial}</i> : color !== undefined ? <i className="lf-dot" style={{ background: color || "#c1c8d9" }} /> : null}
      <span>{label}</span>
      {count !== undefined && <i className="lf-pill">{count}</i>}
      <KiraCheckbox checked={checked} disabled={disabled} aria-label={label} onChange={() => onChange()} />
    </label>
  );
}

export const LedgerFilters: React.FC<{
  /** Every row loaded for the period, before the panel's own filters. */
  items: any[];
  accounts: AccountLookup & { get: (id: number) => any };
  filters: PanelFilters;
  onChange: (next: PanelFilters) => void;
  status: string;
  statuses: { id: string; label: string }[];
  onStatus: (id: string) => void;
  onClose: () => void;
}> = ({ items, accounts, filters, onChange, status, statuses, onStatus, onClose }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [partyQuery, setPartyQuery] = useState("");
  const [sourceQuery, setSourceQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const click = (e: MouseEvent) => {
      const el = e.target as Element;
      if (!ref.current?.contains(el) && !el.closest?.("[data-ledger-filters-button], .ld-chip")) onClose();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", click);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", click);
    };
  }, [onClose]);

  const parties = useMemo(() => {
    const seen = new Map<string, string>();
    items.forEach((t) => t.party?.name && seen.set(t.party.name, t.party.color || ""));
    return [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);
  const users = useMemo(() => [...new Set(items.map(enteredBy).filter(Boolean))].sort(), [items]);
  const feeds = useMemo(() => {
    const seen = new Map<number, string>();
    items.forEach((t) => !enteredBy(t) && t.source_account && seen.set(t.source_account.id, t.source_account.name));
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);
  const [low, high] = useMemo(() => {
    const sizes = items.map((t) => Math.abs(t.amount));
    return sizes.length ? [Math.floor(Math.min(...sizes)), Math.ceil(Math.max(...sizes))] : [0, 0];
  }, [items]);
  const present = useMemo(() => new Set(items.map((t) => typeOf(t, accounts))), [items, accounts]);
  const anyMatched = items.some((t) => (t.matched_count || 0) > 0);

  const min = filters.min ?? low;
  const max = filters.max ?? high;
  /** Keeps the two ends in order and inside what the period holds; an end at its limit is no filter. */
  const setRange = (nextMin: number, nextMax: number) => {
    const a = Math.max(low, Math.min(nextMin, nextMax));
    const b = Math.min(high, Math.max(nextMin, nextMax));
    onChange({ ...filters, min: a <= low ? null : a, max: b >= high ? null : b });
  };

  const has = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const shownParties = parties.filter(([name]) => has(name, partyQuery));
  const shownUsers = users.filter((u) => has(u, sourceQuery));
  const shownFeeds = feeds.filter(([, name]) => has(name, sourceQuery));
  // Kira' Department / Location sections: the group heading (ticks them all), each one indented with its count, then
  // "Unassigned".
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const dimSection = (id: "department" | "location", label: string, Icon: React.ComponentType<any>, rows: any[], picked: number[]) => {
    const field = id === "department" ? "department_id" : "location_id";
    const key = id === "department" ? "departments" : "locations";
    const counts = new Map<number, number>();
    items.forEach((t) => counts.set(t[field] || 0, (counts.get(t[field] || 0) || 0) + 1));
    const active = rows.filter((d) => d.active !== false);
    const ids = active.map((d) => d.id);
    const allOn = ids.length > 0 && ids.every((i) => picked.includes(i));
    const set = (next: number[]) => onChange({ ...filters, [key]: next });
    const kids = new Map<number | null, any[]>();
    active.forEach((d) => kids.set(d.parent_id ?? null, [...(kids.get(d.parent_id ?? null) || []), d]));
    const tree: React.ReactNode[] = [];
    const walk = (parent: number | null, depth: number) =>
      (kids.get(parent) || []).sort((x, y) => x.name.localeCompare(y.name)).forEach((d) => {
        tree.push(<Row key={d.id} label={d.name} depth={depth} count={counts.get(d.id) || 0} checked={picked.includes(d.id)} onChange={() => set(toggle(picked, d.id))} />);
        walk(d.id, depth + 1);
      });
    walk(null, 1);
    return {
      id,
      label,
      Icon,
      count: picked.length,
      body: (
        <>
          <Row label={`${label}s`} heading count={ids.reduce((n, i) => n + (counts.get(i) || 0), 0)} checked={allOn} onChange={() => set(allOn ? picked.filter((p) => !ids.includes(p)) : [...new Set([...picked, ...ids])])} />
          {tree}
          <Row label="Unassigned" count={counts.get(0) || 0} checked={picked.includes(0)} onChange={() => set(toggle(picked, 0))} />
        </>
      ),
    };
  };
  const sections: { id: string; label: string; Icon: React.ComponentType<any>; count: number; body: React.ReactNode }[] = [
    {
      id: "party",
      label: "Party",
      Icon: Building02,
      count: filters.parties.length,
      body: (
        <>
          <label className="lf-lookup">
            <Search size={16} strokeWidth={1.6} />
            <input value={partyQuery} placeholder="Lookup…" aria-label="Look up a party" onChange={(e) => setPartyQuery(e.target.value)} />
          </label>
          <Row label="No Party" checked={filters.parties.includes("")} onChange={() => onChange({ ...filters, parties: toggle(filters.parties, "") })} />
          {shownParties.map(([name, color]) => (
            <Row key={name} label={name} initial={name.charAt(0).toUpperCase()} checked={filters.parties.includes(name)} onChange={() => onChange({ ...filters, parties: toggle(filters.parties, name) })} />
          ))}
          {!shownParties.length && <p className="lf-none">No parties found</p>}
        </>
      ),
    },
    {
      id: "amount",
      label: "Amount",
      Icon: CurrencyDollar,
      count: filters.min !== null || filters.max !== null ? 1 : 0,
      body: (
        <div className="lf-amount">
          <label>
            Min
            <input type="number" aria-label="Minimum amount" min={low} max={high} placeholder={fmtCurrency(low)} value={filters.min ?? ""} onChange={(e) => setRange(Number(e.target.value || low), max)} />
          </label>
          <label>
            Max
            <input type="number" aria-label="Maximum amount" min={low} max={high} placeholder={fmtCurrency(high)} value={filters.max ?? ""} onChange={(e) => setRange(min, Number(e.target.value || high))} />
          </label>
          <div className="lf-sliders">
            <input type="range" aria-label="Minimum" min={low} max={high} value={min} onChange={(e) => setRange(Number(e.target.value), max)} />
            <input type="range" aria-label="Maximum" min={low} max={high} value={max} onChange={(e) => setRange(min, Number(e.target.value))} />
          </div>
        </div>
      ),
    },
    {
      id: "source",
      label: "Source",
      Icon: UploadCloud01,
      count: filters.users.length + filters.sources.length,
      body: (
        <>
          <label className="lf-lookup">
            <Search size={16} strokeWidth={1.6} />
            <input value={sourceQuery} placeholder="Lookup…" aria-label="Look up a source" onChange={(e) => setSourceQuery(e.target.value)} />
          </label>
          {shownUsers.length > 0 && <p className="lf-group">Users</p>}
          {shownUsers.map((u) => (
            <Row key={u} label={u} initial={u[0]?.toUpperCase()} checked={filters.users.includes(u)} onChange={() => onChange({ ...filters, users: toggle(filters.users, u) })} />
          ))}
          {shownFeeds.length > 0 && <p className="lf-group">Institutions</p>}
          {shownFeeds.map(([id, name]) => (
            <Row key={id} label={name} initial={name.charAt(0).toUpperCase()} checked={filters.sources.includes(id)} onChange={() => onChange({ ...filters, sources: toggle(filters.sources, id) })} />
          ))}
          {!shownUsers.length && !shownFeeds.length && <p className="lf-none">No sources found</p>}
        </>
      ),
    },
    {
      id: "matched",
      label: "Matched Status",
      Icon: LayersTwo01,
      count: filters.matched.length,
      body: (
        <>
          {MATCHED.map(({ id, label }) => (
            <Row key={id} label={label} checked={filters.matched.includes(id)} disabled={id === "matched" && !anyMatched && !filters.matched.includes(id)} onChange={() => onChange({ ...filters, matched: toggle(filters.matched, id) })} />
          ))}
        </>
      ),
    },
    dimSection("department", "Department", Dataflow04, departments, filters.departments || []),
    dimSection("location", "Location", MarkerPin02, locations, filters.locations || []),
    {
      id: "type",
      label: "Transaction Type",
      Icon: File05,
      count: filters.types.length,
      body: (
        <>
          {TYPES.map(({ id, label, Icon }) => (
            <Row key={id} label={label} Icon={Icon} checked={filters.types.includes(id)} disabled={!present.has(id) && !filters.types.includes(id)} onChange={() => onChange({ ...filters, types: toggle(filters.types, id) })} />
          ))}
        </>
      ),
    },
  ];

  // Kira: top-aligned with the funnel, its right edge 4px left of it.
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  useEffect(() => {
    const b = document.querySelector("[data-ledger-filters-button]")?.getBoundingClientRect();
    if (b) setPos({ top: b.top, right: window.innerWidth - b.left + 4 });
  }, []);
  return (
    <div className="lf-panel" role="dialog" aria-label="Transaction filters" ref={ref} style={pos ? { top: pos.top, right: pos.right } : undefined}>
      <header>
        <b>Filters</b>
        <button type="button" className="lf-x" aria-label="Close filters" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {sections.map(({ id, label, Icon, count, body }) => (
        <section key={id}>
          <button type="button" className="lf-head" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
            <span className="lf-head-ico" aria-hidden="true">
              <Icon className="lf-ico-main" width={20} height={20} size={20} strokeWidth={1.5} />
              <DSvgChevronRightSolid className="lf-ico-chev" size={16} />
            </span>
            {label}
            {count > 0 && <i className="lf-count">{count}</i>}
          </button>
          {open === id && (
            <div className="lf-body" role="region" aria-label={label}>
              {body}
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
