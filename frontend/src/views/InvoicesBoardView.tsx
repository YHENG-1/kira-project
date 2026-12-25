import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, DollarSign, Search, X } from "lucide-react";
import {
  DSvgAlertCircle,
  DSvgCalendar,
  DSvgCheck,
  DSvgCheckCircleBroken,
  DSvgDotsVerticalSolid,
  DSvgFile04,
  DSvgFileCheck03,
  DSvgFilterFunnel02,
  DSvgPlus,
  DSvgSend01,
  DSvgSlashCircle01,
  DSvgSliders04,
} from "../components/KiraPageIcons";
import { buildInvoiceRoute } from "../routing";
import "../invoices.css";
import "../bills-board.css";

const SvgBuilding02 = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15 21v-5.4c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C14.24 14 13.96 14 13.4 14h-2.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C9 14.76 9 15.04 9 15.6V21M3 7a3 3 0 0 0 6 0 3 3 0 1 0 6 0 3 3 0 1 0 6 0M6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 3 18.92 3 17.8 3H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 4.52 3 5.08 3 6.2v11.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21"
    />
  </svg>
);

// Kira' empty Draft icon: SvgInvoicing at 56px, stroked with its blue-to-violet gradient.
const SvgInvoicingGradient = () => {
  const gradId = useId();
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" data-name="SvgInvoicing" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="50%" x2="100%" y2="50%" gradientUnits="userSpaceOnUse">
          <stop stopColor="#399CD4" />
          <stop offset="1" stopColor="#5E5BE9" />
        </linearGradient>
      </defs>
      <path
        stroke={`url(#${gradId})`}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
        d="M20 7v-.2c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h3.7"
      />
      <path
        stroke={`url(#${gradId})`}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
        d="M15.213 18.5c.312.595.936 1 1.654 1H19a2 2 0 1 0 0-4h-2a2 2 0 1 1 0-4h2.133c.718 0 1.342.406 1.654 1M18 10v1.5m0 8V21M12 11H8m2 4H8m7-8H8"
      />
    </svg>
  );
};

export interface InvoicesBoardColumn {
  key: string;
  title: string;
  items: any[];
}

const AVATAR_PALETTE = ["#6685dc", "#96895a", "#806954", "#00a69c", "#dc812d", "#5e5be9"];
const boardAvatarColor = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
};

