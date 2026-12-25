import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { currentPeriod, Period, PeriodType, periodRange, presetPeriod } from "../routing";

type DraftInterval = "day" | "month" | "quarter" | "year";

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MIN_YEAR = 2016;

type PresetEntry = { kind: "preset"; name: string } | { kind: "divider" };

function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function todayIso(): string {
  const n = new Date();
  return isoDate(n.getFullYear(), n.getMonth() + 1, n.getDate());
}

function periodIndex(year: number, value: number, type: PeriodType): number {
  if (type === "year") return year;
  const size = type === "month" ? 12 : 4;
  return year * size + (value - 1);
}

function fromIndex(idx: number, type: PeriodType): { year: number; value: number } {
  if (type === "year") return { year: idx, value: idx };
  const size = type === "month" ? 12 : 4;
  return { year: Math.floor(idx / size), value: ((idx % size) + size) % size + 1 };
}

function samePreset(a: Period, b: Period): boolean {
  if (Boolean(a.allTime) !== Boolean(b.allTime)) return false;
  if (a.allTime && b.allTime) return true;
  if (a.startDay || b.startDay) {
    return a.startDay === b.startDay && a.endDay === b.endDay;
  }
  if (a.type !== b.type) return false;
  const ra = periodRange(a);
  const rb = periodRange(b);
  return ra.start === rb.start && ra.end === rb.end;
}

