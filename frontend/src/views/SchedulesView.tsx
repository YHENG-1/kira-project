import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FilterFunnel02, LayoutLeft, SearchLg, SearchSm } from "@untitled-ui/icons-react";
import { api, fmtCurrency } from "../api";
import { GroupToggleIcon } from "../components/GroupToggleIcon";
import { CategoryAccount, GROUP, glyphFor, groupOf, TypeIcon } from "./CategoriesView";
import { NewScheduleModal } from "./NewScheduleModal";
import { ImportSchedulesModal } from "./ImportSchedulesModal";
import "./schedules.css";

/** Kira' Schedules page (Accounting → Schedules, firm clients only; measured on the demo client 2026-11-20). */

export interface ScheduleRow {
  id: number;
  number: number;
  name: string;
  kind: "fixed_asset" | "prepaid_expense";
  specialization: string;
  party: { id: number; name: string; color?: string } | null;
  asset_account: CategoryAccount | null;
  expense_account: CategoryAccount | null;
  amount: number;
  start: string;
  end: string;
  months: number;
  months_left: number;
  remaining: number;
  progress: number;
  disposed_on: string | null;
}
interface Group {
  kind: string;
  kind_label: string;
  account: CategoryAccount | null;
  total: number;
  count: number;
  schedules: ScheduleRow[];
}
interface Bar {
  month: string;
  label?: string;
  total: number;
  count?: number;
}
interface Card {
  label: string;
  period?: string;
  total: number;
  count: number;
  bars: Bar[];
}
interface Page {
  month: string;
  cards: Record<string, Card>;
  groups: Group[];
  total_schedules: number;
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (iso: string) => `${SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** Kira' Summary money on the cards: whole dollars, cut toward zero ($116.65 shows $116, $1,017.50 $1,017). */
const whole = (v: number) => fmtCurrency(Math.trunc(v)).replace(/\.00$/, "");
/** Row money always shows cents, as on Kira ($6,999.00). */
export const cents = (v: number) =>
  (v < 0 ? "-RM " : "RM ") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const acct = (a: CategoryAccount | null) => (a ? ({ description: "", ...a } as CategoryAccount) : null);

export const CategoryGlyph: React.FC<{ account: CategoryAccount | null; size?: number; glyph?: number }> = ({ account, size = 32, glyph = 20 }) => {
  const a = acct(account);
  if (!a) return <span className="sc-noicon" style={{ width: size, height: size }} />;
  const g = GROUP[groupOf(a)];
  return <TypeIcon color={g.color} Icon={glyphFor(a)} size={size} glyph={glyph} />;
};

export const PartyMark: React.FC<{ name?: string; color?: string; size?: number }> = ({ name, color, size = 16 }) => (
  <span className="sc-party-mark" style={{ width: size, height: size, background: color || "#32497f", fontSize: Math.round(size * 0.6) }}>
    {(name || "?").charAt(0).toUpperCase()}
  </span>
);

/** The fixed-asset / prepaid card: the period's total and twelve bars of periods like it, the current one teal.
 *  As on Kira, hovering a bar shows that period in the card (the bar turns teal, the current one grey) and clicking
 *  it opens that period. Bars are 8px wide on a 15px pitch, 56px tall at most, corner radius 2. */
const SummaryCard: React.FC<{ card: Card; month: string; onPick?: (month: string) => void }> = ({ card, month, onPick }) => {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(...card.bars.map((b) => b.total), 0);
  const last = card.bars.length - 1;
  const shown = hover === null ? null : card.bars[hover];
  const total = shown ? shown.total : card.total;
  const count = shown ? shown.count ?? card.count : card.count;
  const caption = shown ? shown.label || monthLabel(shown.month) : card.period || monthLabel(month);
  const uid = card.label.replace(/\W+/g, "");
  return (
    <div className="sc-card">
      <div className="sc-card-head">
        <b>{card.label}</b>
        <b>{whole(total)}</b>
      </div>
      <div className="sc-card-sub">
        <span>{caption}</span>
        <span>
          {count} {count === 1 ? "Schedule" : "Schedules"}
        </span>
      </div>
      <svg className="sc-card-bars" width="183" height="56" role="img" aria-label={`${card.label}, last ${card.bars.length} periods`} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={`sc-bar-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#AEF2D6" />
            <stop offset="100%" stopColor="#89E3E9" />
          </linearGradient>
        </defs>
        {card.bars.map((b, i) => {
          const h = top > 0 ? Math.round((b.total / top) * 56) : 0;
          const on = hover === null ? i === last : i === hover;
          return (
            <g key={b.month}>
              <rect x={5 + i * 15} y={56 - h} width={8} height={h} rx={2} fill={on ? `url(#sc-bar-${uid})` : "#D6DBE5"} />
              <rect
                className="sc-bar-hit"
                x={5 + i * 15}
                y={0}
                width={8}
                height={56}
                fill="rgba(255, 255, 255, 0)"
                onMouseEnter={() => setHover(i)}
                onClick={() => onPick?.(b.month)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/** Start → end with the months gone as a bar and those left as dots (Kira' schedule pill). */
const Timeline: React.FC<{ s: ScheduleRow }> = ({ s }) => {
  const dots = 12;
  const done = Math.min(Math.max(s.progress, 0), 1);
  const filled = Math.round(done * dots);
  const prepaid = s.kind === "prepaid_expense";
  return (
    <div className="sc-timeline">
      <div className="sc-tl-col">
        <span>{monthLabel(s.start)}</span>
        <b>{cents(s.amount)}</b>
      </div>
      <div className="sc-tl-mid">
        <div className="sc-tl-track" aria-label={`${Math.round(done * 100)}% through`}>
          <span className={`sc-tl-bar ${prepaid ? "prepaid" : ""}`} style={{ width: `${(filled / dots) * 100}%` }}>
            <i />
          </span>
          {Array.from({ length: dots - filled }, (_, i) => (
            <em key={i} />
          ))}
        </div>
        <small>
          {s.disposed_on ? "Disposed" : `${s.months_left} ${s.months_left === 1 ? "month" : "months"}`}
        </small>
      </div>
      <div className="sc-tl-col right">
        <span>{monthLabel(s.end)}</span>
        <b className="blue">{cents(s.remaining)}</b>
      </div>
    </div>
  );
};

export const SchedulesView: React.FC<{
  month: string;
  /** The period's length: Kira' Schedules show a month or a quarter (its last month is `month`). */
  span?: "month" | "quarter" | "year";
  onPickPeriod?: (month: string) => void;
  newSignal: number;
  importSignal: number;
  onImported: (message: string) => void;
  onOpenSchedule: (id: number) => void;
  onDraft: (draft: { transaction?: number; kind: string; specialization: string }) => void;
  onOpenCategory: (id: number) => void;
  onError: (m: string) => void;
}> = ({ month, span = "month", onPickPeriod, newSignal, importSignal, onImported, onOpenSchedule, onDraft, onOpenCategory, onError }) => {
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);
  const firstImport = useRef(importSignal);
  useEffect(() => {
    if (importSignal !== firstImport.current) setImporting(true);
  }, [importSignal]);
  const [page, setPage] = useState<Page | null>(null);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [cardsOpen, setCardsOpen] = useState(true);
  const [sortAsc, setSortAsc] = useState(true);
  const [creating, setCreating] = useState(false);
  const errRef = useRef(onError);
  errRef.current = onError;
  const firstSignal = useRef(newSignal);
  useEffect(() => {
    if (newSignal !== firstSignal.current) setCreating(true);
  }, [newSignal]);
  useEffect(() => {
    let live = true;
    api<Page>(`/api/schedules?${new URLSearchParams({ month, span })}`).then(
      (d) => live && setPage(d),
      (e) => errRef.current(e instanceof Error ? e.message : "Couldn't load the schedules.")
    );
    return () => {
      live = false;
    };
  }, [month, span, reload]);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (page?.groups || [])
      .map((g) => ({
        ...g,
        schedules: g.schedules
          .filter((s) => !needle || [s.name, s.specialization, s.party?.name, s.expense_account?.name, `#${s.number}`].join(" ").toLowerCase().includes(needle))
          .sort((a, b) => (sortAsc ? 1 : -1) * a.name.localeCompare(b.name)),
      }))
      .filter((g) => g.schedules.length > 0);
  }, [page, q, sortAsc]);
  const keyOf = (g: Group) => `${g.kind}:${g.account?.id}`;
  const allOpen = groups.every((g) => !collapsed.has(keyOf(g)));
  const allShut = groups.length > 0 && groups.every((g) => collapsed.has(keyOf(g)));
  const toggle = (k: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  return (
    <div className={`sc-page ${cardsOpen ? "" : "no-cards"}`}>
      {cardsOpen && (
        <div className="sc-cards">
          {page ? (
            <>
              <SummaryCard card={page.cards.fixed_asset} month={page.month} onPick={onPickPeriod} />
              <SummaryCard card={page.cards.prepaid_expense} month={page.month} onPick={onPickPeriod} />
            </>
          ) : (
            <>
              <div className="sc-card skeleton" />
              <div className="sc-card skeleton" />
            </>
          )}
        </div>
      )}
      <section className="sc-panel">
        <div className="sc-toolbar">
          <button type="button" className="sc-tool" title={cardsOpen ? "Collapse Panel" : "Expand Panel"} aria-label={cardsOpen ? "Collapse Panel" : "Expand Panel"} onClick={() => setCardsOpen((v) => !v)}>
            <LayoutLeft width={20} height={20} />
          </button>
          <label className="sc-filter">
            <SearchSm width={18} height={18} />
            <input value={q} placeholder="Filter schedules…" aria-label="Filter schedules" onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="sc-seg" role="group" aria-label="Expand or collapse every group">
            <button type="button" aria-label="Expand all" aria-pressed={allOpen} className={allOpen ? "active" : ""} onClick={() => setCollapsed(new Set())}>
              {/* Kira' SvgParagraphSpacing (stroke 1) */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 10h-8m8-4h-8m8 8h-8m8 4h-8m-7 2V4m0 16-3-3m3 3 3-3M6 4 3 7m3-3 3 3" />
              </svg>
            </button>
            <button type="button" aria-label="Collapse all" aria-pressed={allShut} className={allShut ? "active" : ""} onClick={() => setCollapsed(new Set(groups.map(keyOf)))}>
              {/* Kira' SvgParagraphSpacing02 (stroke 1.5) */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 9.926h-8m8-3.951h-8m8 7.901h-8m8 3.951h-8m-7-7.506V4m3 3.358-3 2.963-3-2.963m3 6.32V20m-3-3.358 3-2.963 3 2.963" />
              </svg>
            </button>
          </div>
          <button type="button" className="sc-tool" title="Filter schedules" aria-label="Filter schedules" onClick={() => document.querySelector<HTMLInputElement>(".sc-filter input")?.focus()}>
            <FilterFunnel02 width={20} height={20} />
          </button>
        </div>
        <div className="sc-list">
        {!page ? (
          <div className="sc-empty">Loading…</div>
        ) : groups.length === 0 ? (
          <div className="sc-empty">
            <SearchLg width={28} height={28} />
            <b>{q ? "No schedules match" : "No schedules yet"}</b>
            <span>{q ? "Try another name." : "Build one from a purchase with New Schedule."}</span>
          </div>
        ) : (
          groups.map((g) => {
            const k = keyOf(g);
            const shut = collapsed.has(k);
            const color = g.account ? GROUP[groupOf(acct(g.account)!)].color : "#2c9d80";
            return (
              <div key={k} className="sc-group">
                <div className={`sc-group-head kg-head ${shut ? "collapsed" : ""}`} onClick={() => toggle(k)}>
                  <GroupToggleIcon variant="fade" collapsed={shut} label={g.account?.name || g.kind_label} onToggle={() => toggle(k)}>
                    <CategoryGlyph account={g.account} />
                  </GroupToggleIcon>
                  <span className="sc-group-name">
                    <small style={{ color }}>{g.kind_label}</small>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (g.account) onOpenCategory(g.account.id);
                      }}
                    >
                      {g.account?.name || "No category"}
                    </button>
                  </span>
                  <span className="sc-group-total">
                    <b>{cents(g.total)}</b>
                    <small>
                      {g.count} {g.count === 1 ? "Schedule" : "Schedules"}
                    </small>
                  </span>
                </div>
                {!shut && (
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className="sc-sort" onClick={() => setSortAsc((v) => !v)}>
                            Description <ArrowUp width={12} height={12} className={sortAsc ? "" : "down"} />
                          </button>
                        </th>
                        <th>Related Category</th>
                        <th className="sc-th-tl">
                          <span>Start</span>
                          <span>Remaining</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.schedules.map((s) => (
                        <tr key={s.id} onClick={() => onOpenSchedule(s.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpenSchedule(s.id)}>
                          <td>
                            <div className="sc-desc">
                              <PartyMark name={s.party?.name || s.name} color={s.party?.color} />
                              <span>
                                <b>{s.name}</b>
                                <small>#{s.number}</small>
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="sc-related">
                              {s.expense_account && <CategoryGlyph account={s.expense_account} size={18} glyph={14} />}
                              <span>{s.expense_account?.name || "—"}</span>
                            </div>
                          </td>
                          <td>
                            <Timeline s={s} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })
        )}
        </div>
      </section>
      {importing && (
        <ImportSchedulesModal
          onClose={() => setImporting(false)}
          onError={onError}
          onImported={(n) => {
            setImporting(false);
            setReload((r) => r + 1);
            onImported(`${n} ${n === 1 ? "schedule" : "schedules"} imported`);
          }}
        />
      )}
      {creating && (
        <NewScheduleModal
          onClose={() => setCreating(false)}
          onError={onError}
          onCreate={(draft) => {
            setCreating(false);
            onDraft(draft);
          }}
        />
      )}
    </div>
  );
};
