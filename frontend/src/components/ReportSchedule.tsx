// Kira' accounting settings cards (Firm Settings → Accounting, and a client's Settings → Accounting), read from
// Kira' code and measured live 2026-11-20: "Number format" (Negative numbers) and "Scheduled reports" — Monthly /
// Quarterly, each with Auto-create draft, Auto-publish draft (day) and Auto-publish final (day). Shared by the firm
// pages (org chunk) and the books' Settings, so it brings its own styles.
import React, { useEffect, useRef, useState } from "react";
import { DSvgCalendar } from "./KiraPageIcons";
import "./report-schedule.css";

export type Interval = "month" | "quarter";
export interface Schedule {
  auto_create_draft: boolean;
  auto_publish_draft: boolean;
  auto_publish_draft_day: number;
  auto_publish_final: boolean;
  auto_publish_final_day: number;
}
export type Schedules = Record<Interval, Schedule>;
export type NegativeFormat = "minus" | "parentheses";

/** dayjs "Do": 1st, 2nd, 3rd, 4th … 21st, 22nd, 23rd. */
export const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
};

// ---------------------------------------------------------------- Number format
export const NumberFormatCard: React.FC<{
  value: NegativeFormat | "default";
  /** a client's: what "Use firm default" shows */
  inherited?: NegativeFormat;
  disabled?: boolean;
  error?: boolean;
  onChange: (v: NegativeFormat | "default") => void;
}> = ({ value, inherited, disabled, error, onChange }) => (
  <section className="rs-card">
    <div className="rs-head">
      <h2>Number format</h2>
    </div>
    <fieldset className="rs-fields">
      <div className="rs-row">
        <div className="rs-text">
          <div className="rs-label">Negative numbers</div>
          <div className="rs-help">
            Choose how negative numbers appear.
            <br />
            Existing precision is preserved.
          </div>
        </div>
        <select
          className="rs-select"
          aria-label="Negative numbers"
          value={value === "default" && !inherited ? "minus" : value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as NegativeFormat | "default")}
        >
          {inherited && <option value="default">Use firm default: {inherited === "parentheses" ? "(436)" : "-436"}</option>}
          <option value="minus">Minus sign: -436, -RM 436.00, -12%</option>
          <option value="parentheses">Parentheses: (436), (RM 436.00), (12%)</option>
        </select>
      </div>
    </fieldset>
    {error && (
      <div role="alert" className="rs-alert">
        Number format could not be loaded or saved. Please try again.
      </div>
    )}
  </section>
);

