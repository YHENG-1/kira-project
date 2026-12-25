// The Ledger's dialogs, as Kira draws them (recorded 2026-11-15): Import Bank Transactions (456 wide),
// Import Journal Entry (488 wide, then a check step) and Download Financial Package (576 wide).
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DSvgBank,
  DSvgBarChartSquare02,
  DSvgBookEdit,
  DSvgBookOpen01,
  DSvgCalendar,
  DSvgChevronDown,
  DSvgClockRewind,
  DSvgDotpoints01,
  DSvgDownload01,
  DSvgFileDownload02,
  DSvgFilePlus03Solid,
  DSvgLineChartUp01,
  DSvgPieChart02,
} from "./KiraPageIcons";
import { KiraCheckbox } from "./KiraUI";
import { fileToBase64 } from "../graphql/bills";
import { JournalPreview, importBankStatement, importJournalEntries, importTemplates, previewJournalImport } from "../graphql/connections";
import "../ledger-dialogs.css";

function useEscape(onClose: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose, enabled]);
}

function saveTemplate(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function DropZone({
  file,
  accept,
  tall,
  onFile,
  children,
}: {
  file: File | null;
  accept: string;
  tall?: boolean;
  onFile: (f: File) => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`kld-drop ${tall ? "tall" : ""} ${over ? "over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFile(f);
      }}
    >
      <span className={`kld-drop-icon ${tall ? "circle" : ""}`}>
        <DSvgFilePlus03Solid size={26} />
      </span>
      {file ? (
        <div className="kld-file">
          <b>{file.name}</b>
          <button type="button" className="kld-link" onClick={() => ref.current?.click()}>
            Choose another file
          </button>
        </div>
      ) : (
        <div className="kld-drop-title">
          <button type="button" className="kld-link" onClick={() => ref.current?.click()}>
            Browse
          </button>{" "}
          or Drag &amp; Drop
        </div>
      )}
      <div className="kld-drop-hint">{children}</div>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Shell({
  width,
  icon,
  title,
  children,
  foot,
  onClose,
  busy,
}: {
  width: number;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  foot: React.ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  useEscape(onClose, !busy);
  return (
    <div className="kld-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="kld-dialog" style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="kld-head">
          {icon}
          <h2>{title}</h2>
        </div>
        <div className="kld-card">{children}</div>
        <div className="kld-foot">{foot}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Import Bank Transactions
export function ImportBankTransactionsDialog({
  accounts,
  onClose,
  onImported,
  onError,
}: {
  accounts: any[];
  onClose: () => void;
  onImported: (message: string) => void;
  onError: (message: string) => void;
}) {
  const banks = useMemo(() => accounts.filter((a) => (a.subtype === "bank" || a.subtype === "credit_card") && a.active !== false), [accounts]);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ok = /\.(pdf|png|jpe?g|csv)$/i.test(file?.name || "");

  async function run() {
    if (!file || !accountId) return;
    setBusy(true);
    setError("");
    try {
      const out = await importBankStatement(Number(accountId), file.name, await fileToBase64(file));
      const locked = out.skipped_locked ? ` ${out.skipped_locked} in locked months were skipped.` : "";
      onImported(`Imported ${out.imported} transaction${out.imported === 1 ? "" : "s"} into ${out.account_name}.${locked}`);
    } catch (e: any) {
      setError(e.message || "That file couldn't be imported.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell
      width={456}
      icon={<DSvgBank size={24} />}
      title="Import Bank Transactions"
      onClose={onClose}
      busy={busy}
      foot={
        <>
          <button type="button" className="kld-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="kld-primary" disabled={busy || !accountId || !file || !ok} onClick={run}>
            {busy ? "Importing…" : "Import Statement"}
          </button>
        </>
      }
    >
      <label className="kld-label" htmlFor="kld-category">
        Select Category
      </label>
      <div className="kld-select">
        <select id="kld-category" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={accountId ? "" : "empty"}>
          <option value="" disabled>
            Select category…
          </option>
          {banks.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <DSvgChevronDown size={16} />
      </div>
      <DropZone file={file} accept=".pdf,.png,.jpg,.jpeg,.csv,application/pdf,image/png,image/jpeg,text/csv" onFile={(f) => (setFile(f), setError(""))}>
        Upload a bank statement (PDF, JPG, PNG) or CSV file.
        <br />
        For the CSV format, use{" "}
        <button
          type="button"
          className="kld-template"
          onClick={() => importTemplates().then((t) => saveTemplate("Bank Feed CSV Import Template.csv", t.bank), (e) => onError(e.message))}
        >
          this template
        </button>
        .
      </DropZone>
      {file && !ok && <div className="kld-error">Upload a bank statement (PDF, JPG, PNG) or CSV file.</div>}
      {error && <div className="kld-error">{error}</div>}
    </Shell>
  );
}

// ---------------------------------------------------------------- Import Journal Entry
export function ImportJournalEntryDialog({
  onClose,
  onImported,
  onError,
}: {
  onClose: () => void;
  onImported: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<JournalPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const money = (v: number) => (v ? `RM ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "");

  async function next() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = await file.text();
      setText(body);
      setPreview(await previewJournalImport(body));
    } catch (e: any) {
      setError(e.message || "That CSV couldn't be read.");
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    setBusy(true);
    setError("");
    try {
      const out = await importJournalEntries(text);
      onImported(`Imported ${out.created} journal entr${out.created === 1 ? "y" : "ies"}.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell
      width={preview ? 720 : 488}
      icon={<DSvgBookEdit size={24} />}
      title="Import Journal Entry"
      onClose={onClose}
      busy={busy}
      foot={
        preview ? (
          <>
            <button type="button" className="kld-secondary" disabled={busy} onClick={() => setPreview(null)}>
              Back
            </button>
            <button type="button" className="kld-primary" disabled={busy || !preview.ok} onClick={run}>
              {busy ? "Importing…" : `Import ${preview.entries.length} Entr${preview.entries.length === 1 ? "y" : "ies"}`}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="kld-secondary" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="kld-primary" disabled={busy || !file || !/\.csv$/i.test(file.name)} onClick={next}>
              {busy ? "Checking…" : "Next"}
            </button>
          </>
        )
      }
    >
      {!preview ? (
        <>
          <DropZone file={file} tall accept=".csv,text/csv" onFile={(f) => (setFile(f), setError(""))}>
            CSV format template{" "}
            <button
              type="button"
              className="kld-template"
              onClick={() => importTemplates().then((t) => saveTemplate("Journal Entry CSV Import Template.csv", t.journal), (e) => onError(e.message))}
            >
              found here
            </button>
            .
          </DropZone>
          {file && !/\.csv$/i.test(file.name) && <div className="kld-error">Choose a CSV file.</div>}
        </>
      ) : (
        <div className="kld-review">
          <div className={`kld-review-sum ${preview.ok ? "ok" : "bad"}`}>
            {preview.ok
              ? `${preview.entries.length} entr${preview.entries.length === 1 ? "y" : "ies"} (${preview.line_count} lines) ready to book.`
              : "Fix these in the CSV, then import it again."}
          </div>
          {preview.entries.map((e, i) => (
            <div key={i} className="kld-entry">
              <div className="kld-entry-head">
                <b>{e.number || `Entry ${i + 1}`}</b>
                <span>{e.date}</span>
                <span className="kld-entry-memo">{e.memo}</span>
                <span>
                  {money(e.debit)} / {money(e.credit)}
                </span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Party</th>
                    <th>Debit</th>
                    <th>Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {e.lines.map((l) => (
                    <tr key={l.row} className={l.account_id ? "" : "bad"}>
                      <td>{l.account_name || l.category}</td>
                      <td>{l.description}</td>
                      <td>{l.party}</td>
                      <td>{money(l.debit)}</td>
                      <td>{money(l.credit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {e.errors.map((err) => (
                <div key={err} className="kld-error">
                  {err}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {error && <div className="kld-error">{error}</div>}
    </Shell>
  );
}

// ---------------------------------------------------------------- Download Financial Package
const PACKAGE_PARTS: { key: string; title: string; text: string; Icon: React.FC<{ size?: number }> }[] = [
  { key: "general_ledger", title: "General Ledger", text: "A detailed list of transactions grouped by category with ending balances", Icon: DSvgBookOpen01 },
  { key: "trial_balance", title: "Trial Balance", text: "Ledger accounts with focus on debit and credit balances", Icon: DSvgDotpoints01 },
  { key: "profit_and_loss", title: "Profit & Loss", text: "Breakdown of revenue, costs, and expenses incurred", Icon: DSvgBarChartSquare02 },
  { key: "balance_sheet", title: "Balance Sheet", text: "Breakdown of assets, liabilities, and shareholder equity", Icon: DSvgPieChart02 },
  { key: "cash_flows", title: "Cash Flows", text: "Breakdown of cash and cash equivalents entering or leaving", Icon: DSvgLineChartUp01 },
  { key: "ar_aging", title: "AR Aging", text: "Outstanding customer invoices grouped by how overdue they are", Icon: DSvgClockRewind },
  { key: "ap_aging", title: "AP Aging", text: "Unpaid vendor bills grouped by how overdue they are", Icon: DSvgClockRewind },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Kira' period choices, worked out from today. */
function presets(todayIso: string): { label: string; start: string; end: string }[] {
  const t = new Date(todayIso + "T00:00:00");
  const y = t.getFullYear();
  const m = t.getMonth();
  const q = Math.floor(m / 3);
  const first = (yy: number, mm: number) => new Date(yy, mm, 1);
  const last = (yy: number, mm: number) => new Date(yy, mm + 1, 0);
  return [
    { label: "This Month", start: iso(first(y, m)), end: iso(last(y, m)) },
    { label: "Last Month", start: iso(first(y, m - 1)), end: iso(last(y, m - 1)) },
    { label: "Last 3 Months", start: iso(first(y, m - 2)), end: iso(last(y, m)) },
    { label: "Last 12 Months", start: iso(first(y, m - 11)), end: iso(last(y, m)) },
    { label: "This Quarter", start: iso(first(y, q * 3)), end: iso(last(y, q * 3 + 2)) },
    { label: "Last Quarter", start: iso(first(y, q * 3 - 3)), end: iso(last(y, q * 3 - 1)) },
    { label: "This Year", start: iso(first(y, 0)), end: iso(last(y, 11)) },
    { label: "Last Year", start: iso(first(y - 1, 0)), end: iso(last(y - 1, 11)) },
    { label: "Year to Date", start: iso(first(y, 0)), end: todayIso },
    { label: "Last 10 Years", start: iso(first(y - 9, 0)), end: iso(last(y, 11)) },
    { label: "All Time", start: "1970-01-01", end: todayIso },
  ];
}

export function FinancialPackageDialog({
  today,
  start,
  end,
  periodLabel,
  onClose,
}: {
  today: string;
  start: string;
  end: string;
  periodLabel: string;
  onClose: () => void;
}) {
  const [range, setRange] = useState({ label: periodLabel, start, end });
  const [fmt, setFmt] = useState<"pdf" | "xlsx">("pdf");
  const [parts, setParts] = useState<string[]>(PACKAGE_PARTS.map((p) => p.key));
  const [periodOpen, setPeriodOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const options = useMemo(() => presets(today), [today]);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!periodOpen) return;
    const down = (e: MouseEvent) => popRef.current && !popRef.current.contains(e.target as Node) && setPeriodOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [periodOpen]);

  const download = () => {
    const q = new URLSearchParams({ start: range.start, end: range.end, format: fmt, parts: parts.join(",") });
    window.location.href = `/api/ledger/financial-package?${q}`;
    onClose();
  };

  return (
    <div className="kld-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="kld-dialog kld-fp" role="dialog" aria-modal="true" aria-label="Download Financial Package">
        <div className="kld-head fp">
          <DSvgFileDownload02 size={24} />
          <h2>Download Financial Package</h2>
        </div>
        <div className="kld-fp-band">
          <div className="kld-fp-period" ref={popRef}>
            <button type="button" aria-expanded={periodOpen} onClick={() => setPeriodOpen((v) => !v)}>
              <DSvgCalendar size={20} />
              {range.label}
              <DSvgChevronDown size={16} />
            </button>
            {periodOpen && (
              <div className="kld-fp-pop" role="listbox">
                {options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role="option"
                    aria-selected={range.label === o.label}
                    onClick={() => {
                      setRange(o);
                      setCustom(false);
                      setPeriodOpen(false);
                    }}
                  >
                    {o.label}
                  </button>
                ))}
                <button type="button" role="option" aria-selected={custom} onClick={() => setCustom(true)}>
                  Custom
                </button>
                {custom && (
                  <div className="kld-fp-custom">
                    <input type="date" aria-label="Start date" value={range.start} onChange={(e) => e.target.value && setRange((r) => ({ ...r, label: "Custom", start: e.target.value }))} />
                    <input type="date" aria-label="End date" value={range.end} onChange={(e) => e.target.value && setRange((r) => ({ ...r, label: "Custom", end: e.target.value }))} />
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="kld-fp-format" role="radiogroup" aria-label="Format">
            {(
              [
                ["pdf", "PDF"],
                ["xlsx", "Excel"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={fmt === k} className={fmt === k ? "on" : ""} onClick={() => setFmt(k)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="kld-fp-list">
          {PACKAGE_PARTS.map((p) => (
            <div key={p.key} className="kld-fp-row">
              <span className="kld-fp-icon">
                <p.Icon size={20} />
              </span>
              <span className="kld-fp-text">
                <b>{p.title}</b>
                <small>{p.text}</small>
              </span>
              <KiraCheckbox
                aria-label={p.title}
                checked={parts.includes(p.key)}
                onChange={(on) => setParts((cur) => (on ? PACKAGE_PARTS.map((x) => x.key).filter((k) => k === p.key || cur.includes(k)) : cur.filter((k) => k !== p.key)))}
              />
            </div>
          ))}
        </div>
        <div className="kld-foot">
          <button type="button" className="kld-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="kld-primary" disabled={!parts.length || range.end < range.start} onClick={download}>
            <DSvgDownload01 size={20} />
            Download
          </button>
        </div>
      </div>
    </div>
  );
}
