import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Building02,
  Building07,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit05,
  Eye,
  Home02,
  Image01,
  Plus,
  SearchSm,
  Tag01,
  Upload01,
  User01,
  XClose,
  FilterFunnel01,
} from "@untitled-ui/icons-react";
import { fmtCents, fmtCurrency } from "../api";
import { KiraChart } from "../components/KiraChart";
import { KiraCheckbox } from "../components/KiraUI";
import {
  DSvgEdit02,
  DSvgInvoicing,
  DSvgMaximize01,
  DSvgMessageSquare02,
  DSvgMinimize01,
  DSvgUserCircle,
  DSvgUserPlus01,
} from "../components/KiraPageIcons";
import { getPartyProfile, listParties, listTransactions, partyActivity, updateParty, updateTransaction, type PartyProfile } from "../graphql/books";
import { Period, periodLabel, periodRange, stepPeriod } from "../routing";
import { GROUP, Picker, TypeIcon, glyphFor, groupOf, useOutside, type CategoryAccount, type PickOption } from "./CategoriesView";
import "./party-page.css";

/** Kira' customer / vendor page (measured 2026-11-21, rv3 spec §3; layout re-measured 2026-11-26 at 1280x537).
 * The page itself never scrolls: the main panel and the right panel each scroll on their own. The main panel's header
 * band is 99px tall at rest and shrinks to the 72px header as its content scrolls (band = max(72, 99 - scrollTop)), so
 * the chart starts below the avatar. The right panel starts collapsed (a 60px rail of icons with Expand sidebar on
 * top); opening it (or any of its icons) shows a 360px panel with a Collapse sidebar button at its top-right. The
 * panel's pencil edits the party's identity in place; View | Edit switches the transactions to edit mode in place. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NO_PARTY = "No Party";
const BAND = 99;
const HEADER = 72;
const RAIL_KEY = "kira.partyPage.rail";
const RAIL_TAB_KEY = "kira.partyPage.railTab";
const ym = (iso: string) => iso.slice(0, 7);
const addMonths = (key: string, n: number) => {
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
/** A darker shade of a colour, for the header band (Kira: #26CD73 tile on a #19854B band). */
const shade = (hex: string, k = 0.62) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#19854b";
  const n = parseInt(m[1], 16);
  const c = (v: number) => Math.round(v * k).toString(16).padStart(2, "0");
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
};
const readStore = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStore = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};

type RailTab = "profile" | "financial" | "comments" | "sharing";
const RAIL_TABS: { key: RailTab; Icon: React.FC<{ size?: number }> }[] = [
  { key: "profile", Icon: DSvgUserCircle },
  { key: "financial", Icon: DSvgInvoicing },
  { key: "comments", Icon: DSvgMessageSquare02 },
  { key: "sharing", Icon: DSvgUserPlus01 },
];

type IdentityDraft = Pick<PartyProfile, "name" | "party_type" | "email" | "legal_name" | "description" | "website" | "account_number">;