function monthGridCells(year: number, month1: number): (number | null)[] {
  const firstDow = new Date(Date.UTC(year, month1 - 1, 1)).getUTCDay();
  const totalDays = new Date(Date.UTC(year, month1, 0)).getUTCDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= totalDays; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export type { DraftInterval };

export const DateRangePopover: React.FC<{
  period: Period;
  anchorRef?: React.RefObject<HTMLElement | null>;
  allowRange?: boolean;
  /** The books' first transaction (YYYY-MM-DD): as in Kira, earlier periods are greyed out and the year list
   * starts the year before it. Without it the panel falls back to 2016. */
  firstDate?: string | null;
  /** Reports the interval picked in the Custom panel while it's open (null once closed): Kira' period button
   * shows it ("Yearly") before Set. */
  onDraftInterval?: (interval: DraftInterval | null) => void;
  onSelect: (next: Period) => void;
  onClose: () => void;
}> = ({ period, anchorRef, allowRange = true, firstDate = null, onDraftInterval, onSelect, onClose }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const now = useMemo(() => new Date(), []);
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const curQuarter = Math.floor(now.getMonth() / 3) + 1;
  const today = useMemo(() => todayIso(), []);

  const [custom, setCustom] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Draft state for Custom range panel (initialized from current `period`)
  const initInterval: DraftInterval = period.startDay && period.endDay ? "day" : period.allTime ? "year" : period.type;
  const [draftInterval, setDraftInterval] = useState<DraftInterval>(initInterval);
  const firstYear = firstDate ? Number(firstDate.slice(0, 4)) : MIN_YEAR + 1;
  const minYear = firstDate ? firstYear - 1 : MIN_YEAR;
  useEffect(() => {
    onDraftInterval?.(custom ? draftInterval : null);
  }, [custom, draftInterval, onDraftInterval]);
  useEffect(() => () => onDraftInterval?.(null), [onDraftInterval]);

  const curMaxIdx = (t: PeriodType) => {
    if (t === "month") return periodIndex(curYear, curMonth, "month");
    if (t === "quarter") return periodIndex(curYear, curQuarter, "quarter");
    return curYear;
  };

  const initialSpan = (t: PeriodType): [number, number] => {
    if (period.allTime && t === "year") return [MIN_YEAR, curYear];
    if (period.type === t && !period.allTime && !period.startDay) {
      const endIdx = Math.min(periodIndex(period.year, period.value, t), curMaxIdx(t));
      const cnt = period.count && period.count > 1 ? period.count : 1;
      return [endIdx - (cnt - 1), endIdx];
    }
    const c = currentPeriod(t);
    const idx = periodIndex(c.year, c.value, t);
    return [idx, idx];
  };

  const [spanStart, setSpanStart] = useState<number>(() => initialSpan(period.type)[0]);
  const [spanEnd, setSpanEnd] = useState<number>(() => initialSpan(period.type)[1]);
  const [viewYear, setViewYear] = useState<number>(() =>
    Math.min(curYear, Math.max((firstDate ? Number(firstDate.slice(0, 4)) - 1 : MIN_YEAR) + 1, period.allTime ? curYear : period.year))
  );

  // Day-mode draft
  const initRange = useMemo(() => periodRange(period), [period]);
  const [dayStart, setDayStart] = useState<string>(period.startDay || initRange.start);
  const [dayEnd, setDayEnd] = useState<string>(period.endDay || (initRange.end > today ? today : initRange.end));
  const [calRightYm, setCalRightYm] = useState<{ year: number; month: number }>(() => {
    const endIso = period.endDay || (initRange.end > today ? today : initRange.end);
    const y = Number(endIso.slice(0, 4)) || curYear;
    const m = Number(endIso.slice(5, 7)) || curMonth;
    if (y > curYear || (y === curYear && m > curMonth)) return { year: curYear, month: curMonth };
    return { year: y, month: m };
  });

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (boxRef.current?.contains(target) || anchorRef?.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchorRef, onClose]);

  const monthIdx = now.getMonth();
  const showLast3 = allowRange && monthIdx % 3 !== 0;
  const showLast12 = allowRange && monthIdx !== 0;
  const showYtd = allowRange && monthIdx !== 0;

  const entries = useMemo<PresetEntry[]>(() => {
    const out: PresetEntry[] = [
      { kind: "preset", name: "This Month" },
      { kind: "preset", name: "Last Month" },
    ];
    if (showLast3) out.push({ kind: "preset", name: "Last 3 Months" });
    if (showLast12) out.push({ kind: "preset", name: "Last 12 Months" });
    out.push({ kind: "divider" });
    out.push({ kind: "preset", name: "This Quarter" });
    out.push({ kind: "preset", name: "Last Quarter" });
    out.push({ kind: "divider" });
    out.push({ kind: "preset", name: "This Year" });
    out.push({ kind: "preset", name: "Last Year" });
    if (showYtd) out.push({ kind: "preset", name: "Year to Date" });
    if (allowRange) out.push({ kind: "preset", name: "Last 10 Years" });
    out.push({ kind: "divider" });
    if (allowRange) out.push({ kind: "preset", name: "All Time" });
    out.push({ kind: "preset", name: "Custom" });
    return out;
  }, [allowRange, showLast3, showLast12, showYtd]);

  const switchInterval = (next: DraftInterval) => {
    setDraftInterval(next);
    if (next === "day") {
      const r = periodRange(period);
      setDayStart(period.startDay || r.start);
      const clampedEnd = (period.endDay || r.end) > today ? today : period.endDay || r.end;
      setDayEnd(clampedEnd);
      const ey = Number(clampedEnd.slice(0, 4)) || curYear;
      const em = Number(clampedEnd.slice(5, 7)) || curMonth;
      setCalRightYm(ey > curYear || (ey === curYear && em > curMonth) ? { year: curYear, month: curMonth } : { year: ey, month: em });
      return;
    }
    const [s, e] = initialSpan(next);
    setSpanStart(s);
    setSpanEnd(e);
    const endYear = fromIndex(e, next).year;
    setViewYear(Math.min(curYear, Math.max(minYear + 1, endYear)));
  };

  // Kira' Me() (DateRangeSelector chunk, read 2026-11-26): clicking the range's first period or one after its end
  // moves the END there; clicking anything else (inside the range, its last period, or before it) moves the START
  // there. E.g. Q4 selected, click Q1 then Q3 -> Q3 to Q4.
  const onCellClick = (idx: number) => {
    if (!allowRange) {
      setSpanStart(idx);
      setSpanEnd(idx);
      return;
    }
    if (spanStart === idx || spanEnd < idx) {
      setSpanEnd(idx);
      return;
    }
    setSpanStart(idx);
  };

  const onDayClick = (iso: string) => {
    if (!allowRange) {
      setDayStart(iso);
      setDayEnd(iso);
      return;
    }
    if (dayStart === iso || dayEnd < iso) {
      setDayEnd(iso);
      return;
    }
    setDayStart(iso);
  };

  const dayValid = Boolean(dayStart && dayEnd && dayStart <= dayEnd);

  const applyCustom = () => {
    if (draftInterval === "day") {
      if (!dayValid) return;
      const endY = Number(dayEnd.slice(0, 4));
      const endM = Number(dayEnd.slice(5, 7));
      onSelect({ type: "month", year: endY, value: endM, startDay: dayStart, endDay: dayEnd });
      onClose();
      return;
    }
    const pt = draftInterval as PeriodType;
    const endP = fromIndex(spanEnd, pt);
    const count = Math.max(1, spanEnd - spanStart + 1);
    const next: Period = { type: pt, year: endP.year, value: endP.value, ...(count > 1 ? { count } : {}) };
    onSelect(next);
    onClose();
  };

  const leftCal = useMemo(() => {
    if (calRightYm.month === 1) return { year: calRightYm.year - 1, month: 12 };
    return { year: calRightYm.year, month: calRightYm.month - 1 };
  }, [calRightYm]);

  const stepCal = (delta: number) => {
    const idx = calRightYm.year * 12 + (calRightYm.month - 1) + delta;
    const ny = Math.floor(idx / 12);
    const nm = ((idx % 12) + 12) % 12 + 1;
    if (ny > curYear || (ny === curYear && nm > curMonth)) return;
    if (ny < MIN_YEAR) return;
    setCalRightYm({ year: ny, month: nm });
  };

  const renderYearGrid = (year: number, showPrev: boolean, showNext: boolean) => {
    const pt = draftInterval as "month" | "quarter";
    const items = pt === "month" ? SHORT_MONTHS : ["Q1", "Q2", "Q3", "Q4"];
    const maxAllowed = pt === "month" ? curMonth : curQuarter;
    return (
      <div className="kdr-year-col" key={year}>
        <div className="kdr-year-head">
          {showPrev ? (
            <button
              type="button"
              className="kdr-nav-btn left"
              aria-label="Previous year"
              onClick={() => setViewYear((y) => Math.max(minYear + 1, y - 1))}
            >
              <ChevronLeft size={16} />
            </button>
          ) : null}
          <span className="kdr-year-title">{year}</span>
          {showNext ? (
            <button
              type="button"
              className="kdr-nav-btn right"
              aria-label="Next year"
              onClick={() => setViewYear((y) => Math.min(curYear, y + 1))}
            >
              <ChevronRight size={16} />
            </button>
          ) : null}
        </div>
        <div className={`kdr-grid ${pt}`}>
          {items.map((lbl, i) => {
            const val = i + 1;
            const cellEnd = pt === "month" ? isoDate(year, val, new Date(Date.UTC(year, val, 0)).getUTCDate()) : isoDate(year, val * 3, new Date(Date.UTC(year, val * 3, 0)).getUTCDate());
            const disabled =
              year < minYear || year > curYear || (year === curYear && val > maxAllowed) || Boolean(firstDate && cellEnd < firstDate);
            const idx = periodIndex(year, val, pt);
            const selected = !disabled && idx >= spanStart && idx <= spanEnd;
            return (
              <button
                type="button"
                key={lbl}
                disabled={disabled}
                className={`kdr-cell ${selected ? "selected" : ""} ${disabled ? "disabled" : ""}`}
                onClick={() => !disabled && onCellClick(idx)}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderDayMonth = (ym: { year: number; month: number }, showPrev: boolean, showNext: boolean) => {
    const cells = monthGridCells(ym.year, ym.month);
    const canPrev = ym.year > MIN_YEAR || (ym.year === MIN_YEAR && ym.month > 1);
    const canNext = calRightYm.year < curYear || (calRightYm.year === curYear && calRightYm.month < curMonth);
    return (
      <div className="kdr-cal-month" key={`${ym.year}-${ym.month}`}>
        <div className="kdr-year-head">
          {showPrev && canPrev ? (
            <button type="button" className="kdr-nav-btn left" aria-label="Previous month" onClick={() => stepCal(-1)}>
              <ChevronLeft size={16} />
            </button>
          ) : null}
          <span className="kdr-year-title">{MONTH_NAMES[ym.month - 1]} {ym.year}</span>
          {showNext && canNext ? (
            <button type="button" className="kdr-nav-btn right" aria-label="Next month" onClick={() => stepCal(1)}>
              <ChevronRight size={16} />
            </button>
          ) : null}
        </div>
        <div className="kdr-cal-dow">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="kdr-grid day">
          {cells.map((d, i) => {
            if (!d) return <span key={`e-${i}`} className="kdr-day-blank" />;
            const iso = isoDate(ym.year, ym.month, d);
            const disabled = iso > today || Boolean(firstDate && iso < firstDate);
            const selected = !disabled && iso >= dayStart && iso <= dayEnd;
            const edge = selected && (iso === dayStart || iso === dayEnd);
            return (
              <button
                type="button"
                key={iso}
                disabled={disabled}
                className={`kdr-cell kdr-day ${selected ? "selected" : ""} ${edge ? "edge" : ""} ${disabled ? "disabled" : ""}`}
                onClick={() => !disabled && onDayClick(iso)}
              >
                {d}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const updatePos = useCallback(() => {
    const anchor = anchorRef?.current;
    const box = boxRef.current;
    if (!anchor || !box) return;
    const rect = anchor.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let top = rect.bottom + 4;
    let left = rect.left;
    if (left + w > window.innerWidth) {
      left = Math.max(8, window.innerWidth - w - 20);
    }
    if (top + h > window.innerHeight) {
      top = Math.max(8, window.innerHeight - h - 30);
    }
    setPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, [anchorRef]);

  useLayoutEffect(() => {
    updatePos();
    const box = boxRef.current;
    const ro = box && typeof ResizeObserver !== "undefined" ? new ResizeObserver(updatePos) : null;
    if (box && ro) ro.observe(box);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [updatePos, custom, draftInterval]);

  const posStyle: React.CSSProperties = pos
    ? { top: pos.top, left: pos.left }
    : { top: 0, left: 0, visibility: "hidden" };

  if (!custom) {
    return createPortal(
      <div className="kdr-popover kdr-presets" ref={boxRef} role="menu" style={posStyle}>
        <div className="kdr-preset-list">
          {entries.map((entry, idx) => {
            if (entry.kind === "divider") {
              return <div className="kdr-sep" key={`sep-${idx}`} role="separator" />;
            }
            if (entry.name === "Custom") {
              return (
                <button
                  type="button"
                  key="Custom"
                  className={`kdr-item kdr-custom-trigger ${period.startDay || (period.count && period.count > 1 && !["Last 3 Months", "Last 12 Months", "Last 10 Years"].some((n) => samePreset(period, presetPeriod(n)))) ? "active" : ""}`}
                  onClick={() => setCustom(true)}
                >
                  <div>Custom</div>
                  <ChevronRight size={16} />
                </button>
              );
            }
            const target = presetPeriod(entry.name);
            const active = samePreset(period, target);
            return (
              <button
                type="button"
                key={entry.name}
                role="menuitemradio"
                aria-checked={active}
                className={`kdr-item ${active ? "active" : ""}`}
                onClick={() => {
                  onSelect(target);
                  onClose();
                }}
              >
                <div>{entry.name}</div>
              </button>
            );
          })}
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div className="kdr-popover kdr-custom-wrap" ref={boxRef} role="dialog" aria-label="Custom period" style={posStyle}>
      <div className="kdr-custom">
        <button type="button" className="kdr-back-btn" onClick={() => setCustom(false)}>
          <ArrowLeft size={16} />
          <span>Back to presets</span>
        </button>

        <div className="kdr-toggle-group" role="tablist" aria-label="Period interval">
          {(["day", "month", "quarter", "year"] as DraftInterval[]).map((iv) => (
            <button
              type="button"
              key={iv}
              role="tab"
              aria-selected={draftInterval === iv}
              className={`kdr-toggle-btn ${draftInterval === iv ? "active" : ""}`}
              onClick={() => switchInterval(iv)}
            >
              {iv}
            </button>
          ))}
        </div>

        <div className="kdr-panes">
          {draftInterval === "day" && (
            <>
              {renderDayMonth(leftCal, true, false)}
              {renderDayMonth(calRightYm, false, true)}
            </>
          )}
          {(draftInterval === "month" || draftInterval === "quarter") && (
            <>
              {renderYearGrid(viewYear - 1, viewYear - 1 > (firstDate ? firstYear : MIN_YEAR), false)}
              {renderYearGrid(viewYear, false, viewYear < curYear)}
            </>
          )}
          {draftInterval === "year" && (
            <div className="kdr-year-col">
              <div className="kdr-grid year">
                {Array.from({ length: curYear - minYear + 1 }, (_, i) => minYear + i).map((yr) => {
                  const off = Boolean(firstDate && `${yr}-12-31` < firstDate);
                  const selected = !off && yr >= spanStart && yr <= spanEnd;
                  return (
                    <button
                      type="button"
                      key={yr}
                      disabled={off}
                      className={`kdr-cell ${selected ? "selected" : ""} ${off ? "disabled" : ""}`}
                      onClick={() => !off && onCellClick(yr)}
                    >
                      {yr}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="kdr-footer">
          <button type="button" className="kdr-btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="kdr-btn primary"
            disabled={draftInterval === "day" && !dayValid}
            onClick={applyCustom}
          >
            Set
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
