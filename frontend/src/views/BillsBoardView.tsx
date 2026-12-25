// Bills board, after Kira' Bills page (recorded 2026-11-26 at 1280x593 in the user's company and the sandbox client).
// Header: Create Bill, Upload Bill, ⋮ (Show / Hide Voided & Refunded, kept in this browser like Kira' `billpay`
// local storage), maximize. Body: "Filter bills…" + Filters (Vendor, Amount, Bill date, Due date), then the columns
// In Review (forward-address mail button; "Upload your bills" when empty), Pending Approval, Awaiting Payment,
// Scheduled & Paid ("Past 30 Days" pill: Filter By 30/90 days, 6 months, 1 year, All Time) and, when shown,
// Voided & Refunded. Columns stop 100px above the window's bottom and scroll inside.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X, DollarSign, Calendar } from "lucide-react";
import {
  DSvgBuilding02,
  DSvgCalendar,
  DSvgCheck,
  DSvgCheckCircleBroken,
  DSvgCheckVerified02,
  DSvgClock,
  DSvgDetectedInputStars,
  DSvgDotsVerticalSolid,
  DSvgFile02,
  DSvgFilterFunnel02,
  DSvgMail01,
  DSvgPlus,
  DSvgSlashCircle01,
  DSvgSliders04,
  DSvgUpload01,
  DSvgUserDoc,
  DSvgCopy04,
} from "../components/KiraPageIcons";
import { DateRangeFilter } from "./InvoicesBoardView";
import { WORKSPACE_SLUG, buildBillRoute } from "../routing";
import "../invoices.css";
import "../bills-board.css";

export type PaidWindow = "30" | "90" | "180" | "365" | "all";

const PAID_WINDOW_OPTIONS: { value: PaidWindow; label: string }[] = [
  { value: "30", label: "Past 30 Days" },
  { value: "90", label: "Past 90 Days" },
  { value: "180", label: "Past 6 Months" },
  { value: "365", label: "Past 1 Year" },
  { value: "all", label: "All Time" },
];

const AVATAR_PALETTE = ["#9f8050", "#6685dc", "#96895a", "#806954", "#00a69c", "#dc812d", "#5e5be9"];
const avatarColor = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
};
const money = (n: number) =>
  new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);
