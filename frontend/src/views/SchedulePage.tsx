import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Calendar, DotsVertical, Package, Pencil01, Plus, Trash01, CoinsHand, CalendarCheck01 } from "@untitled-ui/icons-react";
import { DSvgClock, DSvgMessageSquare02, DSvgMinimize01 } from "../components/KiraPageIcons";
import { api, fmtCurrency } from "../api";
import { HomeButton, pairClass } from "../components/HomeButton";
import { ThreadPanel } from "../components/Threads";
import { getTransaction } from "../graphql/books";
import { CategoryAccount, Picker, PickOption } from "./CategoriesView";
import { CategoryGlyph, cents, PartyMark } from "./SchedulesView";
import { glyphFor } from "./CategoriesView";
import { Logo, PartyChart } from "./TransactionPage";
import "../reconciliations.css";
import "../transactionPage.css";
import "./schedules.css";

/** Kira' schedule page (/schedules/<id>) and its draft (/schedules/new?…, "Cancel / Finalize & Close", DRAFT behind). */

interface Form {
  kind: "fixed_asset" | "prepaid_expense";
  specialization: string;
  name: string;
  number: number | null;
  transaction_id: number | null;
  party_id: number | null;
  asset_account_id: number | null;
  expense_account_id: number | null;
  contra_account_id: number | null;
  amount: number;
  purchased_on: string;
  start_date: string;
  months: number;
  salvage: number;
  existing_depreciation: number;
  cutover_date: string | null;
  disposed_on: string | null;
  proceeds: number;
  gain_loss_account_id: number | null;
  cash_account_id: number | null;
  notes: Record<string, string>;
}
interface Detail extends Form {
  id: number | null;
  kind_label: string;
  party: { id: number; name: string; kind?: string; color?: string } | null;
  transaction: { id: number; date: string; description: string; raw_description: string; amount: number; party: any; category: CategoryAccount | null } | null;
  asset_account: CategoryAccount | null;
  expense_account: CategoryAccount | null;
  remaining: number;
  months_left: number;
  end: string;
  series: { date: string; balance: number }[];
  entries: { date: string; memo: string; kind: string; amount: number; account: CategoryAccount | null; party: any }[];
  events: { key: string; title: string; date: string; text: string; note: string }[];
  activity: { at: string; by: string; what: string }[];
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (iso: string) => `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const BAND = { fixed_asset: "#2c9d80", prepaid_expense: "#2490ce" };
const today = () => new Date().toISOString().slice(0, 10);

const formOf = (d: Detail | Form): Form => ({
  kind: d.kind,
  specialization: d.specialization,
  name: d.name,
  number: d.number ?? null,
  transaction_id: d.transaction_id ?? (d as Detail).transaction?.id ?? null,
  party_id: d.party_id ?? (d as Detail).party?.id ?? null,
  asset_account_id: d.asset_account_id ?? (d as Detail).asset_account?.id ?? null,
  expense_account_id: d.expense_account_id ?? (d as Detail).expense_account?.id ?? null,
  contra_account_id: d.contra_account_id ?? (d as any).contra_account?.id ?? null,
  amount: d.amount,
  purchased_on: d.purchased_on,
  start_date: (d as any).start_date || (d as any).start,
  months: d.months,
  salvage: d.salvage || 0,
  existing_depreciation: d.existing_depreciation || 0,
  cutover_date: d.cutover_date || null,
  disposed_on: d.disposed_on || null,
  proceeds: d.proceeds || 0,
  gain_loss_account_id: d.gain_loss_account_id ?? (d as any).gain_loss_account?.id ?? null,
  cash_account_id: d.cash_account_id ?? (d as any).cash_account?.id ?? null,
  notes: d.notes || {},
});

const TYPE_LABEL: Record<string, string> = { asset: "Assets", liability: "Liabilities", equity: "Equity", revenue: "Revenue", expense: "Expenses" };

/** Kira's category picker (searchable, icons, grouped by type and indented under parents), as the transaction page has. */
export const CategorySelect: React.FC<{
  accounts: CategoryAccount[];
  value: number | null;
  onChange: (id: number | null) => void;
  types?: string[];
  label: string;
  disabled?: boolean;
}> = ({ accounts, value, onChange, types, label, disabled }) => {
  const options = useMemo(() => {
    const shown = accounts.filter((a) => a.active !== false && (!types || types.includes(a.type)));
    const ids = new Set(shown.map((a) => a.id));
    const kids = new Map<number | null, CategoryAccount[]>();
    for (const a of shown) {
      const parent = a.parent_id && ids.has(a.parent_id) ? a.parent_id : null;
      kids.set(parent, [...(kids.get(parent) || []), a]);
    }
    const out: PickOption[] = [];
    for (const t of ["asset", "liability", "equity", "revenue", "expense"]) {
      const roots = (kids.get(null) || []).filter((a) => a.type === t).sort((x, y) => (x.code || "").localeCompare(y.code || ""));
      if (!roots.length) continue;
      out.push({ value: `h:${t}`, label: TYPE_LABEL[t], header: true });
      const walk = (a: CategoryAccount, depth: number) => {
        out.push({ value: String(a.id), label: a.name, sub: a.code || undefined, icon: <CategoryGlyph account={a} size={24} glyph={16} />, depth });
        (kids.get(a.id) || []).sort((x, y) => (x.code || "").localeCompare(y.code || "")).forEach((c) => walk(c, depth + 1));
      };
      roots.forEach((r) => walk(r, 0));
    }
    return out;
  }, [accounts, types]);
  return (
    <span className={`sp-pick ${disabled ? "disabled" : ""}`}>
      <Picker value={value ? String(value) : ""} options={options} placeholder="Select category…" label={label} searchable disabled={disabled} onChange={(v) => onChange(v ? Number(v) : null)} />
    </span>
  );
};

/** Kira' Schedule Details chart (SchedulesDetails chunk: height 200, step curve, the line-stroke gradient #22D6E4 →
 *  #71f5bb 3px, the area under it the same at .4; after today the line is dashed (4) and the area hatched with white
 *  3px stripes on an 8px pattern; a dot (r5) on today's point fades in .25s after .55s; y ticks are d3's ticks(5) over
 *  [0, top] (the line may rise above the top tick), labels 10/500; x labels 10/800 on every k-th point ('25 …).
 *  Hovering follows the pointer with a dashed #98A4BF (2,2) line and reports the point to the header. */
const GRAD_A = "#22D6E4";
const GRAD_B = "#71F5BB";
const mix = (t: number) => {
  const a = [0x22, 0xd6, 0xe4],
    b = [0x71, 0xf5, 0xbb];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(Math.max(t, 0), 1))).join(", ")})`;
};
const niceTicks = (top: number) => {
  // d3.ticks(0, top, 5)
  const raw = top / 5;
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const err = raw / pow;
  const step = (err >= Math.sqrt(50) ? 10 : err >= Math.sqrt(10) ? 5 : err >= Math.sqrt(2) ? 2 : 1) * pow;
  const out: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
};