export const PartyPage: React.FC<{
  kind: "customer" | "vendor";
  partyId: number;
  period: Period;
  backLabel: string;
  accounts?: CategoryAccount[];
  onBack: () => void;
  onHome: () => void;
  onPeriod: (p: Period) => void;
  onOpenTransaction: (id: number) => void;
  onAddTransaction: () => void;
  onAddDocument: () => void;
  onEditParty: () => void;
  onInvite: () => void;
  onChanged?: (message: string) => void;
  onError?: (message: string) => void;
  /** Kira hides View | Edit from anyone who can't update transactions (a Read Only entity role). */
  canEdit?: boolean;
}> = ({ kind, partyId, period, backLabel, accounts = [], canEdit = true, onBack, onHome, onPeriod, onOpenTransaction, onAddTransaction, onAddDocument, onEditParty, onInvite, onChanged, onError }) => {
  const [party, setParty] = useState<PartyProfile | null>(null);
  const [activity, setActivity] = useState<{ keys: string[]; values: number[] } | null>(null);
  const [txns, setTxns] = useState<any[] | null>(null);
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<"transactions" | "categories">("transactions");
  const [hover, setHover] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  // Kira keeps the right panel collapsed until it's opened, and remembers the choice.
  const [railOpen, setRailOpen] = useState(() => readStore(RAIL_KEY) === "open");
  const [rail, setRail] = useState<RailTab>(() => {
    const t = readStore(RAIL_TAB_KEY);
    return t === "financial" || t === "comments" ? t : "profile";
  });
  const [editingIdentity, setEditingIdentity] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [partyNames, setPartyNames] = useState<string[]>([]);
  const cardRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const { start, end } = periodRange(period);
  const endKey = ym(end);
  const endYear = Number(end.slice(0, 4));
  const isCustomer = kind === "customer";
  const Kind = isCustomer ? "Customer" : "Vendor";

  useEffect(() => {
    let live = true;
    getPartyProfile(partyId).then(
      (p) => live && setParty(p),
      () => live && setParty({ id: partyId, name: "", kind, color: "", email: "", party_type: "business", legal_name: "", description: "", website: "", account_number: "" })
    );
    return () => {
      live = false;
    };
  }, [kind, partyId]);
  useEffect(() => {
    listParties().then(
      (rows: { name: string }[]) => setPartyNames((rows || []).map((r) => r.name)),
      () => undefined
    );
  }, [reload]);
  // 24 months ending in December of the period's year: the chart's 12 months and the year to date.
  useEffect(() => {
    let live = true;
    setActivity(null);
    partyActivity(`kind=${kind}&months=24&end=${endYear}-12-31`).then(
      (a: any) => {
        if (!live) return;
        const row = (a?.rows || []).find((r: any) => r.party_id === partyId);
        setActivity({ keys: (a?.keys || []).map((k: string) => ym(k)), values: row ? row.values : (a?.keys || []).map(() => 0) });
      },
      () => live && setActivity({ keys: [], values: [] })
    );
    return () => {
      live = false;
    };
  }, [kind, partyId, endYear, reload]);
  useEffect(() => {
    let live = true;
    if (!reload) setTxns(null);
    listTransactions(`party_id=${partyId}&start=${start}&end=${end}&limit=500`).then(
      (p: any) => live && setTxns(p?.items || []),
      () => live && setTxns([])
    );
    return () => {
      live = false;
    };
  }, [partyId, start, end, reload]);
  useEffect(() => setSelected(new Set()), [partyId, start, end, editing]);

  // As on Kira, V and E switch the transactions between View and Edit.
  useEffect(() => {
    if (!canEdit) {
      setEditing(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (!el || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      if (e.key.toLowerCase() === "v") setEditing(false);
      else if (e.key.toLowerCase() === "e") setEditing(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit]);

  // The band under each panel's header follows its content up until it meets the header.
  const onScrollBand = useCallback((e: React.UIEvent<HTMLDivElement>, host: React.RefObject<HTMLElement>) => {
    const h = Math.max(HEADER, BAND - e.currentTarget.scrollTop);
    host.current?.style.setProperty("--pp-band-h", `${h}px`);
  }, []);

  function openRail(next?: RailTab) {
    if (next) {
      setRail(next);
      writeStore(RAIL_TAB_KEY, next);
    }
    railRef.current?.style.setProperty("--pp-band-h", `${BAND}px`);
    setRailOpen(true);
    writeStore(RAIL_KEY, "open");
  }
  function closeRail() {
    setRailOpen(false);
    setEditingIdentity(false);
    writeStore(RAIL_KEY, "closed");
  }
  function pickRailTab(next: RailTab) {
    if (next === "sharing") {
      onInvite();
      return;
    }
    if (!railOpen) openRail(next);
    else {
      setRail(next);
      writeStore(RAIL_TAB_KEY, next);
    }
  }

  // The chart: 12 months ending at the period's last month; the period's months active.
  const chart = useMemo(() => {
    const keys = Array.from({ length: 12 }, (_, i) => addMonths(endKey, i - 11));
    const at = new Map((activity?.keys || []).map((k, i) => [k, activity!.values[i] || 0]));
    const values = keys.map((k) => Math.abs(at.get(k) || 0));
    const from = ym(start);
    const active = keys.map((k, i) => (k >= from && k <= endKey ? i : -1)).filter((i) => i >= 0);
    return { keys, values, active };
  }, [activity, endKey, start]);
  // The calendar year of the period's end, to date.
  const ytd = useMemo(() => {
    if (!activity) return 0;
    const now = new Date();
    const upto = endYear === now.getFullYear() ? `${endYear}-${String(now.getMonth() + 1).padStart(2, "0")}` : `${endYear}-12`;
    return activity.keys.reduce((t, k, i) => (k >= `${endYear}-01` && k <= upto ? t + Math.abs(activity.values[i] || 0) : t), 0);
  }, [activity, endYear]);

  const name = party?.name || "";
  const color = party?.color || "#26cd73";
  const band = shade(color);
  const [bold, rest] = periodLabel(period);
  const shownTxns = (txns || []).filter((t) => !query || `${t.description} ${t.category?.name || ""}`.toLowerCase().includes(query.toLowerCase()));
  const periodTotal = shownTxns.reduce((s, t) => s + Math.abs(t.amount || 0), 0);
  const byCategory = useMemo(() => {
    const m = new Map<string, { name: string; total: number; n: number }>();
    for (const t of txns || []) {
      const k = t.category?.name || "Uncategorized";
      const e = m.get(k) || { name: k, total: 0, n: 0 };
      e.total += Math.abs(t.amount || 0);
      e.n += 1;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [txns]);
  const hovered = hover !== null ? chart.keys[hover] : null;
  const initial = (name || "?").charAt(0).toUpperCase();

  // ---------------------------------------------------------------- Edit mode: party and category on each row
  const categoryOptions: PickOption[] = useMemo(
    () =>
      accounts
        .filter((a) => a.active !== false)
        .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
        .map((a) => {
          const ag = GROUP[groupOf(a)];
          const G = glyphFor(a);
          return { value: String(a.id), label: a.name, sub: `${a.code} - ${ag.name}`, icon: <TypeIcon color={ag.color} Icon={G} size={24} glyph={16} /> };
        }),
    [accounts]
  );
  const rowCategoryOptions: PickOption[] = useMemo(() => categoryOptions.map((o) => ({ ...o, sub: undefined })), [categoryOptions]);
  const partyOptions: PickOption[] = useMemo(() => {
    const names = new Set(partyNames);
    if (name) names.add(name);
    (txns || []).forEach((t) => t.party?.name && names.add(t.party.name));
    return [NO_PARTY, ...[...names].sort((a, b) => a.localeCompare(b))].map((p) => ({
      value: p,
      label: p,
      icon: <Building02 width={18} height={18} className="cm-pick-glyph" />,
    }));
  }, [partyNames, name, txns]);

  // The panel scrolls on its own, so an opened row picker brings its list into view (Kira' lists float above it).
  const revealPickList = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const host = e.currentTarget;
    window.requestAnimationFrame(() => (host.querySelector(".cm-pick-list") as HTMLElement | null)?.scrollIntoView({ block: "nearest" }));
  };
  async function changeTxn(id: number, change: { party?: string; accountId?: number }) {
    await updateTransaction(id, {
      ...(change.accountId !== undefined ? { category_account_id: change.accountId } : {}),
      ...(change.party !== undefined ? { party_name: change.party === NO_PARTY ? "" : change.party } : {}),
    });
  }
  async function editOne(id: number, change: { party?: string; accountId?: number }) {
    try {
      await changeTxn(id, change);
      onChanged?.("Transaction updated");
      setReload((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't change the transaction.");
    }
  }
  const picked = shownTxns.filter((t) => selected.has(t.id));
  const allPicked = shownTxns.length > 0 && picked.length === shownTxns.length;
  const [bulkParty, setBulkParty] = useState("");
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => {
    if (!picked.length) {
      setBulkParty("");
      setBulkCategory("");
    }
  }, [picked.length]);
  const togglePick = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pickAll = () => setSelected(allPicked ? new Set() : new Set(shownTxns.map((t) => t.id)));
  async function applyBulk() {
    setBulkBusy(true);
    let done = 0;
    try {
      for (const t of picked) {
        await changeTxn(t.id, {
          ...(bulkParty ? { party: bulkParty } : {}),
          ...(bulkCategory ? { accountId: Number(bulkCategory) } : {}),
        });
        done++;
      }
      onChanged?.(`Updated ${done} ${done === 1 ? "transaction" : "transactions"}`);
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't update the transactions.");
      if (done) setReload((n) => n + 1);
    } finally {
      setBulkBusy(false);
    }
  }

  // ---------------------------------------------------------------- The right panel's identity form
  const [draft, setDraft] = useState<IdentityDraft | null>(null);
  const [savingIdentity, setSavingIdentity] = useState(false);
  function startIdentity() {
    if (!party) return;
    setDraft({
      name: party.name,
      party_type: party.party_type === "individual" ? "individual" : "business",
      email: party.email,
      legal_name: party.legal_name,
      description: party.description,
      website: party.website,
      account_number: party.account_number,
    });
    setEditingIdentity(true);
  }
  function cancelIdentity() {
    setEditingIdentity(false);
    setDraft(null);
  }
  async function saveIdentity() {
    if (!draft || !draft.name.trim()) return;
    setSavingIdentity(true);
    try {
      const saved = await updateParty(partyId, { ...draft, name: draft.name.trim() });
      setParty(saved);
      setEditingIdentity(false);
      setDraft(null);
      onChanged?.(`${Kind} updated`);
      setReload((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : `Couldn't save the ${Kind.toLowerCase()}.`);
    } finally {
      setSavingIdentity(false);
    }
  }
  const typeLabel = party?.party_type === "individual" ? "Individual" : "Business";
  const railLabel: Record<RailTab, string> = {
    profile: `${Kind} overview`,
    financial: `${Kind} financial details`,
    comments: `${Kind} comments`,
    sharing: "Sharing",
  };

  return (
    <div className="pp-shell" style={{ ["--pp-accent" as any]: color }}>
      {editing && picked.length > 0 && (
        <header className="cp-bulk" role="toolbar" aria-label="Change the selected transactions">
          <div className="cp-bulk-inner">
            <label className="cp-bulk-field">
              <span>Party</span>
              <Picker label="Party" value={bulkParty} options={partyOptions} placeholder={picked[0]?.party?.name || NO_PARTY} onChange={setBulkParty} />
            </label>
            <label className="cp-bulk-field">
              <span>Category</span>
              <Picker label="Category" value={bulkCategory} options={categoryOptions} placeholder={picked[0]?.category?.name || "Category…"} onChange={setBulkCategory} />
            </label>
            <span className="cp-bulk-total">
              Total: <b>{fmtCents(picked.reduce((s, t) => s + (t.amount || 0), 0))}</b>
            </span>
            <button type="button" className="cp-bulk-x" aria-label="Clear the selection" onClick={() => setSelected(new Set())}>
              <XClose width={20} height={20} />
            </button>
            <button type="button" className="cm-btn-primary cp-bulk-apply" disabled={(!bulkParty && !bulkCategory) || bulkBusy} onClick={applyBulk}>
              Apply to {picked.length}
            </button>
          </div>
        </header>
      )}
      <div className="pp-top">
        <div className="pp-top-inner">
          <div className="pp-top-left">
            <button type="button" className="pp-pill" onClick={onBack}>
              <ArrowLeft width={18} height={18} />
              {backLabel}
            </button>
            <button type="button" className="pp-pill icon" aria-label="Home" onClick={onHome}>
              <Home02 width={18} height={18} />
            </button>
          </div>
          <button type="button" className="pp-pill white" onClick={onAddDocument}>
            <Plus width={18} height={18} />
            {isCustomer ? "Add Invoice" : "Add Bill"}
          </button>
        </div>
      </div>

      <div className={`pp-stage ${railOpen ? "rail-open" : ""}`}>
        <div className="pp-lead" aria-hidden="true" />
        <section className="pp-card" ref={cardRef} style={{ ["--pp-band" as any]: band }}>
          <div className="pp-band-bg" aria-hidden="true" />
          <header className="pp-band">
            <span className="pp-ava">
              <i style={{ background: color }}>{initial}</i>
            </span>
            <h1>{name}</h1>
          </header>

          <div className="pp-scroll" onScroll={(e) => onScrollBand(e, cardRef)}>
            <div className="pp-scroll-inner">
              <div className="pp-chart">
                <div className="pp-chart-head">
                  <div>
                    <h2>{name}</h2>
                    <small>{hovered ? `${LONG[Number(hovered.slice(5, 7)) - 1]} ${hovered.slice(0, 4)}` : endYear}</small>
                  </div>
                  <div className="pp-chart-right">
                    <b>{fmtCurrency(hover !== null ? chart.values[hover] : ytd)}</b>
                    <small>{hover !== null ? (isCustomer ? "Monthly revenue" : "Monthly spend") : isCustomer ? "Year-to-date revenue" : "Year-to-date spend"}</small>
                  </div>
                </div>
                <div className="pp-chart-plot">
                  {activity && (
                    <KiraChart
                      keys={chart.keys.map((k) => MONTHS[Number(k.slice(5, 7)) - 1])}
                      rawLabels
                      interval="month"
                      kind="bar"
                      values={chart.values}
                      activeIndexes={chart.active}
                      height={160}
                      onHover={setHover}
                      tooltip={(i: number) => `${LONG[Number(chart.keys[i].slice(5, 7)) - 1]} ${chart.keys[i].slice(0, 4)} · ${fmtCurrency(chart.values[i])}`}
                    />
                  )}
                </div>
              </div>

              <div className="pp-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === "transactions"} className={tab === "transactions" ? "on" : ""} onClick={() => setTab("transactions")}>
                  <span className="pp-tab-ico">◎</span>
                  Transactions
                </button>
                <button type="button" role="tab" aria-selected={tab === "categories"} className={tab === "categories" ? "on" : ""} onClick={() => setTab("categories")}>
                  <Tag01 width={20} height={20} />
                  Categories
                </button>
              </div>

              <div className="pp-toolbar">
                <div className="pp-stepper">
                  <button type="button" aria-label="Previous period" onClick={() => onPeriod(stepPeriod(period, -1))}>
                    <ChevronLeft width={18} height={18} />
                  </button>
                  <span>
                    <Calendar width={18} height={18} />
                    <b>{bold}</b> {rest}
                  </span>
                  <button type="button" aria-label="Next period" onClick={() => onPeriod(stepPeriod(period, 1))}>
                    <ChevronRight width={18} height={18} />
                  </button>
                </div>
                {canEdit && (
                <div className="pp-viewedit" role="radiogroup" aria-label="Transaction mode">
                  <button type="button" role="radio" aria-checked={!editing} className={!editing ? "on" : ""} onClick={() => setEditing(false)}>
                    <Eye width={18} height={18} />
                    View
                  </button>
                  <button type="button" role="radio" aria-checked={editing} className={editing ? "on" : ""} onClick={() => setEditing(true)}>
                    <Edit05 width={18} height={18} />
                    Edit
                  </button>
                </div>
                )}
                <button type="button" className="pp-pill grey" onClick={onAddTransaction}>
                  <Plus width={18} height={18} />
                  Add Transaction
                </button>
              </div>

              <div className="pp-list">
                {tab === "transactions" ? (
                  <>
                    <div className="pp-search">
                      <SearchSm width={18} height={18} />
                      <span className="pp-chip">
                        <Tag01 width={14} height={14} />
                        {Kind}
                      </span>
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${(txns || []).length} Transactions`} aria-label="Search transactions" />
                      <FilterFunnel01 width={20} height={20} className="pp-filter" />
                    </div>
                    <div className="pp-list-head">
                      <span>
                        <b>{bold}</b> {rest}
                      </span>
                      <span className="pp-list-sum">
                        <b>{fmtCents(periodTotal)}</b>
                        <small>
                          {shownTxns.length} {shownTxns.length === 1 ? "Transaction" : "Transactions"}
                        </small>
                      </span>
                    </div>
                    {txns === null ? (
                      <div className="pp-empty">Loading…</div>
                    ) : shownTxns.length === 0 ? (
                      <div className="pp-empty">{Kind} – No Activity</div>
                    ) : (
                      <table className={`pp-table ${editing ? "editing" : ""}`}>
                        <thead>
                          <tr>
                            {editing && (
                              <th className="pp-chk-cell">
                                <span className="cp-check">
                                  <KiraCheckbox
                                    checked={allPicked}
                                    indeterminate={picked.length > 0 && !allPicked}
                                    aria-label="Select all transactions"
                                    onChange={pickAll}
                                  />
                                </span>
                              </th>
                            )}
                            <th>Date ↓</th>
                            <th>Party</th>
                            <th>Source</th>
                            <th>Category</th>
                            <th className="num">Amount</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {shownTxns.map((t) => {
                            const isPicked = selected.has(t.id);
                            // As on Kira, the row pickers give way to the bar at the top once rows are selected.
                            const rowEdit = editing && picked.length === 0;
                            const partyName = t.party?.name || "";
                            return (
                              <tr key={t.id} className={isPicked ? "picked" : ""} onClick={() => !editing && onOpenTransaction(t.id)}>
                                {editing && (
                                  <td className="pp-chk-cell">
                                    <span className="cp-check" onClick={(e) => e.stopPropagation()}>
                                      <KiraCheckbox checked={isPicked} aria-label={`Select ${t.description || partyName || "transaction"}`} onChange={() => togglePick(t.id)} />
                                    </span>
                                  </td>
                                )}
                                <td>{`${MONTHS[Number(t.date.slice(5, 7)) - 1]} ${t.date.slice(8, 10)}`}</td>
                                <td>
                                  {rowEdit ? (
                                    <div className="pp-row-pick" onClick={revealPickList}>
                                      <Picker
                                        label={`Party for ${t.date}`}
                                        value={partyName || NO_PARTY}
                                        options={partyOptions}
                                        placeholder={NO_PARTY}
                                        searchable
                                        onChange={(v) => v !== (partyName || NO_PARTY) && editOne(t.id, { party: v })}
                                      />
                                    </div>
                                  ) : (
                                    <span className="pp-row-party">
                                      <i style={{ background: t.party?.color || color }}>{(partyName || name || "?").charAt(0).toUpperCase()}</i>
                                      <span>
                                        <b>{partyName || name}</b>
                                        <small>{t.description || t.raw_description}</small>
                                      </span>
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span className="pp-src">{(t.source_account?.name || "?").charAt(0).toUpperCase()}</span>
                                </td>
                                <td>
                                  {rowEdit && categoryOptions.length > 0 ? (
                                    <div className="pp-row-pick" onClick={revealPickList}>
                                      <Picker
                                        label={`Category for ${t.date}`}
                                        value={t.category ? String(t.category.id) : ""}
                                        options={rowCategoryOptions}
                                        placeholder="Category…"
                                        searchable
                                        onChange={(v) => Number(v) !== t.category?.id && editOne(t.id, { accountId: Number(v) })}
                                      />
                                    </div>
                                  ) : (
                                    t.category?.name || "Uncategorized"
                                  )}
                                </td>
                                <td className="num">{fmtCents(t.amount)}</td>
                                <td
                                  className="go"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenTransaction(t.id);
                                  }}
                                >
                                  ›
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                ) : (
                  <div className="pp-cats">
                    {byCategory.length === 0 ? (
                      <div className="pp-empty">No Activity</div>
                    ) : (
                      byCategory.map((c) => (
                        <div key={c.name} className="pp-cat-row">
                          <Tag01 width={18} height={18} />
                          <span>{c.name}</span>
                          <b>{fmtCents(c.total)}</b>
                          <small>
                            {c.n} {c.n === 1 ? "transaction" : "transactions"}
                          </small>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <aside className="pp-rail" ref={railRef} style={{ ["--pp-band" as any]: band }} aria-label={`${Kind} panel`}>
          {!railOpen ? (
            <nav className="pp-rail-nav" aria-label={`${Kind} sections`}>
              <button type="button" className="pp-rail-btn" data-tip="Expand sidebar" data-tip-side="left" aria-label="Expand sidebar" onClick={() => openRail()}>
                <DSvgMaximize01 size={24} />
              </button>
              {RAIL_TABS.map(({ key, Icon }) => (
                <button key={key} type="button" className="pp-rail-btn" data-tip={railLabel[key]} data-tip-side="left" aria-label={railLabel[key]} onClick={() => pickRailTab(key)}>
                  <Icon size={24} />
                </button>
              ))}
            </nav>
          ) : (
            <div className={`pp-panel ${editingIdentity ? "editing" : ""}`}>
              <div className="pp-panel-band" aria-hidden="true" />
              <div className="pp-panel-head">
                <div className="pp-panel-tabs" role="tablist">
                  {RAIL_TABS.map(({ key, Icon }) => (
                    <span key={key} className="pp-panel-tab-slot">
                      <button
                        type="button"
                        role="tab"
                        className={`pp-panel-tab ${rail === key ? "on" : ""}`}
                        aria-selected={rail === key}
                        aria-label={railLabel[key]}
                        data-tip={railLabel[key]}
                        onClick={() => pickRailTab(key)}
                      >
                        <Icon size={24} />
                      </button>
                    </span>
                  ))}
                </div>
                {!editingIdentity && (
                  <button type="button" className="pp-panel-collapse" aria-label="Collapse sidebar" data-tip="Collapse sidebar" onClick={closeRail}>
                    <DSvgMinimize01 size={16} />
                  </button>
                )}
              </div>
              <div className="pp-panel-scroll" onScroll={(e) => onScrollBand(e, railRef)}>
                <div className="pp-panel-body">
                  {rail === "profile" && (
                    <>
                      {editingIdentity && draft ? (
                        <IdentityForm kind={Kind} draft={draft} onDraft={setDraft} onSubmit={saveIdentity} />
                      ) : (
                        <div className="pp-rail-card who">
                          <i style={{ background: color }}>{initial}</i>
                          <span>
                            <em className="pp-type-tag">{typeLabel}</em>
                            <b>{name}</b>
                            {party?.email ? <small>{party.email}</small> : null}
                          </span>
                          <button type="button" className="pp-who-edit" aria-label={`Edit ${Kind} Identity`} onClick={startIdentity} disabled={!party}>
                            <DSvgEdit02 size={16} />
                          </button>
                        </div>
                      )}
                      {(["Contacts", "Addresses"] as const).map((t) => (
                        <div key={t} className="pp-rail-card">
                          <div className="pp-rail-card-head">
                            <span>
                              <b>{t}</b>
                              <small>
                                {Kind}'s {t === "Contacts" ? "contact" : "address"} details
                              </small>
                            </span>
                            <button type="button" className="pp-pill grey small" onClick={onEditParty}>
                              <Plus width={16} height={16} />
                              {t === "Contacts" ? "Add Contact" : "Add Address"}
                            </button>
                          </div>
                          <div className="pp-rail-empty">{t === "Contacts" ? "No contacts" : "No addresses"}</div>
                        </div>
                      ))}
                    </>
                  )}
                  {rail === "financial" && (
                    <>
                      <div className="pp-rail-card">
                        <div className="pp-rail-card-head">
                          <span>
                            <b>Payment Destination</b>
                            <small>{Kind}'s payment and banking details</small>
                          </span>
                        </div>
                        <div className="pp-rail-empty">No payment details</div>
                      </div>
                      <div className="pp-rail-card">
                        <div className="pp-rail-card-head">
                          <span>
                            <b>Tax Identity</b>
                          </span>
                        </div>
                        <div className="pp-rail-note">
                          No tax identity recorded for this {Kind.toLowerCase()}.
                        </div>
                      </div>
                    </>
                  )}
                  {rail === "comments" && (
                    <div className="pp-rail-card">
                      <div className="pp-rail-empty">
                        Comments on {name}
                        <button type="button" className="pp-x" aria-label="Back to profile" onClick={() => pickRailTab("profile")}>
                          <XClose width={16} height={16} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {editingIdentity && (
                <div className="pp-panel-foot">
                  <button type="button" className="pp-foot-cancel" onClick={cancelIdentity} disabled={savingIdentity}>
                    Cancel
                  </button>
                  <button type="button" className="pp-foot-save" onClick={saveIdentity} disabled={savingIdentity || !draft?.name.trim()}>
                    Save
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

/** Kira' "Customer Identity" form: logo and Type in a grey box with the name, then Email, Legal Name, Description,
 * Website and Account Number. Saved by the panel's Save. */
function IdentityForm({ kind, draft, onDraft, onSubmit }: { kind: string; draft: IdentityDraft; onDraft: (d: IdentityDraft) => void; onSubmit: () => void }) {
  const set = (k: keyof IdentityDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onDraft({ ...draft, [k]: e.target.value });
  const individual = draft.party_type === "individual";
  const id = (k: string) => `pp-id-${k}`;
  return (
    <form
      className="pp-rail-card pp-identity"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2>{kind} Identity</h2>
      <div className="pp-id-box">
        <div className="pp-id-top">
          <div className="pp-id-logo" aria-label={`${kind} logo`}>
            <Image01 width={24} height={24} />
            <span className="pp-id-upload" aria-hidden="true">
              <Upload01 width={16} height={16} />
            </span>
          </div>
          <div className="pp-id-field grow">
            <label className="pp-id-label" htmlFor={id("type")}>
              Type <span className="pp-req">*</span>
            </label>
            <TypeSelect id={id("type")} value={individual ? "individual" : "business"} onChange={(v) => onDraft({ ...draft, party_type: v })} />
          </div>
        </div>
        <div className="pp-id-field">
          <label className="pp-id-label" htmlFor={id("name")}>
            {individual ? "Name" : "Business Name"} <span className="pp-req">*</span>
          </label>
          <input id={id("name")} className="pp-id-input" value={draft.name} maxLength={160} onChange={set("name")} />
        </div>
      </div>
      <div className="pp-id-field">
        <label className="pp-id-label" htmlFor={id("email")}>
          Email
        </label>
        <input id={id("email")} type="email" className="pp-id-input" value={draft.email} maxLength={160} onChange={set("email")} />
      </div>
      <div className="pp-id-field">
        <label className="pp-id-label" htmlFor={id("legal")}>
          Legal Name
        </label>
        <input id={id("legal")} className="pp-id-input" value={draft.legal_name} maxLength={160} onChange={set("legal_name")} />
      </div>
      <div className="pp-id-field">
        <label className="pp-id-label" htmlFor={id("desc")}>
          Description
        </label>
        <textarea id={id("desc")} className="pp-id-input pp-id-area" value={draft.description} maxLength={4000} onChange={set("description")} />
      </div>
      <div className="pp-id-field">
        <label className="pp-id-label" htmlFor={id("web")}>
          Website
        </label>
        <input id={id("web")} className="pp-id-input" value={draft.website} maxLength={300} onChange={set("website")} />
      </div>
      <div className="pp-id-field">
        <label className="pp-id-label" htmlFor={id("acct")}>
          Account Number
        </label>
        <input id={id("acct")} className="pp-id-input" value={draft.account_number} maxLength={80} onChange={set("account_number")} />
      </div>
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  );
}

const TYPE_OPTIONS = [
  { value: "business", label: "Business", Icon: Building07 },
  { value: "individual", label: "Individual", Icon: User01 },
] as const;

function TypeSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(open, [ref], () => setOpen(false));
  const current = TYPE_OPTIONS.find((o) => o.value === value) || TYPE_OPTIONS[0];
  return (
    <div className="pp-type" ref={ref}>
      <button
        id={id}
        type="button"
        className="pp-id-input pp-type-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open || undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <current.Icon width={20} height={20} />
        <span>{current.label}</span>
        <ChevronDown width={18} height={18} className={`pp-type-caret ${open ? "up" : ""}`} />
      </button>
      {open && (
        <div className="pp-type-list" role="listbox" aria-label="Type">
          {TYPE_OPTIONS.map((o) => (
            <div
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`pp-type-opt ${o.value === value ? "on" : ""}`}
              tabIndex={0}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChange(o.value);
                  setOpen(false);
                }
              }}
            >
              <o.Icon width={20} height={20} />
              <span>{o.label}</span>
              {o.value === value && <Check width={16} height={16} className="pp-type-check" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default PartyPage;