// Kira' card date: "Due Oct 31" this year, "Due Nov 23, 2025" otherwise.
const shortDate = (iso: string | null | undefined, todayIso: string) => {
  if (!iso) return "";
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  const thisYear = Number(todayIso.slice(0, 4));
  return new Intl.DateTimeFormat("en-MY", {
    month: "short",
    day: "numeric",
    ...(dt.getUTCFullYear() !== thisYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(dt);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const SvgCopy02 = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" data-name="SvgCopy02" aria-hidden="true">
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M16 8V5.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.48 2 13.92 2 12.8 2H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 3.52 2 4.08 2 5.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 16 4.08 16 5.2 16H8m3.2 6h7.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 20.48 22 19.92 22 18.8v-7.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 8 19.92 8 18.8 8h-7.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C8 9.52 8 10.08 8 11.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C9.52 22 10.08 22 11.2 22"
    />
  </svg>
);

// Kira' empty In Review icon: SvgFilePlus02 stroked with its blue-to-violet gradient.
const SvgFilePlusGradient = () => {
  const id = React.useId();
  return (
    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" data-name="SvgFilePlus02" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop stopColor="#399CD4" />
          <stop offset="1" stopColor="#5E5BE9" />
        </linearGradient>
      </defs>
      <path
        stroke={`url(#${id})`}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M20 10.5V6.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22H12m2-11H8m2 4H8m8-8H8m10 14v-6m-3 3h6"
      />
    </svg>
  );
};

const SvgCaretDown = () => (
  <span className="kiv-acc-caret" aria-hidden="true">
    <svg width="10" height="10" viewBox="0 0 10 10">
      <path d="M2 3.5h6L5 7z" fill="currentColor" />
    </svg>
  </span>
);

/** Kira keeps "Show Voided & Refunded" in this browser's storage (billpay › legalEntities › showVoidedBills). */
const VOIDED_KEY = () => `kira.bills.showVoided.${WORKSPACE_SLUG}`;
const readShowVoided = () => {
  try {
    return window.localStorage.getItem(VOIDED_KEY()) === "1";
  } catch {
    return false;
  }
};

function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    copied,
    (text: string) => {
      navigator.clipboard?.writeText(text).catch(() => undefined);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    },
  ];
}

export interface BillsBoardProps {
  bills: any[];
  todayIso: string;
  uploading: string[];
  onUpload: (files: FileList | null) => void;
  onCreateBill: () => void;
  onOpenBill: (id: number) => void;
}

export function BillsBoardView({ bills, todayIso, uploading, onUpload, onCreateBill, onOpenBill }: BillsBoardProps) {
  const [mounted, setMounted] = useState(false);
  const [showVoided, setShowVoided] = useState(readShowVoided);
  const [moreOpen, setMoreOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [paidMenuOpen, setPaidMenuOpen] = useState(false);
  const [paidWindow, setPaidWindow] = useState<PaidWindow>("30");
  const [search, setSearch] = useState("");
  const [openAcc, setOpenAcc] = useState<"vendor" | "amount" | "bill" | "due" | null>(null);
  const [vendorQuery, setVendorQuery] = useState("");
  const [vendorFilter, setVendorFilter] = useState<string[]>([]);
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [billFrom, setBillFrom] = useState("");
  const [billTo, setBillTo] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [forwardOpen, setForwardOpen] = useState(false);
  const [boardHeight, setBoardHeight] = useState<number | null>(null);
  const [copiedPop, copyPop] = useCopied();
  const [copiedEmpty, copyEmpty] = useCopied();

  const moreRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const paidRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const forwardTimer = useRef<number | undefined>(undefined);
  const forwardAddress = `${WORKSPACE_SLUG}@kira.local`;

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (moreRef.current && !moreRef.current.contains(t)) setMoreOpen(false);
      if (filtersRef.current && !filtersRef.current.contains(t)) setFiltersOpen(false);
      if (paidRef.current && !paidRef.current.contains(t)) setPaidMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMoreOpen(false);
      setPaidMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(forwardTimer.current);
    };
  }, []);

  // Kira' board ends 100px above the bottom of the window; each column scrolls inside it.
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

  const toggleVoided = () => {
    setShowVoided((v) => {
      try {
        window.localStorage.setItem(VOIDED_KEY(), v ? "0" : "1");
      } catch {
        /* this browser keeps no storage; the toggle still works for this visit */
      }
      return !v;
    });
    setMoreOpen(false);
  };

  const vendors = useMemo(() => Array.from(new Set(bills.map((b) => b.vendor || "").filter(Boolean))).sort((a, b) => a.localeCompare(b)), [bills]);
  const shownVendors = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    return q ? vendors.filter((v) => v.toLowerCase().includes(q)) : vendors;
  }, [vendors, vendorQuery]);
  const activeFilterCount = [vendorFilter.length ? "v" : "", minAmount || maxAmount ? "a" : "", billFrom || billTo ? "b" : "", dueFrom || dueTo ? "d" : ""].filter(Boolean).length;
  const clearFilters = () => {
    setVendorFilter([]);
    setMinAmount("");
    setMaxAmount("");
    setBillFrom("");
    setBillTo("");
    setDueFrom("");
    setDueTo("");
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const min = minAmount === "" ? null : Number(minAmount);
    const max = maxAmount === "" ? null : Number(maxAmount);
    return bills.filter((b) => {
      if (q && !`${b.vendor || ""} ${b.number || ""} ${b.memo || ""} ${money(b.amount)} ${b.amount}`.toLowerCase().includes(q)) return false;
      if (vendorFilter.length && !vendorFilter.includes(b.vendor)) return false;
      if (min !== null && Number(b.amount) < min) return false;
      if (max !== null && Number(b.amount) > max) return false;
      if (billFrom && b.bill_date < billFrom) return false;
      if (billTo && b.bill_date > billTo) return false;
      if (dueFrom && b.due_date < dueFrom) return false;
      if (dueTo && b.due_date > dueTo) return false;
      return true;
    });
  }, [bills, search, vendorFilter, minAmount, maxAmount, billFrom, billTo, dueFrom, dueTo]);

  const inPaidWindow = (b: any) => paidWindow === "all" || !b.paid_date || daysBetween(b.paid_date, todayIso) <= Number(paidWindow);
  const columns: { key: string; title: string; Icon: React.FC<{ size?: number }>; items: any[] }[] = [
    { key: "review", title: "In Review", Icon: DSvgFile02, items: filtered.filter((b) => b.status === "review") },
    { key: "pending", title: "Pending Approval", Icon: DSvgUserDoc, items: filtered.filter((b) => b.status === "pending_approval") },
    { key: "awaiting", title: "Awaiting Payment", Icon: DSvgClock, items: filtered.filter((b) => b.status === "open" || b.status === "overdue") },
    { key: "paid", title: "Scheduled & Paid", Icon: DSvgCheckCircleBroken, items: filtered.filter((b) => b.status === "paid" && inPaidWindow(b)) },
    ...(showVoided ? [{ key: "voided", title: "Voided & Refunded", Icon: DSvgSlashCircle01, items: filtered.filter((b) => b.status === "voided") }] : []),
  ];
  const paidLabel = PAID_WINDOW_OPTIONS.find((o) => o.value === paidWindow)?.label || "Past 30 Days";
  const headerSlot = mounted ? document.getElementById("kira-header-actions") : null;

  const showForward = () => {
    window.clearTimeout(forwardTimer.current);
    setForwardOpen(true);
  };
  const hideForward = () => {
    window.clearTimeout(forwardTimer.current);
    forwardTimer.current = window.setTimeout(() => setForwardOpen(false), 150);
  };

  const card = (b: any) => {
    const overdue = b.status !== "paid" && b.status !== "voided" && (b.days_overdue || 0) > 0;
    const num = b.number ? (String(b.number).startsWith("#") ? b.number : `#${b.number}`) : "";
    const foot =
      b.status === "paid" ? (
        <>
          <DSvgCheckVerified02 size={16} />
          <span>Paid {shortDate(b.paid_date || b.due_date, todayIso)}</span>
        </>
      ) : b.status === "voided" ? (
        <>
          <DSvgSlashCircle01 size={16} />
          <span>Voided {shortDate(b.void_date || b.bill_date, todayIso)}</span>
        </>
      ) : (
        <>
          <DSvgCalendar size={16} />
          <span>Due {shortDate(b.due_date, todayIso)}</span>
        </>
      );
    return (
      <div key={b.id} className="kbb-card">
        <a
          href={buildBillRoute(b.id).url}
          className="kbb-card-link"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            onOpenBill(b.id);
          }}
        >
          <div className="kbb-card-top">
            <span className="kbb-avatar" style={{ background: avatarColor(b.vendor || "?") }}>
              {(b.vendor || "?").trim().charAt(0).toUpperCase()}
            </span>
            <div className="kbb-card-text">
              <div className="kbb-card-line">
                <span className="kbb-card-name">
                  <span className="kbb-card-vendor" title={b.vendor}>
                    {b.vendor || "Unknown Vendor"}
                  </span>
                  {b.read && (
                    <span className="kbb-card-read" aria-label="Read from the document">
                      <DSvgDetectedInputStars size={18} />
                    </span>
                  )}
                </span>
                {overdue && <span className="kbb-chip overdue">Overdue</span>}
                {b.status === "voided" && <span className="kbb-chip voided">Voided</span>}
              </div>
              <div className="kbb-card-line sub">
                <span className="kbb-card-num">{num}</span>
                <span className="kbb-card-amt">{money(b.amount)}</span>
              </div>
            </div>
          </div>
          <div className="kbb-card-foot">{foot}</div>
        </a>
      </div>
    );
  };

  return (
    <>
      {headerSlot &&
        createPortal(
          <>
            <button type="button" className="kira-pill-btn" onClick={onCreateBill}>
              <DSvgPlus size={20} />
              Create Bill
            </button>
            <button type="button" className="kira-pill-btn" disabled={uploading.length > 0} onClick={() => uploadRef.current?.click()}>
              <DSvgUpload01 size={20} />
              Upload Bill
            </button>
            <div className="kbb-more" ref={moreRef}>
              <button
                type="button"
                className="kira-circle-btn kbb-more-btn"
                aria-label="Bill Dashboard Actions"
                data-tip="More Actions"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <DSvgDotsVerticalSolid size={20} />
              </button>
              {moreOpen && (
                <div role="menu" className="kbb-menu">
                  <button type="button" role="menuitem" onClick={toggleVoided}>
                    {showVoided ? "Hide" : "Show"} Voided &amp; Refunded
                  </button>
                </div>
              )}
            </div>
          </>,
          headerSlot
        )}
      <input
        ref={uploadRef}
        type="file"
        hidden
        multiple
        accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
        onChange={(e) => {
          onUpload(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="kbb-root">
        <div className="kiv-search-row kbb-search-row" ref={filtersRef}>
          <div className="kiv-search-wrap">
            <span className="kiv-search-icon">
              <Search size={16} strokeWidth={1.8} />
            </span>
            <input type="text" aria-label="Filter bills" className="kiv-search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter bills…" />
          </div>
          <button
            type="button"
            aria-label="Bill filters"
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
                    <button type="button" className="kiv-filter-clear" onClick={clearFilters}>
                      Clear
                    </button>
                  )}
                  <button type="button" aria-label="Close filters" className="kiv-filter-close" onClick={() => setFiltersOpen(false)}>
                    <X size={15} strokeWidth={2} />
                  </button>
                </div>
              </div>

              <div className={`kiv-acc-sec ${openAcc === "vendor" ? "open" : ""}`}>
                <button
                  type="button"
                  aria-label="Vendor"
                  aria-expanded={openAcc === "vendor"}
                  className={`kiv-acc-btn ${openAcc === "vendor" ? "open" : ""}`}
                  onClick={() => setOpenAcc((p) => (p === "vendor" ? null : "vendor"))}
                >
                  {openAcc === "vendor" ? <SvgCaretDown /> : <DSvgBuilding02 size={18} />}
                  <span>Vendor</span>
                  {vendorFilter.length > 0 && <span className="kiv-acc-badge">{vendorFilter.length}</span>}
                </button>
                {openAcc === "vendor" && (
                  <div className="kiv-acc-body">
                    <div className="kiv-acc-search-row">
                      <Search size={14} strokeWidth={1.8} />
                      <input type="text" aria-label="Search vendors" value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)} />
                    </div>
                    {shownVendors.length === 0 ? (
                      <div className="kiv-acc-empty">No matching names</div>
                    ) : (
                      <div className="kiv-acc-list">
                        {shownVendors.map((v) => {
                          const on = vendorFilter.includes(v);
                          return (
                            <label key={v} className="kiv-acc-check">
                              <span className="kiv-card-avatar round" style={{ background: avatarColor(v) }}>
                                {v.trim().charAt(0).toUpperCase()}
                              </span>
                              <span className="kiv-acc-check-name">{v}</span>
                              <input type="checkbox" aria-label={v} checked={on} onChange={() => setVendorFilter(on ? vendorFilter.filter((x) => x !== v) : [...vendorFilter, v])} />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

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
                          <input type="number" step="0.01" aria-label="Minimum amount" placeholder="RM 0" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} />
                        </div>
                      </div>
                      <span className="kiv-acc-dash">—</span>
                      <div>
                        <label>Max</label>
                        <div className="kiv-acc-input-box num">
                          <input type="number" step="0.01" aria-label="Maximum amount" placeholder="RM 0" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {(
                [
                  ["bill", "Bill date", billFrom, billTo, (f: string, t: string) => (setBillFrom(f), setBillTo(t))],
                  ["due", "Due date", dueFrom, dueTo, (f: string, t: string) => (setDueFrom(f), setDueTo(t))],
                ] as const
              ).map(([key, label, from, to, set]) => (
                <div key={key} className={`kiv-acc-sec ${openAcc === key ? "open" : ""}`}>
                  <button
                    type="button"
                    aria-label={label}
                    aria-expanded={openAcc === key}
                    className={`kiv-acc-btn ${openAcc === key ? "open" : ""}`}
                    onClick={() => setOpenAcc((p) => (p === key ? null : key))}
                  >
                    {openAcc === key ? <SvgCaretDown /> : <Calendar size={18} strokeWidth={1.7} />}
                    <span>{label}</span>
                    {(from || to) && <span className="kiv-acc-badge">1</span>}
                  </button>
                  {openAcc === key && (
                    <div className="kiv-acc-body">
                      <DateRangeFilter label={label} from={from} to={to} todayIso={todayIso} onChange={set} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div ref={boardRef} className={`kbb-board ${showVoided ? "has-voided" : ""}`} style={boardHeight ? { height: boardHeight } : undefined}>
          {columns.map((col) => {
            const total = col.items.reduce((s, x) => s + Number(x.amount || 0), 0);
            const processing = col.key === "review" ? uploading : [];
            const empty = col.items.length === 0 && processing.length === 0;
            return (
              <section key={col.key} className="kbb-col" aria-label={col.title}>
                <div className="kbb-col-head">
                  <div className="kbb-col-title">
                    <col.Icon size={16} />
                    <span>{col.title}</span>
                  </div>
                  {col.key === "review" && !empty && (
                    <div className="kbb-forward" onMouseEnter={showForward} onMouseLeave={hideForward}>
                      <button type="button" className="kbb-head-btn" aria-label={`Forward bills to ${forwardAddress}`} onFocus={showForward} onBlur={hideForward}>
                        <DSvgMail01 size={16} />
                      </button>
                      {forwardOpen && (
                        <div className="kbb-forward-pop" role="tooltip">
                          <div>
                            <b>Forward bills to</b>
                            <span>{forwardAddress}</span>
                          </div>
                          <button type="button" aria-label="Copy forwarding address" onClick={() => copyPop(forwardAddress)}>
                            {copiedPop ? <DSvgCheck size={16} /> : <SvgCopy02 size={16} />}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {col.key === "paid" && (
                    <div className="kbb-paid" ref={paidRef}>
                      <button
                        type="button"
                        className={`kbb-paid-pill ${showVoided ? "icon-only" : ""}`}
                        aria-label="Filter by time"
                        aria-haspopup="menu"
                        aria-expanded={paidMenuOpen}
                        onClick={() => setPaidMenuOpen((o) => !o)}
                      >
                        <DSvgSliders04 size={16} />
                        {!showVoided && <span>{paidLabel}</span>}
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
                                setPaidWindow(opt.value);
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

                {col.key === "review" && empty ? (
                  <div className="kbb-col-body">
                    <div className="kbb-cards">
                      <div className="kbb-upload-empty">
                        <span className="kbb-upload-icon">
                          <SvgFilePlusGradient />
                        </span>
                        <div className="kbb-upload-title">Upload your bills</div>
                        <button type="button" className="kbb-browse" disabled={uploading.length > 0} onClick={() => uploadRef.current?.click()}>
                          Browse
                        </button>
                        <div className="kbb-upload-foot">
                          <span>or forward to</span>
                          <button type="button" className="kbb-upload-email" aria-label={`Copy ${forwardAddress}`} onClick={() => copyEmpty(forwardAddress)}>
                            <span>
                              {forwardAddress.split("@")[0]}@
                              <wbr />
                              {forwardAddress.split("@")[1]}
                            </span>
                            {copiedEmpty ? <DSvgCheck size={14} /> : <DSvgCopy04 size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : empty ? null : (
                  <div className="kbb-col-body">
                    <div className="kbb-cards">
                      {processing.map((name, i) => (
                        <div key={`up-${i}`} className="kbb-card processing" aria-busy="true">
                          <div className="kbb-card-link">
                            <div className="kbb-card-top">
                              <span className="kbb-avatar blank" />
                              <div className="kbb-card-text">
                                <div className="kbb-card-line">
                                  <span className="kbb-card-name">
                                    <span className="kbb-card-vendor">{name}</span>
                                  </span>
                                  <span className="kbb-chip processing">Loading bill</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                      {col.items.map(card)}
                    </div>
                    {col.items.length > 0 && (
                      <div className="kbb-col-total">
                        <span>Total</span>
                        <span>{money(total)}</span>
                      </div>
                    )}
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
