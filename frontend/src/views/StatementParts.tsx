// Kira' Statements page parts (captured on the demo client 2026-11-20): the statement table built by the server
// (`POST /api/statements/table`, backend/app/report_builder.py statement_table) and the Statement Options panel —
// Drill down by, Number Format, Show trendline, <Interval> Breakdown (# of <intervals>, Variance), <Interval> over
// <Interval>, Show total, % of income, % of total, Year over Year, Year to Date (YTD).
import React from "react";
import { Check } from "lucide-react";
import { CopyableAmount } from "../components/CopyableAmount";
import { fmtCents, fmtWhole } from "../api";
import { DimensionChooser } from "./ReportPickers";
import "../components/report-schedule.css";
import "./report-builder.css";

export type Interval = "month" | "quarter" | "year";
export interface TableOptions {
  drill_by: "" | "department" | "location";
  drill_ids: number[];
  hide_other: boolean;
  hide_unassigned: boolean;
  number_format: "rounded" | "decimal";
  trendline: boolean;
  breakdown: boolean;
  count: number;
  variance: "none" | "percent" | "average";
  pop: boolean;
  show_total: boolean;
  pct_income: boolean;
  pct_total: boolean;
  yoy: boolean;
  ytd: boolean;
}
export interface TableColumn {
  label: string;
  kind: "value" | "pct";
  start?: string;
  end?: string;
}
export interface TableRow {
  key: string;
  code: string;
  name: string;
  account_id?: number | null;
  values: (number | null)[];
  trend?: number[] | null;
}
export interface TableBlock {
  type: "section" | "summary";
  key: string;
  title: string;
  highlight?: boolean;
  values: (number | null)[];
  trend?: number[] | null;
  rows?: TableRow[];
}
export interface StatementTableData {
  columns: TableColumn[];
  blocks: TableBlock[];
  drill_by: string;
  start: string;
  end: string;
  labels: { breakdown: string; count: string; average: string; pop: string };
}

/** Kira' period buttons in the card head: 1mo 3mo 6mo 12mo, 1qtr 2qtr 4qtr 8qtr, 1yr 2yr 3yr 5yr. */
export const COUNT_CHOICES: Record<Interval, number[]> = { month: [1, 3, 6, 12], quarter: [1, 2, 4, 8], year: [1, 2, 3, 5] };
export const COUNT_UNIT: Record<Interval, string> = { month: "mo", quarter: "qtr", year: "yr" };
export const DEFAULT_COUNT: Record<Interval, number> = { month: 3, quarter: 4, year: 3 };
export const defaultTableOptions = (interval: Interval): TableOptions => ({
  drill_by: "",
  drill_ids: [],
  hide_other: false,
  hide_unassigned: false,
  number_format: "rounded",
  trendline: false,
  breakdown: true,
  count: DEFAULT_COUNT[interval],
  variance: "average",
  pop: false,
  show_total: false,
  pct_income: false,
  pct_total: false,
  yoy: false,
  ytd: false,
});