const fmtMoney2 = (n: number) =>
  new Intl.NumberFormat("en-MY", {
    style: "currency",
    currency: "MYR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);

// Kira' card date: "Due Mar 2" in the current year, "Due Oct 31, 2025" otherwise.
const fmtShortBoardDate = (iso?: string, todayIso?: string) => {
  if (!iso) return "";
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  const thisYear = Number((todayIso || new Date().toISOString()).slice(0, 4));
  return new Intl.DateTimeFormat("en-MY", {
    month: "short",
    day: "numeric",
    ...(dt.getUTCFullYear() !== thisYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(dt);
};


const SvgCaretDown = () => (
  <span className="kiv-acc-caret" aria-hidden="true">
    <svg width="10" height="10" viewBox="0 0 10 10">
      <path d="M2 3.5h6L5 7z" fill="currentColor" />
    </svg>
  </span>
);

const isoOf = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const fmtInputDate = (iso: string) =>
  iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : "";
const parseInputDate = (text: string) => {
  const m = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const iso = isoOf(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  return Number.isNaN(new Date(`${iso}T00:00:00Z`).getTime()) ? null : iso;
};

/** Kira' date-range filter: "Start date" to "End date" boxes over an always-open month calendar. */
export function DateRangeFilter({
  label,
  from,
  to,
  onChange,
  todayIso,
}: {
  label: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  todayIso: string;
}) {
  const start = from || to || todayIso;
  const [view, setView] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const [fromText, setFromText] = useState(fmtInputDate(from));
  const [toText, setToText] = useState(fmtInputDate(to));
  useEffect(() => setFromText(fmtInputDate(from)), [from]);
  useEffect(() => setToText(fmtInputDate(to)), [to]);

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = first.getUTCDay();
  const cells: { iso: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i += 1) {
    const dt = new Date(Date.UTC(view.y, view.m, 1 + i - lead));
    cells.push({
      iso: dt.toISOString().slice(0, 10),
      day: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === view.m,
    });
  }
  // Kira shows only the weeks the month needs (5 or 6 rows).
  const rows = cells.slice(35).some((c) => c.inMonth) ? 6 : 5;

  const pick = (iso: string) => {
    if (!from || (from && to)) onChange(iso, "");
    else if (iso < from) onChange(iso, from);
    else onChange(from, iso);
  };
  const shift = (n: number) =>
    setView((v) => {
      const m = v.m + n;
      return { y: v.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 };
    });
  const commit = (which: "from" | "to", text: string) => {
    if (!text.trim()) return onChange(which === "from" ? "" : from, which === "to" ? "" : to);
    const iso = parseInputDate(text);
    if (!iso) {
      if (which === "from") setFromText(fmtInputDate(from));
      else setToText(fmtInputDate(to));
      return;
    }
    if (which === "from") onChange(iso, to && to < iso ? "" : to);
    else onChange(from && from > iso ? iso : from, from && from > iso ? from : iso);
    setView({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1 });
  };

  return (
    <div className="kiv-range">
      <div className="kiv-range-inputs">
        <input
          type="text"
          aria-label={`${label} start date`}
          placeholder="Start date"
          value={fromText}
          onChange={(e) => setFromText(e.target.value)}
          onBlur={(e) => commit("from", e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit("from", (e.target as HTMLInputElement).value)}
        />
        <span>to</span>
        <input
          type="text"
          aria-label={`${label} end date`}
          placeholder="End date"
          value={toText}
          onChange={(e) => setToText(e.target.value)}
          onBlur={(e) => commit("to", e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit("to", (e.target as HTMLInputElement).value)}
        />
      </div>
      <div className="kiv-cal">
        <div className="kiv-cal-head">
          <button type="button" aria-label="Previous Month" onClick={() => shift(-1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m15 18-6-6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span>
            {new Intl.DateTimeFormat("en-MY", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}
          </span>
          <button type="button" aria-label="Next Month" onClick={() => shift(1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m9 18 6-6-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className="kiv-cal-grid">
          {["SU", "MO", "TU", "WE", "TH", "FR", "SA"].map((d) => (
            <span key={d} className="kiv-cal-dow">
              {d}
            </span>
          ))}
          {cells.slice(0, rows * 7).map((c) => {
            const selected = c.iso === from || c.iso === to;
            const inRange = from && to && c.iso > from && c.iso < to;
            return (
              <button
                key={c.iso}
                type="button"
                className={`kiv-cal-day${c.inMonth ? "" : " out"}${c.iso === todayIso ? " today" : ""}${
                  selected ? " selected" : ""
                }${inRange ? " in-range" : ""}`}
                onClick={() => pick(c.iso)}
              >
                {c.day}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface InvoicesBoardProps {
  columns: InvoicesBoardColumn[];
  showVoided: boolean;
  onToggleVoided: () => void;
  paidWindow: "all" | "30" | "90" | "180" | "365";
  onChangePaidWindow: (next: "all" | "30" | "90" | "180" | "365") => void;
  search: string;
  onChangeSearch: (next: string) => void;
  uniqueCustomers: string[];
  customerFilter: string[];
  onChangeCustomerFilter: (next: string[]) => void;
  todayIso: string;
  minAmount: string;
  onChangeMinAmount: (next: string) => void;
  maxAmount: string;
  onChangeMaxAmount: (next: string) => void;
  issueFrom: string;
  onChangeIssueFrom: (next: string) => void;
  issueTo: string;
  onChangeIssueTo: (next: string) => void;
  dueFrom: string;
  onChangeDueFrom: (next: string) => void;
  dueTo: string;
  onChangeDueTo: (next: string) => void;
  activeFilterCount: number;
  onClearFilters: () => void;
  onOpenInvoice?: (target: "new" | number) => void;
}

const PAID_WINDOW_OPTIONS: { value: "30" | "90" | "180" | "365" | "all"; label: string }[] = [
  { value: "30", label: "Past 30 Days" },
  { value: "90", label: "Past 90 Days" },
  { value: "180", label: "Past 6 Months" },
  { value: "365", label: "Past 1 Year" },
  { value: "all", label: "All Time" },
];

export function InvoicesBoardView({
  columns,
  showVoided,
  onToggleVoided,
  paidWindow,
  onChangePaidWindow,
  search,
  onChangeSearch,
  uniqueCustomers,
  customerFilter,
  onChangeCustomerFilter,
  minAmount,
  onChangeMinAmount,
  maxAmount,
  onChangeMaxAmount,
  issueFrom,
  onChangeIssueFrom,
  issueTo,
  onChangeIssueTo,
  dueFrom,
  onChangeDueFrom,
  dueTo,
  onChangeDueTo,
  activeFilterCount,
  onClearFilters,
  onOpenInvoice,
  todayIso,
}: InvoicesBoardProps) {
  const [mounted, setMounted] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [paidMenuOpen, setPaidMenuOpen] = useState(false);
  const [openAcc, setOpenAcc] = useState<"customer" | "amount" | "issue" | "due" | null>(null);
  const [custQuery, setCustQuery] = useState("");

  const moreRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const paidRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [boardHeight, setBoardHeight] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Kira' board ends 100px above the bottom of the window; each column scrolls inside it (as on the Bills board).
  useLayoutEffect(() => {
    const fit = () => {
      const el = boardRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + (el.closest(".kira-main-scroll, main")?.scrollTop ?? 0);
      setBoardHeight(Math.max(240, Math.round(window.innerHeight - top - 100)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (moreRef.current && !moreRef.current.contains(t)) setMoreOpen(false);
      if (filtersRef.current && !filtersRef.current.contains(t)) setFiltersOpen(false);
      if (paidRef.current && !paidRef.current.contains(t)) setPaidMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const filteredCustomers = useMemo(() => {
    const q = custQuery.trim().toLowerCase();
    return q
      ? uniqueCustomers.filter((c) => c.toLowerCase().includes(q))
      : uniqueCustomers;
  }, [uniqueCustomers, custQuery]);

  const paidLabel =
    PAID_WINDOW_OPTIONS.find((o) => o.value === paidWindow)?.label || "Past 30 Days";

  const headerSlot = mounted ? document.getElementById("kira-header-actions") : null;

  const colIcon = (key: string) => {
    if (key === "approved") return <DSvgFileCheck03 size={16} />;
    if (key === "sent") return <DSvgSend01 size={16} />;
    if (key === "overdue") return <DSvgAlertCircle size={16} />;
    if (key === "paid") return <DSvgCheckCircleBroken size={16} />;
    if (key === "voided") return <DSvgSlashCircle01 size={16} />;
    return <DSvgFile04 size={16} />;
  };

  // Kira' card footer: "Due Mar 2", "Marked as Paid Jan 31, 2024", "Voided Nov 14" (year only when not this year).
  const cardFoot = (inv: any) => {
    if (inv.status === "paid") {
      return (
        <>
          <DSvgCheckCircleBroken size={16} />
          <span>Marked as Paid {fmtShortBoardDate(inv.paid_date || inv.issue_date, todayIso)}</span>
        </>
      );
    }
    if (inv.status === "voided") {
      const voidEv = (inv.activity || []).find((a: any) => a.kind === "voided");
      return (
        <>
          <DSvgSlashCircle01 size={16} />
          <span>Voided {fmtShortBoardDate(inv.void_date || voidEv?.at || inv.issue_date, todayIso)}</span>
        </>
      );
    }
    return (
      <>
        <DSvgCalendar size={16} />
        <span>Due {fmtShortBoardDate(inv.due_date, todayIso)}</span>
      </>
    );
  };

  const card = (inv: any) => {
    const num = inv.number ? (String(inv.number).startsWith("#") ? String(inv.number) : `#${inv.number}`) : "";
    // Kira' chip: VOID on a voided invoice; "Manual Send" on one sent outside Kira (not once it's paid).
    const chip =
      inv.status === "voided" ? (
        <span className="kbb-chip kivb-chip-void">VOID</span>
      ) : inv.status !== "paid" && inv.delivery === "manual" ? (
        <span className="kbb-chip kivb-chip-manual">Manual Send</span>
      ) : null;
    const name = inv.customer || "";
    return (
      <div key={inv.id} className="kbb-card kivb-card">
        <a
          href={buildInvoiceRoute(inv.id).url}
          className="kbb-card-link"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            onOpenInvoice?.(inv.id);
          }}
        >
          <div className="kbb-card-top">
            <span className="kbb-avatar" style={{ background: boardAvatarColor(name || "C") }}>
              {(name || "C").trim().charAt(0).toUpperCase()}
            </span>
            <div className="kbb-card-text">
              <div className="kbb-card-line">
                <span className="kbb-card-name">
                  <span className="kbb-card-vendor" title={name}>
                    {name}
                  </span>
                </span>
                {chip}
              </div>
              <div className="kbb-card-line sub">
                <span className="kbb-card-num">{num}</span>
                <span className="kbb-card-amt">{fmtMoney2(inv.amount)}</span>
              </div>
            </div>
          </div>
          <div className="kivb-card-foot">{cardFoot(inv)}</div>
        </a>
      </div>
    );
  };

  return (
    <>
      {headerSlot &&
        createPortal(
          <>
            <a
              href={buildInvoiceRoute("new").url}
              className="kira-pill-btn"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                onOpenInvoice?.("new");
              }}
            >
              <DSvgPlus size={20} />
              Create Invoice
            </a>
            <div className="kbb-more" ref={moreRef}>
              <button
                type="button"
                className="kira-circle-btn kbb-more-btn"
                aria-label="More Actions"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <DSvgDotsVerticalSolid size={20} />
              </button>
              {moreOpen && (
                <div role="menu" className="kbb-menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleVoided();
                      setMoreOpen(false);
                    }}
                  >
                    {showVoided ? "Hide" : "Show"} Voided Invoices
                  </button>
                </div>
              )}
            </div>
          </>,
          headerSlot
        )}

      <div className="kbb-root kivb-root">
        {/* Search pill + Filter Funnel Button */}
        <div className="kiv-search-row kbb-search-row" ref={filtersRef}>
          <div className="kiv-search-wrap">
            <span className="kiv-search-icon">
              <Search size={16} strokeWidth={1.8} />
            </span>
            <input
              type="text"
              aria-label="Filter invoices"
              className="kiv-search-input"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Filter invoices…"
            />
          </div>

          <button
            type="button"
            aria-label="Invoice filters"
            className={`kiv-filter-btn ${filtersOpen || activeFilterCount > 0 ? "active" : ""}`}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            <DSvgFilterFunnel02 size={20} />
            {activeFilterCount > 0 && <span className="kiv-filter-dot" />}
          </button>

          {filtersOpen && (
            <div role="dialog" aria-label="Filters" className="kiv-filter-pop">
              <div className="kiv-filter-pop-head">
                <span>Filters</span>
                <div className="kiv-filter-pop-actions">
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      className="kiv-filter-clear"
                      onClick={onClearFilters}
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Close filters"
                    className="kiv-filter-close"
                    onClick={() => setFiltersOpen(false)}
                  >
                    <X size={15} strokeWidth={2} />
                  </button>
                </div>
              </div>

              {/* Customer accordion: Kira lists the invoiced customers with avatars and checkboxes */}
              <div className={`kiv-acc-sec ${openAcc === "customer" ? "open" : ""}`}>
                <button
                  type="button"
                  aria-label="Customer"
                  aria-expanded={openAcc === "customer"}
                  className={`kiv-acc-btn ${openAcc === "customer" ? "open" : ""}`}
                  onClick={() => setOpenAcc((p) => (p === "customer" ? null : "customer"))}
                >
                  {openAcc === "customer" ? <SvgCaretDown /> : <SvgBuilding02 />}
                  <span>Customer</span>
                  {customerFilter.length > 0 && <span className="kiv-acc-badge">{customerFilter.length}</span>}
                </button>
                {openAcc === "customer" && (
                  <div className="kiv-acc-body">
                    <div className="kiv-acc-search-row">
                      <Search size={14} strokeWidth={1.8} />
                      <input
                        type="text"
                        aria-label="Search customers"
                        value={custQuery}
                        onChange={(e) => setCustQuery(e.target.value)}
                      />
                    </div>
                    {filteredCustomers.length === 0 ? (
                      <div className="kiv-acc-empty">No matching names</div>
                    ) : (
                      <div className="kiv-acc-list">
                        {filteredCustomers.map((c) => {
                          const on = customerFilter.includes(c);
                          return (
                            <label key={c} className="kiv-acc-check">
                              <span
                                className="kiv-card-avatar round"
                                style={{ background: boardAvatarColor(c) }}
                              >
                                {c.trim().charAt(0).toUpperCase()}
                              </span>
                              <span className="kiv-acc-check-name">{c}</span>
                              <input
                                type="checkbox"
                                aria-label={c}
                                checked={on}
                                onChange={() =>
                                  onChangeCustomerFilter(
                                    on ? customerFilter.filter((x) => x !== c) : [...customerFilter, c]
                                  )
                                }
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Amount accordion */}
              <div className={`kiv-acc-sec ${openAcc === "amount" ? "open" : ""}`}>
                <button
                  type="button"
                  aria-label="Amount"
                  aria-expanded={openAcc === "amount"}
                  className={`kiv-acc-btn ${openAcc === "amount" ? "open" : ""}`}
                  onClick={() => setOpenAcc((p) => (p === "amount" ? null : "amount"))}
                >
                  {openAcc === "amount" ? <SvgCaretDown /> : <DollarSign size={18} strokeWidth={1.7} />}
                  <span>Amount</span>
                  {(minAmount || maxAmount) && <span className="kiv-acc-badge">1</span>}
                </button>
                {openAcc === "amount" && (
                  <div className="kiv-acc-body">
                    <div className="kiv-acc-pair">
                      <div>
                        <label>Min</label>
                        <div className="kiv-acc-input-box num">
                          <input
                            type="number"
                            step="0.01"
                            aria-label="Minimum amount"
                            placeholder="RM 0"
                            value={minAmount}
                            onChange={(e) => onChangeMinAmount(e.target.value)}
                          />
                        </div>
                      </div>
                      <span className="kiv-acc-dash">—</span>
                      <div>
                        <label>Max</label>
                        <div className="kiv-acc-input-box num">
                          <input
                            type="number"
                            step="0.01"
                            aria-label="Maximum amount"
                            placeholder="RM 0"
                            value={maxAmount}
                            onChange={(e) => onChangeMaxAmount(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Invoice date accordion */}
              <div className={`kiv-acc-sec ${openAcc === "issue" ? "open" : ""}`}>
                <button
                  type="button"
                  aria-label="Invoice date"
                  aria-expanded={openAcc === "issue"}
                  className={`kiv-acc-btn ${openAcc === "issue" ? "open" : ""}`}
                  onClick={() => setOpenAcc((p) => (p === "issue" ? null : "issue"))}
                >
                  {openAcc === "issue" ? <SvgCaretDown /> : <Calendar size={18} strokeWidth={1.7} />}
                  <span>Invoice date</span>
                  {(issueFrom || issueTo) && <span className="kiv-acc-badge">1</span>}
                </button>
                {openAcc === "issue" && (
                  <div className="kiv-acc-body">
                    <DateRangeFilter
                      label="Invoice date"
                      from={issueFrom}
                      to={issueTo}
                      todayIso={todayIso}
                      onChange={(f, t) => {
                        onChangeIssueFrom(f);
                        onChangeIssueTo(t);
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Due date accordion */}
              <div className={`kiv-acc-sec ${openAcc === "due" ? "open" : ""}`}>
                <button
                  type="button"
                  aria-label="Due date"
                  aria-expanded={openAcc === "due"}
                  className={`kiv-acc-btn ${openAcc === "due" ? "open" : ""}`}
                  onClick={() => setOpenAcc((p) => (p === "due" ? null : "due"))}
                >
                  {openAcc === "due" ? <SvgCaretDown /> : <Calendar size={18} strokeWidth={1.7} />}
                  <span>Due date</span>
                  {(dueFrom || dueTo) && <span className="kiv-acc-badge">1</span>}
                </button>
                {openAcc === "due" && (
                  <div className="kiv-acc-body">
                    <DateRangeFilter
                      label="Due date"
                      from={dueFrom}
                      to={dueTo}
                      todayIso={todayIso}
                      onChange={(f, t) => {
                        onChangeDueFrom(f);
                        onChangeDueTo(t);
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Kira' board: Draft, Approved, Sent, Overdue (only while something is overdue), Paid, and Void when shown.
            Columns stop 100px above the window's bottom and scroll inside, as on the Bills board. */}
        <div ref={boardRef} className={`kbb-board kivb-board ${showVoided ? "has-voided" : ""}`} style={boardHeight ? { height: boardHeight } : undefined}>
          {columns.map((col) => {
            const colTotal = col.items.reduce((s, x) => s + Number(x.amount || 0), 0);
            const emptyDraft = col.key === "draft" && col.items.length === 0;
            return (
              <section key={col.key} className={`kbb-col kivb-col${emptyDraft ? " kivb-col-draft-empty" : ""}`} aria-label={col.title}>
                <div className="kbb-col-head">
                  <div className="kbb-col-title">
                    {colIcon(col.key)}
                    <span>{col.title}</span>
                  </div>
                  {col.key === "paid" && (
                    <div className="kbb-paid" ref={paidRef}>
                      <button
                        type="button"
                        className="kbb-paid-pill"
                        aria-label="Filter by time"
                        aria-haspopup="menu"
                        aria-expanded={paidMenuOpen}
                        onClick={() => setPaidMenuOpen((o) => !o)}
                      >
                        <DSvgSliders04 size={16} />
                        <span>{paidLabel}</span>
                      </button>
                      {paidMenuOpen && (
                        <div role="menu" className="kiv-paid-menu kbb-paid-menu">
                          <div className="kiv-paid-menu-head">
                            <span>Filter By</span>
                            <button type="button" aria-label="Close" className="kiv-filter-close" onClick={() => setPaidMenuOpen(false)}>
                              <X size={14} strokeWidth={2} />
                            </button>
                          </div>
                          {PAID_WINDOW_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={paidWindow === opt.value}
                              className={`kiv-paid-menu-item ${paidWindow === opt.value ? "active" : ""}`}
                              onClick={() => {
                                onChangePaidWindow(opt.value);
                                setPaidMenuOpen(false);
                              }}
                            >
                              <span>{opt.label}</span>
                              {paidWindow === opt.value && <DSvgCheck size={16} />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {emptyDraft ? (
                  // Kira' empty Draft column fills the board's height: a blue-violet panel with the invoicing icon,
                  // "Let's create an invoice!" and a New Invoice button, centred.
                  <div className="kivb-draft-body">
                    <div className="kivb-draft-empty">
                      <div className="kivb-draft-lead">
                        <SvgInvoicingGradient />
                        <div className="kivb-draft-title">Let&rsquo;s create an invoice!</div>
                      </div>
                      <a
                        href={buildInvoiceRoute("new").url}
                        className="kivb-draft-btn"
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                          e.preventDefault();
                          onOpenInvoice?.("new");
                        }}
                      >
                        New Invoice
                      </a>
                    </div>
                  </div>
                ) : col.items.length === 0 ? null : (
                  <div className="kbb-col-body">
                    <div className="kbb-cards">{col.items.map(card)}</div>
                    <div className="kbb-col-total kivb-col-total">
                      <span>Total</span>
                      <span>{fmtMoney2(colTotal)}</span>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