const ScheduleChart: React.FC<{ series: Detail["series"]; asOf: string; onHover: (p: { date: string; balance: number } | null) => void }> = ({ series, asOf, onHover }) => {
  // Drawn at the box's own width so the 10px labels stay 10px.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.max(240, Math.floor(e.contentRect.width));
      setW((old) => (Math.abs(old - w) > 1 ? w : old));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="sp-chart-box">
      {W > 0 && <ChartSvg series={series} asOf={asOf} W={W} onHover={onHover} />}
    </div>
  );
};

const ChartSvg: React.FC<{ series: Detail["series"]; asOf: string; W: number; onHover: (p: { date: string; balance: number } | null) => void }> = ({ series, asOf, W, onHover }) => {
  const [hover, setHover] = useState<number | null>(null);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const H = 200,
    T = 12,
    B = 22,
    R = 6;
  if (series.length < 2) return <div className="sp-chart-empty">No Activity</div>;
  const top = Math.max(...series.map((p) => p.balance), 1);
  const ticks = niceTicks(top);
  const label = (v: number) => fmtCurrency(v).replace(/\.00$/, "");
  const L = 12 + Math.max(...ticks.map((v) => label(v).length)) * 5.6;
  const n = series.length;
  const X = (i: number) => L + 10 + (i / (n - 1)) * (W - L - 10 - R);
  const Y = (v: number) => T + (1 - v / top) * (H - T - B);
  let line = `M${X(0)},${Y(series[0].balance)}`;
  for (let i = 1; i < n; i++) line += ` H${X(i)} V${Y(series[i].balance)}`;
  const area = `${line} V${Y(0)} H${X(0)} Z`;
  let now = -1;
  series.forEach((p, i) => {
    if (p.date <= asOf) now = i;
  });
  const cut = now < 0 ? X(0) : X(now);
  const plotW = W - L - 10 - R;
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 55))));
  const longRange = n > 24;
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const xLabel = (iso: string) => (longRange ? `'${iso.slice(2, 4)}` : MON[Number(iso.slice(5, 7)) - 1]);
  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const x = clientX - r.left;
    const i = Math.round(((x - L - 10) / Math.max(plotW, 1)) * (n - 1));
    return Math.min(Math.max(i, 0), n - 1);
  };
  const dotAt = hover ?? (now >= 0 ? now : null);
  return (
    <svg
      className="sp-chart"
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Balance left on the schedule over time"
      onMouseMove={(e) => {
        const i = pick(e.clientX, e.currentTarget);
        if (i !== hover) {
          setHover(i);
          onHover(series[i]);
        }
      }}
      onMouseLeave={() => {
        setHover(null);
        onHover(null);
      }}
    >
      <defs>
        <linearGradient id={`sp-stroke-${uid}`} x1={L + 10} x2={W - R} y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={GRAD_A} />
          <stop offset="100%" stopColor={GRAD_B} />
        </linearGradient>
        <linearGradient id={`sp-cover-${uid}`} x1={L + 10} x2={W - R} y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={GRAD_A} stopOpacity="0.4" />
          <stop offset="100%" stopColor={GRAD_B} stopOpacity="0.4" />
        </linearGradient>
        <pattern id={`sp-lines-${uid}`} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M 0,8 l 8,-8 M -2,2 l 4,-4 M 6,10 l 4,-4" stroke="#fff" strokeWidth="3" strokeLinecap="square" />
        </pattern>
        <clipPath id={`sp-past-${uid}`}>
          <rect x="0" y="0" width={cut} height={H} />
        </clipPath>
        <clipPath id={`sp-future-${uid}`}>
          <rect x={cut} y="0" width={W} height={H} />
        </clipPath>
        <clipPath id={`sp-reveal-${uid}`}>
          <rect x="0" y="0" width={W} height={H}>
            <animate attributeName="width" from="0" to={W} dur="0.55s" fill="freeze" />
          </rect>
        </clipPath>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={Math.round(Y(v)) + 0.5} y2={Math.round(Y(v)) + 0.5} className="sp-grid" />
          <text x={L - 6} y={Y(v) + 3.5} textAnchor="end" className="sp-axis">
            {label(v)}
          </text>
        </g>
      ))}
      <g clipPath={`url(#sp-reveal-${uid})`}>
        <path d={area} fill={`url(#sp-cover-${uid})`} />
        <path d={area} fill={`url(#sp-lines-${uid})`} clipPath={`url(#sp-future-${uid})`} />
        <path d={line} fill="none" stroke={`url(#sp-stroke-${uid})`} strokeWidth="3" strokeLinecap="round" clipPath={`url(#sp-past-${uid})`} />
        <path d={line} fill="none" stroke={`url(#sp-stroke-${uid})`} strokeWidth="3" strokeLinecap="round" strokeDasharray="4" clipPath={`url(#sp-future-${uid})`} />
      </g>
      {series.map((p, i) =>
        i % step === 0 ? (
          <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className="sp-axis bold">
            {xLabel(p.date)}
          </text>
        ) : null
      )}
      {hover !== null && <line x1={X(hover)} x2={X(hover)} y1={T - 4} y2={Y(0)} stroke="#98A4BF" strokeDasharray="2 2" />}
      {dotAt !== null && (
        <circle key={hover === null ? "now" : "hover"} className={hover === null ? "sp-dot" : ""} cx={X(dotAt)} cy={Y(series[dotAt].balance)} r="5" fill={mix((X(dotAt) - L - 10) / Math.max(plotW, 1))} />
      )}
    </svg>
  );
};