const Sparkline: React.FC<{ values?: number[] | null }> = ({ values }) => {
  if (!values || values.length < 2) return <span />;
  const w = 56,
    h = 16;
  const min = Math.min(...values),
    max = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${max === min ? h / 2 : h - ((v - min) / (max - min)) * h}`).join(" ");
  return (
    <svg className="sp-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.3} />
    </svg>
  );
};

/** Kira' changes: green when it's good news (more revenue, less spend), orange when not; small ones faded. */
const COSTS = new Set(["cogs", "opex", "other_expense", "liabilities"]);
const pctCell = (v: number | null | undefined, blockKey: string, change: boolean) => {
  if (v === null || v === undefined) return <span className="sp-pct none">-</span>;
  const text = Math.abs(v) >= 1000 ? `${v > 0 ? "+" : ""}${(v / 1000).toFixed(1)}K%` : `${v > 0 ? "+" : ""}${Math.round(v)}%`;
  if (!change) return <span className="sp-pct">{`${Math.round(v * 10) / 10}%`}</span>;
  const good = COSTS.has(blockKey) ? v < 0 : v > 0;
  return <span className={`sp-pct ${v === 0 ? "" : good ? "good" : "bad"} ${Math.abs(v) >= 20 ? "strong" : ""}`}>{text}</span>;
};

export const StatementTable: React.FC<{
  data: StatementTableData;
  density: "summary" | "sections" | "detail";
  decimal: boolean;
  trendline: boolean;
  showCodes: boolean;
  /** Opens a category's transactions for a value column's dates. */
  onCell: (accountId: number, label: string, start?: string, end?: string) => void;
}> = ({ data, density, decimal, trendline, showCodes, onCell }) => {
  const money = (v: number | null | undefined) => (v === null || v === undefined ? "-" : decimal ? fmtCents(v) : fmtWhole(v));
  const style = { "--sp-cols": data.columns.length, "--sp-col-w": decimal ? "96px" : "75px" } as React.CSSProperties;
  const cells = (values: (number | null)[], row: TableRow | undefined, trend: number[] | null | undefined, blockKey: string) => (
    <>
      {trendline && (
        <span className="sp-trend">
          <Sparkline values={trend} />
        </span>
      )}
      {data.columns.map((c, i) =>
        c.kind === "pct" ? (
          <span key={i} className="sp-cell">
            {pctCell(values[i], blockKey, c.label !== "% of Income" && c.label !== "% of Total")}
          </span>
        ) : (
          <span
            key={i}
            className={`sp-cell ${row?.account_id ? "link" : ""}`}
            onClick={row?.account_id ? () => onCell(row.account_id!, `${row.name} (${c.label})`, c.start, c.end) : undefined}
          >
            {values[i] === null || values[i] === undefined ? "-" : <CopyableAmount placement="overlay" copyText={Number(values[i]).toFixed(2)}>{money(values[i])}</CopyableAmount>}
          </span>
        )
      )}
    </>
  );
  return (
    <div className="sp-scroll">
      <div className={`sp-table ${trendline ? "with-trend" : ""}`} style={style}>
        <div className="sp-row sp-columns">
          <span />
          {trendline && <span />}
          {data.columns.map((c, i) => (
            <span key={i} className="sp-cell">
              {c.label}
            </span>
          ))}
        </div>
        {data.blocks.map((b) => {
          if (b.type === "summary")
            return (
              <div key={b.key} className={`sp-row sp-summary ${b.highlight ? "strong" : ""}`}>
                <span className="sp-name">{b.title.toUpperCase()}</span>
                {cells(b.values, undefined, b.trend, b.key)}
              </div>
            );
          if (!b.rows?.length || density === "summary") return null;
          return (
            <React.Fragment key={b.key}>
              {density === "detail" && (
                <>
                  <div className="sp-row sp-section">
                    <span className="sp-name">{b.title.toUpperCase()}</span>
                  </div>
                  {b.rows.map((r) => (
                    <div key={r.key} className={`sp-row sp-account ${r.account_id ? "link" : ""}`}>
                      <span className="sp-name" onClick={r.account_id ? () => onCell(r.account_id!, r.name, data.start, data.end) : undefined}>
                        {showCodes && r.code && <span className="sp-code">{r.code}</span>}
                        {r.name}
                      </span>
                      {cells(r.values, r, r.trend, b.key)}
                    </div>
                  ))}
                </>
              )}
              <div className="sp-row sp-total">
                <span className="sp-name">TOTAL {b.title.toUpperCase()}</span>
                {cells(b.values, undefined, b.trend, b.key)}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

const Toggle: React.FC<{ label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }> = ({ label, on, disabled, onChange }) => (
  <div className={`sp-opt ${disabled ? "disabled" : ""}`}>
    <span>{label}</span>
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="rs-toggle" data-on={on ? "" : undefined} data-disabled={disabled ? "" : undefined} onClick={() => onChange(!on)}>
      <span />
    </button>
  </div>
);

const Select: React.FC<{ label: string; value: string; options: [string, string][]; onChange: (v: string) => void; nested?: boolean }> = ({ label, value, options, onChange, nested }) => (
  <div className={`sp-opt ${nested ? "nested" : ""}`}>
    <span>{label}</span>
    <select className="rb-uselect" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </select>
  </div>
);

export const StatementOptionsPanel: React.FC<{
  kind: "profit_and_loss" | "balance_sheet" | "cash_flow";
  options: TableOptions;
  labels: StatementTableData["labels"];
  hasDimensions: { department: boolean; location: boolean };
  basis?: "accrual" | "cash";
  onBasis?: (b: "accrual" | "cash") => void;
  onChange: (patch: Partial<TableOptions>) => void;
  onClose: () => void;
}> = ({ kind, options: o, labels, hasDimensions, basis, onBasis, onChange, onClose }) => {
  const pnl = kind === "profit_and_loss";
  const drilling = pnl && !!o.drill_by;
  return (
    <aside className="st-options-drawer sp-options" aria-label="Statement Options">
      <div className="sp-options-head">
        <b>Statement Options</b>
        <button type="button" className="sp-done" aria-label="Done" onClick={onClose}>
          <Check size={18} strokeWidth={1.8} />
        </button>
      </div>
      <div className="sp-options-body">
        {pnl && (
          <Select
            label="Drill down by"
            value={o.drill_by}
            options={[["", "None"], ...(hasDimensions.department ? [["department", "Department"] as [string, string]] : []), ...(hasDimensions.location ? [["location", "Location"] as [string, string]] : [])]}
            onChange={(v) => onChange({ drill_by: v as TableOptions["drill_by"], drill_ids: [] })}
          />
        )}
        {drilling && (
          <div className="sp-nested">
            <DimensionChooser kind={o.drill_by as "department" | "location"} chosen={o.drill_ids} hideOther={o.hide_other} hideUnassigned={o.hide_unassigned} onChange={(p) => onChange(p as Partial<TableOptions>)} />
          </div>
        )}
        <Select label="Number Format" value={o.number_format} options={[["rounded", "Rounded"], ["decimal", "Decimal"]]} onChange={(v) => onChange({ number_format: v as "rounded" | "decimal" })} />
        <Toggle label="Show trendline" on={o.trendline} onChange={(v) => onChange({ trendline: v })} />
        <Toggle label={labels.breakdown} on={o.breakdown && !drilling} disabled={drilling} onChange={(v) => onChange({ breakdown: v })} />
        {o.breakdown && !drilling && (
          <div className="sp-nested">
            <Select label={labels.count} value={String(o.count)} options={[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [String(n), String(n)])} onChange={(v) => onChange({ count: Number(v) })} />
            <Select label="Variance" value={o.variance} options={[["none", "None"], ["percent", "Percent"], ["average", labels.average]]} onChange={(v) => onChange({ variance: v as TableOptions["variance"] })} />
          </div>
        )}
        <Toggle label={labels.pop} on={o.pop} disabled={drilling} onChange={(v) => onChange({ pop: v })} />
        {kind !== "balance_sheet" && <Toggle label="Show total" on={o.show_total} disabled={drilling || !o.breakdown} onChange={(v) => onChange({ show_total: v })} />}
        {pnl && <Toggle label="Show percentage of income" on={o.pct_income} disabled={drilling} onChange={(v) => onChange({ pct_income: v })} />}
        {kind !== "cash_flow" && <Toggle label="Show percentage of total" on={o.pct_total} disabled={drilling} onChange={(v) => onChange({ pct_total: v })} />}
        <Toggle label="Year over Year" on={o.yoy} disabled={drilling} onChange={(v) => onChange({ yoy: v })} />
        {kind !== "balance_sheet" && <Toggle label="Year to Date (YTD)" on={o.ytd} disabled={drilling} onChange={(v) => onChange({ ytd: v })} />}
        {basis && onBasis && kind !== "cash_flow" && (
          <Select label="Accounting basis" value={basis} options={[["accrual", "Accrual"], ["cash", "Cash"]]} onChange={(v) => onBasis(v as "accrual" | "cash")} />
        )}
      </div>
    </aside>
  );
};