// ---------------------------------------------------------------- small controls
/** Kira' Toggle, size small: 48x24, an 18px knob. */
const Toggle: React.FC<{ on: boolean; disabled?: boolean; label: string; onChange: (v: boolean) => void }> = ({ on, disabled, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    className="rs-toggle"
    data-on={on || undefined}
    data-disabled={disabled || undefined}
    onClick={() => onChange(!on)}
  >
    <span />
  </button>
);

const Override = () => <span className="rs-pill">Override</span>;

/** Kira' day picker for a schedule: "8th of the month" ▸ a "Day of the Month" grid (July 2024's), days after the
 *  28th and up to `after` disabled. */
const DayPicker: React.FC<{ label: string; day: number; after: number; disabled?: boolean; onChange: (d: number) => void }> = ({
  label,
  day,
  after,
  disabled,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  // July 2024 starts on a Monday; weeks start on Sunday, so one blank first.
  const cells: (number | null)[] = [null, ...Array.from({ length: 31 }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  return (
    <div className="rs-day-wrap" ref={box}>
      <button type="button" className="rs-day" aria-label={label} disabled={disabled} onClick={() => setOpen((v) => !v)}>
        <div>{ordinal(day)} of the month</div>
        <DSvgCalendar size={20} />
      </button>
      {open && (
        <div className="rs-cal" role="dialog" aria-label="Day of the Month">
          <div className="rs-cal-caption">Day of the Month</div>
          <table className="rs-cal-grid" role="grid">
            <tbody>
              {weeks.map((w, i) => (
                <tr key={i}>
                  {w.map((d, j) => (
                    <td key={j}>
                      {d && (
                        <button
                          type="button"
                          className={d === day ? "on" : ""}
                          disabled={d > 28 || d <= after}
                          aria-pressed={d === day}
                          onClick={() => {
                            onChange(d);
                            setOpen(false);
                          }}
                        >
                          {d}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Scheduled reports
export const ScheduledReportsCard: React.FC<{
  schedules: Schedules | null;
  /** a client's: the firm's schedules, so differences read "Override" */
  firmSchedules?: Schedules;
  /** saves one interval's changes; resolves with the saved schedules */
  onSave: (interval: Interval, changes: Partial<Schedule>) => Promise<Schedules>;
  loadError?: boolean;
  headerAction?: React.ReactNode;
}> = ({ schedules, firmSchedules, onSave, loadError, headerAction }) => {
  const [interval, setInterval] = useState<Interval>("month");
  const [local, setLocal] = useState<Schedules | null>(schedules);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => setLocal(schedules), [schedules]);
  const s = local?.[interval];
  const g = firmSchedules?.[interval];
  const word = interval === "month" ? "month" : "quarter";
  const set = async (changes: Partial<Schedule>) => {
    if (!local || !s) return;
    const next = { ...s, ...changes };
    if (!next.auto_create_draft) next.auto_publish_draft = next.auto_publish_final = false;
    const before = local;
    setLocal({ ...local, [interval]: next }); // Kira saves optimistically
    setSaving(true);
    setSaveError(false);
    try {
      setLocal(await onSave(interval, next));
    } catch {
      setLocal(before);
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };
  const busy = !local || saving || !!loadError;
  const draftOn = !!s && s.auto_create_draft && s.auto_publish_draft;
  const finalOn = !!s && s.auto_create_draft && s.auto_publish_final;
  return (
    <section className="rs-card">
      <div className="rs-head">
        <h2>Scheduled reports</h2>
        {headerAction}
      </div>
      <div className="rs-desc">Set up monthly and quarterly reports. Each schedule runs independently.</div>
      <div className="rs-tabs" role="radiogroup" aria-label="Report schedule">
        {(["month", "quarter"] as Interval[]).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            data-state={interval === i ? "on" : "off"}
            onClick={() => setInterval(i)}
          >
            {i === "month" ? "Monthly" : "Quarterly"}
            <span>{local?.[i].auto_create_draft ? "On" : "Off"}</span>
          </button>
        ))}
      </div>
      <div className="rs-desc">For each completed {word}.</div>
      <fieldset className="rs-fields rs-schedule" disabled={busy}>
        <div className="rs-row">
          <div className="rs-text">
            <div className="rs-label">
              <div>Auto-create draft</div>
              <Toggle
                on={!!s?.auto_create_draft}
                label="Auto-create draft"
                disabled={busy}
                onChange={(v) => void set(v ? { auto_create_draft: true } : { auto_create_draft: false, auto_publish_draft: false, auto_publish_final: false })}
              />
              {g && s && s.auto_create_draft !== g.auto_create_draft && <Override />}
            </div>
            <div className="rs-help">
              Create a report for the completed {word} on the first day of the next {word}, ready for you to edit.
            </div>
          </div>
        </div>
        <div className="rs-row">
          <div className="rs-text">
            <div className="rs-label">
              <div>Auto-publish draft</div>
              <Toggle on={draftOn} label="Auto-publish draft" disabled={busy || !s?.auto_create_draft} onChange={(v) => void set({ auto_publish_draft: v })} />
              {g && s && (s.auto_publish_draft !== g.auto_publish_draft || s.auto_publish_draft_day !== g.auto_publish_draft_day) && <Override />}
            </div>
            <div className="rs-help">Share the draft with your clients for review.</div>
          </div>
          <DayPicker
            label="Day to publish the draft"
            day={s?.auto_publish_draft_day ?? 8}
            after={1}
            disabled={busy || !draftOn}
            onChange={(d) => {
              const c: Partial<Schedule> = { auto_publish_draft_day: d };
              if ((s?.auto_publish_final_day ?? 15) <= d) c.auto_publish_final_day = d < 28 ? d + 1 : 28;
              void set(c);
            }}
          />
        </div>
        <div className="rs-row">
          <div className="rs-text">
            <div className="rs-label">
              <div>Auto-publish final</div>
              <Toggle on={finalOn} label="Auto-publish final" disabled={busy || !s?.auto_create_draft} onChange={(v) => void set({ auto_publish_final: v })} />
              {g && s && (s.auto_publish_final !== g.auto_publish_final || s.auto_publish_final_day !== g.auto_publish_final_day) && <Override />}
            </div>
            <div className="rs-help">Share the final report with your clients.</div>
          </div>
          <DayPicker
            label="Day to publish the final report"
            day={s?.auto_publish_final_day ?? 15}
            after={s?.auto_publish_draft ? s.auto_publish_draft_day : 1}
            disabled={busy || !finalOn}
            onChange={(d) => void set({ auto_publish_final_day: d })}
          />
        </div>
      </fieldset>
      {loadError && (
        <div role="alert" className="rs-alert">
          Report scheduling settings could not be loaded.
        </div>
      )}
      {saveError && (
        <div role="alert" className="rs-alert">
          The schedule could not be saved. Please try again.
        </div>
      )}
    </section>
  );
};