/** Kira' SvgFile02 (the schedule sidebar's Details tab). */
const SvgFile02: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 11H8m2 4H8m8-8H8m12-.2v10.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 22 16.88 22 15.2 22H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 19.72 4 18.88 4 17.2V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8" />
  </svg>
);

/** A category's own icon, plain (Kira' rows and the details header show the glyph without its coloured tile). */
const CatIcon: React.FC<{ account: CategoryAccount | null; size: number }> = ({ account, size }) => {
  if (!account) return null;
  const G = glyphFor({ description: "", ...account } as CategoryAccount);
  return <G width={size} height={size} className="sp-cat-icon" />;
};

type EventKey = "purchased" | "service" | "disposed";

/** Kira' Edit Event / New Event dialog. */
const EventDialog: React.FC<{
  which: EventKey;
  form: Form;
  accounts: CategoryAccount[];
  isNew: boolean;
  onCancel: () => void;
  onSave: (next: Form) => void;
}> = ({ which, form, accounts, isNew, onCancel, onSave }) => {
  const [f, setF] = useState<Form>(() =>
    which === "disposed" && !form.disposed_on ? { ...form, disposed_on: today(), proceeds: 0 } : form
  );
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  const fixed = f.kind === "fixed_asset";
  const title = which === "purchased" ? "Purchased" : which === "service" ? (fixed ? "Placed Into Service" : "Activated") : "Disposed";
  const end = (() => {
    const d = new Date(`${f.start_date}T00:00:00`);
    d.setMonth(d.getMonth() + Number(f.months || 0));
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  })();
  return createPortal(
    <div className="ns-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ns-modal sp-event-modal" role="dialog" aria-modal="true" aria-label={isNew ? "New Event" : "Edit Event"}>
        <div className="ns-head">
          <CalendarCheck01 width={22} height={22} />
          <span>
            <b>{isNew ? "New Event" : "Edit Event"}</b>
            {isNew && <small>Events capture the economic milestones and accounting details of a schedule.</small>}
          </span>
        </div>
        <div className="ns-body">
          <div className="ns-box sp-form">
            <b className="ns-box-title">{title}</b>
            <div className="sp-grid2">
              {which === "purchased" && (
                <>
                  <label className="sp-field">
                    <span>Purchase Date</span>
                    <input type="date" value={f.purchased_on} onChange={(e) => set({ purchased_on: e.target.value })} />
                  </label>
                  <label className="sp-field">
                    <span>Amount</span>
                    <input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => set({ amount: Number(e.target.value) })} />
                  </label>
                  <div className="sp-field wide">
                    <span>{fixed ? "Asset Category" : "Prepaid Category"}</span>
                    <CategorySelect accounts={accounts} types={["asset"]} label={fixed ? "Asset Category" : "Prepaid Category"} value={f.asset_account_id} onChange={(id) => set({ asset_account_id: id, ...(fixed ? {} : { contra_account_id: id }) })} />
                  </div>
                </>
              )}
              {which === "service" && (
                <>
                  <label className="sp-field">
                    <span>Start Date</span>
                    <input type="date" value={f.start_date} min={f.purchased_on} onChange={(e) => set({ start_date: e.target.value })} />
                  </label>
                  <label className="sp-field">
                    <span>Amount</span>
                    <input type="number" value={f.amount} readOnly />
                  </label>
                  {fixed && (
                    <div className="sp-field wide">
                      <label className="sp-check">
                        <input
                          type="checkbox"
                          checked={Boolean(f.cutover_date)}
                          onChange={(e) =>
                            set(e.target.checked ? { cutover_date: f.cutover_date || today(), existing_depreciation: f.existing_depreciation || 0 } : { cutover_date: null, existing_depreciation: 0 })
                          }
                        />
                        <span>
                          Has Existing Depreciation <i>(Optional)</i>
                        </span>
                      </label>
                    </div>
                  )}
                  {fixed && f.cutover_date && (
                    <>
                      <label className="sp-field">
                        <span>Existing Depreciation</span>
                        <input type="number" min="0" step="0.01" value={f.existing_depreciation} onChange={(e) => set({ existing_depreciation: Number(e.target.value) })} />
                      </label>
                      <label className="sp-field">
                        <span>Depreciated Through</span>
                        <input type="date" value={f.cutover_date} min={f.start_date} onChange={(e) => set({ cutover_date: e.target.value })} />
                      </label>
                    </>
                  )}
                  <label className="sp-field">
                    <span>{fixed ? "Depreciation Formula" : "Recognition Method"}</span>
                    <select value="straight_line" disabled>
                      <option value="straight_line">Straight Line</option>
                    </select>
                  </label>
                  <label className="sp-field">
                    <span>Length</span>
                    <span className="sp-months">
                      <input type="number" min="1" max="600" value={f.months} onChange={(e) => set({ months: Math.max(1, Number(e.target.value) || 1) })} />
                      <i>months · ends {longDate(end)}</i>
                    </span>
                  </label>
                  <div className="sp-field">
                    <span>{fixed ? "Depreciation Expense Category" : "Expense Category"}</span>
                    <CategorySelect accounts={accounts} label="Expense Category" value={f.expense_account_id} onChange={(id) => set({ expense_account_id: id })} />
                  </div>
                  {fixed && (
                    <div className="sp-field">
                      <span>Accumulated Depreciation Category</span>
                      <CategorySelect accounts={accounts} types={["asset"]} label="Accumulated Depreciation Category" value={f.contra_account_id} onChange={(id) => set({ contra_account_id: id })} />
                    </div>
                  )}
                  {fixed && (
                    <label className="sp-field">
                      <span>Salvage Value</span>
                      <input type="number" min="0" step="0.01" value={f.salvage} onChange={(e) => set({ salvage: Number(e.target.value) })} />
                    </label>
                  )}
                </>
              )}
              {which === "disposed" && (
                <>
                  <label className="sp-field">
                    <span>Start Date</span>
                    <input type="date" value={f.disposed_on || ""} min={f.start_date} onChange={(e) => set({ disposed_on: e.target.value })} />
                  </label>
                  <label className="sp-field">
                    <span>Proceeds Amount</span>
                    <input type="number" min="0" step="0.01" value={f.proceeds} onChange={(e) => set({ proceeds: Number(e.target.value) })} />
                  </label>
                  <div className="sp-field">
                    <span>Gain/Loss Category</span>
                    <CategorySelect accounts={accounts} label="Gain/Loss Category" value={f.gain_loss_account_id} onChange={(id) => set({ gain_loss_account_id: id })} />
                  </div>
                  <div className="sp-field">
                    <span>Cash Category</span>
                    <CategorySelect accounts={accounts} types={["asset", "liability"]} label="Cash Category" value={f.cash_account_id} onChange={(id) => set({ cash_account_id: id })} />
                  </div>
                </>
              )}
              <label className="sp-field wide">
                <span>Add Note</span>
                <textarea rows={3} value={f.notes[which] || ""} placeholder="Add Note" onChange={(e) => set({ notes: { ...f.notes, [which]: e.target.value } })} />
              </label>
            </div>
          </div>
        </div>
        <div className="ns-foot">
          <button type="button" className="ns-cancel" onClick={onCancel}>
            Cancel
          </button>
          <span />
          <button type="button" className="ns-create" onClick={() => onSave(f)}>
            {isNew ? "Create" : "Save"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

/** Kira' SvgTagDollar (the Purchased event). */
const TagDollar: React.FC<{ width?: number; height?: number }> = ({ width = 20, height = 20 }) => (
  <svg width={width} height={height} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17.5 6.5h.01M14 9h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V8m0 7h-2m2 0v1m9.757-10.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.72l-7.668 7.669c-1.189 1.188-1.783 1.782-2.468 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108M18 6.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" />
  </svg>
);
// Kira: Purchased = SvgTagDollar, Placed Into Service / Activated = SvgCalendar (teal #00A69C, 1.5 stroke, 20px).
const EVENT_ICON: Record<string, React.FC<{ width?: number; height?: number }>> = { purchased: TagDollar, service: Calendar, disposed: CoinsHand };

export const SchedulePage: React.FC<{
  target: "new" | number;
  draft?: { transaction?: number; kind: string; specialization: string };
  accounts: CategoryAccount[];
  backLabel: string;
  onBack: () => void;
  onHome?: () => void;
  onSaved: (id: number, message: string) => void;
  onDeleted: (message: string) => void;
  onOpenTransaction: (id: number) => void;
  onError: (m: string) => void;
}> = ({ target, draft, accounts, backLabel, onBack, onHome, onSaved, onDeleted, onOpenTransaction, onError }) => {
  const isDraft = target === "new";
  const [saved, setSaved] = useState<Detail | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [shown, setShown] = useState<Detail | null>(null);
  const [editing, setEditing] = useState(isDraft);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"insights" | "comments" | "history">("insights");
  const [panelOpen, setPanelOpen] = useState(true);
  const [eventEdit, setEventEdit] = useState<{ which: EventKey; isNew: boolean } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [txnInfo, setTxnInfo] = useState<any>(null);
  const [chartHover, setChartHover] = useState<{ date: string; balance: number } | null>(null);
  const errRef = useRef(onError);
  errRef.current = onError;
  const fail = (e: unknown, m: string) => errRef.current(e instanceof Error ? e.message : m);

  // Load the schedule, or the defaults for a new one.
  useEffect(() => {
    if (isDraft) {
      if (!draft) return;
      const qs = new URLSearchParams({ kind: draft.kind, specialization: draft.specialization, ...(draft.transaction ? { transaction_id: String(draft.transaction) } : {}) });
      api<Form>(`/api/schedules/defaults?${qs}`).then((f) => setForm(formOf(f)), (e) => fail(e, "Couldn't start the schedule."));
    } else {
      api<Detail>(`/api/schedules/${target}`).then(
        (d) => {
          setSaved(d);
          setShown(d);
          setForm(formOf(d));
        },
        (e) => fail(e, "Couldn't open the schedule.")
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, draft?.transaction, draft?.kind, draft?.specialization]);

  // A draft (or an edit) shows what it would post as it changes.
  const dirty = useMemo(() => Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(formOf(saved))), [form, saved]);
  useEffect(() => {
    if (!form || (!isDraft && !dirty)) {
      if (!isDraft && saved) setShown(saved);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      api<Detail>("/api/schedules/preview", { method: "POST", body: JSON.stringify(form) }).then(
        (d) => live && setShown({ ...d, id: saved?.id ?? null, number: saved?.number ?? null, activity: saved?.activity || [] }),
        (e) => live && fail(e, "Couldn't work out the schedule.")
      );
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, dirty]);

  const txnId = shown?.transaction?.id;
  useEffect(() => {
    if (!txnId) return;
    getTransaction(txnId).then(setTxnInfo, () => setTxnInfo(null));
  }, [txnId]);

  const set = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));
  const finalize = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const d = await api<Detail>("/api/schedules", { method: "POST", body: JSON.stringify(form) });
      onSaved(d.id!, `Schedule #${d.number} created`);
    } catch (e) {
      fail(e, "Couldn't create the schedule.");
    } finally {
      setBusy(false);
    }
  };
  const save = async (next?: Form) => {
    const body = next || form;
    if (!body || !saved?.id) return;
    setBusy(true);
    try {
      const d = await api<Detail>(`/api/schedules/${saved.id}`, { method: "PUT", body: JSON.stringify(body) });
      setSaved(d);
      setShown(d);
      setForm(formOf(d));
      if (!next) setEditing(false);
    } catch (e) {
      fail(e, "Couldn't save the schedule.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!saved?.id) return;
    setBusy(true);
    try {
      await api(`/api/schedules/${saved.id}`, { method: "DELETE" });
      onDeleted(`Schedule #${saved.number} deleted`);
    } catch (e) {
      fail(e, "Couldn't delete the schedule.");
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  if (!form || !shown) {
    return (
      <div className={`sp-page ${isDraft ? "draft" : ""}`}>
        <div className="rc-topbar tx-topbar" />
        <div className="sp-loading">{isDraft ? "Building the draft…" : "Loading…"}</div>
      </div>
    );
  }
  const band = shown.party?.color || BAND[form.kind];
  const fixed = form.kind === "fixed_asset";
  const asOf = today();
  const txn = shown.transaction;
  const periodic = shown.entries.filter((e) => e.kind === "periodic");
  const canEdit = isDraft || editing;
  const applyEvent = (next: Form) => {
    setEventEdit(null);
    if (isDraft || editing) setForm(next);
    else void save(next);
  };
  // Kira' schedule sidebar: Details (SvgFile02), Comments (not on a draft), Activity.
  const tabs: { id: "insights" | "comments" | "history"; title: string; Icon: React.FC<{ size?: number }> }[] = [
    { id: "insights", title: "Details", Icon: SvgFile02 },
    ...(isDraft ? [] : [{ id: "comments" as const, title: "Comments", Icon: DSvgMessageSquare02 }]),
    { id: "history", title: "Activity", Icon: DSvgClock },
  ];
  // The point at today (Kira: the last point that has started), or the one hovered.
  const nowPoint = [...shown.series].reverse().find((p) => p.date <= asOf) || shown.series[0];
  const headPoint = chartHover || nowPoint;

  return (
    <div className={`sp-page ${isDraft ? "draft" : editing ? "editing" : ""}`}>
      <div className="rc-topbar tx-topbar">
        <div className="rc-topbar-side">
          {!isDraft && (
            <div className={pairClass(backLabel, onHome)}>
              <button type="button" className="cm-back" onClick={onBack}>
                <ArrowLeft width={20} height={20} /> {backLabel}
              </button>
              <HomeButton backLabel={backLabel} onHome={onHome} />
            </div>
          )}
        </div>
        {!isDraft && (
          <div className="rc-seg">
            <button type="button" className={!editing ? "active" : ""} onClick={() => (setEditing(false), saved && setForm(formOf(saved)))}>
              View
            </button>
            <button type="button" className={editing ? "active" : ""} onClick={() => setEditing(true)}>
              <Pencil01 width={15} height={15} /> Edit
            </button>
          </div>
        )}
        <div className="rc-topbar-side right">
          {isDraft ? (
            <>
              <button type="button" className="rc-pill white" onClick={() => setConfirmDiscard(true)}>
                Cancel
              </button>
              <button type="button" className="rc-pill teal" disabled={busy} onClick={finalize}>
                Finalize & Close
              </button>
            </>
          ) : (
            <>
              <button type="button" className="tx-tool" title="Delete schedule…" aria-label="Delete schedule" onClick={() => setConfirmDelete(true)}>
                <Trash01 width={17} height={17} />
              </button>
              {editing && dirty && (
                <>
                  <button type="button" className="rc-pill white" onClick={() => (saved && setForm(formOf(saved)), setEditing(false))}>
                    Cancel
                  </button>
                  <button type="button" className="rc-pill teal" disabled={busy} onClick={() => save()}>
                    Save & Close
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className={`tx-grid sp-grid-frame ${panelOpen ? "" : "no-panel"}`}>
        {/* Kira keeps an 88px document column on the left (Add Document); Kira doesn't attach files to schedules. */}
        <aside className="tx-doc-rail sp-doc-rail" aria-hidden="true">
          {/* Kira' draft watermark: "DRAFT" up the left of the card (its right edge 8px over the card, 32px from the
              top and bottom, blended with mix-blend-mode overlay). */}
          {isDraft && (
            <div className="sp-wm-wrap">
              <div className="sp-watermark">DRAFT</div>
            </div>
          )}
        </aside>
        <section className="tx-card sp-card">
          <div className="tx-band sp-band" style={{ background: band }}>
            <Logo name={shown.party?.name || form.name} color={band} />
            <div className="sp-band-fields">
              <label className="sp-band-name">
                <small>{shown.kind_label}</small>
                <input value={form.name} aria-label="Schedule name" readOnly={!canEdit} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label className="sp-band-no">
                <small>Schedule No.</small>
                <input
                  value={form.number ?? ""}
                  aria-label="Schedule No."
                  readOnly={!canEdit || isDraft}
                  inputMode="numeric"
                  onChange={(e) => set({ number: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || null : null })}
                />
              </label>
            </div>
          </div>
          <div className="sp-section first">
            <h4 className="sp-h">Purchase Transaction</h4>
            <div className="sp-purchase">
              {txn ? (
                <>
                  <span className="sp-date">
                    <b>
                      {SHORT[Number(txn.date.slice(5, 7)) - 1]} {txn.date.slice(8, 10)}
                    </b>
                    <small>{txn.date.slice(0, 4)}</small>
                  </span>
                  <PartyMark name={txn.party?.name || txn.description} color={txn.party?.color} size={25} />
                  <button type="button" className="sp-purchase-who" onClick={() => !isDraft && onOpenTransaction(txn.id)}>
                    {txn.party?.name || txn.description}
                  </button>
                </>
              ) : (
                <span className="sp-purchase-who">No purchase transaction</span>
              )}
              {canEdit ? (
                <CategorySelect accounts={accounts} types={["asset"]} label="Category" value={form.asset_account_id} onChange={(id) => set({ asset_account_id: id, ...(fixed ? {} : { contra_account_id: id }) })} />
              ) : (
                <span className="sp-purchase-cat">
                  <CatIcon account={shown.asset_account} size={14} />
                  <span>{shown.asset_account?.name}</span>
                </span>
              )}
              <b className="sp-purchase-amt">{cents(form.amount)}</b>
            </div>
          </div>

          <div className="sp-section">
            <h4 className="sp-h">Schedule Details</h4>
            <div className="sp-panel">
              <div className="sp-details-head">
                <span>
                  <CatIcon account={shown.asset_account} size={16} />
                  <b>{shown.asset_account?.name}</b>
                </span>
                <span className="right">
                  <b>{headPoint ? fmtCurrency(headPoint.balance) : ""}</b>
                  <small>
                    {chartHover
                      ? `${SHORT[Number(chartHover.date.slice(5, 7)) - 1]} ${Number(chartHover.date.slice(8, 10))}, ${chartHover.date.slice(0, 4)}`
                      : shown.months_left > 0
                        ? `${shown.months_left} ${shown.months_left === 1 ? "month" : "months"}`
                        : "Completed"}
                  </small>
                </span>
              </div>
              <ScheduleChart series={shown.series} asOf={asOf} onHover={setChartHover} />
            </div>
          </div>

          <div className="sp-section">
            <div className="sp-h-row">
              <h4 className="sp-h">Schedule Events</h4>
              {/* Kira: only while editing (or drafting); disabled once every event is on the schedule. */}
              {canEdit && fixed && (
                <button
                  type="button"
                  className="sp-new-event"
                  disabled={Boolean(form.disposed_on)}
                  title={form.disposed_on ? "All events have already been added to this schedule" : undefined}
                  onClick={() => setEventEdit({ which: "disposed", isNew: true })}
                >
                  <Plus width={18} height={18} /> New Event
                </button>
              )}
            </div>
            <div className="sp-events">
              {shown.events.map((ev) => {
                const Icon = EVENT_ICON[ev.key] || Package;
                return (
                  <div key={ev.key} className="sp-event">
                    <span className="sp-event-icon">
                      <Icon width={18} height={18} />
                    </span>
                    <span className="sp-event-body">
                      <b>{ev.title}</b>
                      <small>{longDate(ev.date)}</small>
                      <p>{ev.text}</p>
                      {ev.note && <p className="note">{ev.note}</p>}
                    </span>
                    {canEdit && <span className="sp-event-more">
                      <button type="button" aria-label={`${ev.title} actions`} aria-expanded={menu === ev.key} onClick={() => setMenu((m) => (m === ev.key ? null : ev.key))}>
                        <DotsVertical width={16} height={16} />
                      </button>
                      {menu === ev.key && (
                        <span className="sp-menu" role="menu">
                          <button type="button" role="menuitem" onClick={() => (setMenu(null), setEventEdit({ which: ev.key as EventKey, isNew: false }))}>
                            Edit…
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="danger"
                            disabled={ev.key !== "disposed"}
                            onClick={() => (setMenu(null), applyEvent({ ...form, disposed_on: null, proceeds: 0, gain_loss_account_id: null, cash_account_id: null }))}
                          >
                            Delete…
                          </button>
                        </span>
                      )}
                    </span>}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="sp-section">
            <div className="sp-h-row">
              <h4 className="sp-h">Scheduled Transactions</h4>
              <small className="sp-count">
                {shown.entries.length} Journal {shown.entries.length === 1 ? "Entry" : "Entries"}
              </small>
            </div>
            <div className="sp-panel sp-entries">
              {shown.entries.map((e, i) => (
                <div key={`${e.date}-${i}`} className={`sp-entry ${e.date <= asOf ? "past" : ""}`}>
                  <span className="sp-date">
                    <b>
                      {SHORT[Number(e.date.slice(5, 7)) - 1]} {e.date.slice(8, 10)}
                    </b>
                    <small>{e.date.slice(0, 4)}</small>
                  </span>
                  <PartyMark name={e.party?.name || "No Party"} color={e.party?.color} size={25} />
                  <b className="sp-entry-who">{e.party?.name ?? "No Party"}</b>
                  <span className="sp-entry-cat">
                    <CatIcon account={e.account} size={14} />
                    <span>{e.kind === "disposal" ? "Disposal" : e.account?.name}</span>
                  </span>
                  <b className="sp-entry-amt">{cents(e.amount)}</b>
                </div>
              ))}
              {periodic.length === 0 && <div className="sp-chart-empty">No Activity</div>}
            </div>
          </div>
        </section>

        {panelOpen ? (
          <aside className="rc-panel tx-panel sp-side">
            <div className="tx-panel-head" style={{ background: band }}>
              <button type="button" className="tx-panel-collapse" title="Collapse sidebar" aria-label="Collapse sidebar" onClick={() => setPanelOpen(false)}>
                <DSvgMinimize01 size={15} />
              </button>
              <div className="tx-panel-tabs" role="tablist" aria-label="Schedule sidebar">
                {tabs.map(({ id, title, Icon }) => (
                  <button type="button" role="tab" aria-selected={tab === id} key={id} title={title} aria-label={title} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                    <Icon size={20} />
                  </button>
                ))}
              </div>
            </div>
            <div className="rc-panel-body tx-panel-body">
              {tab === "insights" &&
                (shown.party || txnInfo?.party_chart ? (
                  <>
                    <div className="rc-panel-card tx-party-card">
                      <Logo name={shown.party?.name || form.name} color={band} size="small" />
                      <span>
                        <b>{shown.party?.name || form.name}</b>
                        <small>{shown.party?.kind === "customer" ? "Customer" : "Vendor"}</small>
                      </span>
                    </div>
                    {txnInfo?.party_chart && <PartyChart chart={txnInfo.party_chart} partyName={shown.party?.name || form.name} />}
                  </>
                ) : (
                  <div className="rc-panel-card sp-noinsights">No insights</div>
                ))}
              {tab === "comments" && saved?.id && (
                <div className="rc-panel-card tx-threads">
                  <ThreadPanel kind="schedule" objectId={String(saved.id)} objectName={`${saved.name} · Schedule #${saved.number}`} link={window.location.pathname} onError={onError} />
                </div>
              )}
              {tab === "history" && (
                <div className="rc-panel-card rc-activity">
                  <h4>Activity</h4>
                  {(shown.activity || []).length === 0 ? (
                    <p className="sp-muted">No activity yet.</p>
                  ) : (
                    [...shown.activity].reverse().map((a, i) => (
                      <div className="rc-pop-event" key={i}>
                        <b>{a.by}</b> {a.what.charAt(0).toLowerCase() + a.what.slice(1)}
                        <small>{new Date(a.at.endsWith("Z") ? a.at : `${a.at}Z`).toLocaleString()}</small>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        ) : (
          <nav className="tx-rail-collapsed sp-rail" aria-label="Schedule sidebar" style={{ background: band }}>
            {tabs.map(({ id, title, Icon }) => (
              <button
                type="button"
                key={id}
                title={title}
                aria-label={title}
                className={tab === id ? "active" : ""}
                onClick={() => {
                  setTab(id);
                  setPanelOpen(true);
                }}
              >
                <Icon size={20} />
              </button>
            ))}
          </nav>
        )}
      </div>

      {eventEdit && <EventDialog which={eventEdit.which} isNew={eventEdit.isNew} form={form} accounts={accounts} onCancel={() => setEventEdit(null)} onSave={applyEvent} />}
      {confirmDiscard &&
        createPortal(
          <div className="ns-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDiscard(false)}>
            <div className="ns-modal sp-confirm" role="alertdialog" aria-modal="true" aria-label="Discard draft">
              <div className="ns-body">
                <b>Are you sure you want to discard this draft?</b>
                <p>This schedule is not yet finalized and your changes will not be saved.</p>
              </div>
              <div className="ns-foot">
                <button type="button" className="ns-cancel" onClick={() => setConfirmDiscard(false)}>
                  Go Back
                </button>
                <span />
                <button type="button" className="ns-create danger" onClick={onBack}>
                  Discard Draft
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {confirmDelete &&
        createPortal(
          <div className="ns-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDelete(false)}>
            <div className="ns-modal sp-confirm" role="alertdialog" aria-modal="true" aria-label="Delete schedule">
              <div className="ns-body">
                <b>Are you sure you want to delete this schedule?</b>
                <p>
                  {shown.entries.length > 0
                    ? `Deleting will also delete ${shown.entries.length} ${shown.entries.length === 1 ? "transaction" : "transactions"} generated by this schedule. This action cannot be undone.`
                    : "This action cannot be undone."}
                </p>
              </div>
              <div className="ns-foot">
                <button type="button" className="ns-cancel" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
                <span />
                <button type="button" className="ns-create danger" disabled={busy} onClick={remove}>
                  Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
