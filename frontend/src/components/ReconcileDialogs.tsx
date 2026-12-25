import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  Flag,
  Landmark,
  Maximize,
  Minus,
  MousePointer2,
  Plus,
  Scale,
  Wand2,
  Zap,
} from "lucide-react";
import { ApiError, fmtCents } from "../api";
import { periodRange } from "../routing";

export const longMonth = (m: string) =>
  new Date(`${m}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export function statementDate(month: string, format: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" }) {
  const end = periodRange({ type: "month", year: Number(month.slice(0, 4)), value: Number(month.slice(5)) }).end;
  return new Date(`${end}T00:00:00`).toLocaleDateString("en-US", format);
}

const numberText = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const parseMoney = (text: string): number | null => {
  const cleaned = text.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
};

const ROWS_PER_PAGE = 16;

/** The statement as Kira read it, laid out like the page it came from. */
export const StatementSheet: React.FC<{ detail: any; page?: number }> = ({ detail, page = 0 }) => {
  const rows = detail.statement.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE);
  const missing = new Set(detail.statement_only.map((s: any) => s.index));
  const range = `${statementDate(detail.month, { month: "short", day: "numeric" }).replace(/\d+$/, "1")} - ${statementDate(detail.month, { month: "short", day: "numeric", year: "numeric" })}`;
  return (
    <div className="rc-sheet">
      <div className="rc-sheet-head">
        <div>
          <b>{detail.account.name}</b>
          <small>Account #{detail.account.code}</small>
        </div>
        <div className="rc-sheet-right">
          <b>Account Statement</b>
          <small>{range}</small>
          <small>{detail.statement_name}</small>
        </div>
      </div>
      <div className="rc-sheet-body">
        <h4>SUMMARY</h4>
        <div className="rc-sheet-summary">
          {(
            [
              ["Opening Balance", detail.bank.opening],
              ["Closing Balance", detail.bank.closing],
              ["Deposits", detail.bank.deposits],
              ["Withdrawals", detail.bank.withdrawals],
            ] as const
          ).map(([label, value]) => (
            <span key={label}>
              <small>{label}</small>
              <b>{value === null ? "-" : fmtCents(value)}</b>
            </span>
          ))}
        </div>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Date</th>
              <th className="num">Amount</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r: any) => (
              <tr key={r.index} className={missing.has(r.index) ? "missing" : "matched"}>
                <td>{r.party || "-"}</td>
                <td>{r.date}</td>
                <td className="num">{fmtCents(r.amount)}</td>
                <td className="num">{r.balance === null ? "-" : fmtCents(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** One page of an uploaded PDF, with what Kira read from it highlighted. */
export const StatementPage: React.FC<{ detail: any; page?: number }> = ({ detail, page = 0 }) => (
  <div className="rc-pdf-page">
    <img
      alt={`Page ${page + 1} of ${detail.statement_name}`}
      src={`/api/reconciliations/${detail.account.id}/${detail.month}/statement/page/${page}.png`}
    />
    {detail.statement_marks
      .filter((m: any) => m.page === page)
      .map((m: any, i: number) => (
        <i
          key={i}
          className={`rc-pdf-mark ${m.kind}`}
          style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }}
        />
      ))}
  </div>
);

const StatementPreview: React.FC<{ detail: any }> = ({ detail }) => {
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(0);
  const isPdf = detail.statement_pages > 0;
  const pages = isPdf ? detail.statement_pages : Math.max(1, Math.ceil(detail.statement.length / ROWS_PER_PAGE));
  return (
    <div className="rc-preview">
      <div className="rc-preview-tools">
        <div>
          <button type="button" title="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.25))}>
            <Plus size={18} />
          </button>
          <button type="button" title="Fit to page" onClick={() => setZoom(1)}>
            <Maximize size={15} />
          </button>
          <button type="button" title="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
            <Minus size={18} />
          </button>
        </div>
        <div>
          <button type="button" title="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            <ArrowUp size={16} />
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button type="button" title="Next page" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
            <ArrowDown size={16} />
          </button>
        </div>
      </div>
      <div className="rc-preview-page">
        <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}>
          {isPdf ? <StatementPage detail={detail} page={page} /> : <StatementSheet detail={detail} page={page} />}
        </div>
      </div>
    </div>
  );
};

/** Start Manually, Start Reconciliation and Reconfigure all use this form. */
export const StatementDetailsModal: React.FC<{
  accounts: any[];
  month: string;
  accountId: number | null;
  detail?: any;
  isStart: boolean;
  readOnly?: boolean;
  onCancel: () => void;
  onSubmit: (accountId: number, figures: any) => Promise<void>;
}> = ({ accounts, month, accountId, detail, isStart, readOnly, onCancel, onSubmit }) => {
  const initial = detail?.bank;
  const [account, setAccount] = useState<string>(accountId ? String(accountId) : "");
  const [closing, setClosing] = useState(numberText(initial?.closing));
  const [deposits, setDeposits] = useState(numberText(initial?.deposits));
  const [withdrawals, setWithdrawals] = useState(numberText(initial?.withdrawals));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const figures = {
      closing: parseMoney(closing),
      deposits: parseMoney(deposits),
      withdrawals: parseMoney(withdrawals),
      // The form has no opening balance. One read from a file only holds while
      // the ending balance it was worked out from stands.
      opening: parseMoney(closing) === (initial?.closing ?? null) ? initial?.opening ?? null : null,
    };
    if (Object.values(figures).some((v) => Number.isNaN(v))) {
      setError("Enter amounts as numbers, like 1250.50.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(Number(account), figures);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't work. Try again.");
      setBusy(false);
    }
  }

  const title = isStart ? "Start Reconciliation" : readOnly ? "Statement Details" : "Reconfigure Reconciliation";
  const hasSheet = Boolean(detail?.statement?.length || detail?.statement_pages);
  return createPortal(
    <div className="rc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      {hasSheet && <StatementPreview detail={detail} />}
      <form className="rc-dialog wide" role="dialog" aria-label={title} onSubmit={submit}>
        <div className="rc-dialog-band">
          <Scale size={20} strokeWidth={1.7} />
          {title}
        </div>
        <div className="rc-dialog-card rc-form">
          <div className="rc-form-title">Enter Statement Details</div>
          <label>
            Category
            <span className="rc-input icon">
              <Landmark size={16} strokeWidth={1.7} />
              <select required disabled={!isStart} value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">Select Category</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label>
            Statement Date
            <span className="rc-input">
              <input value={statementDate(month)} disabled readOnly />
              <CalendarDays size={16} strokeWidth={1.7} />
            </span>
          </label>
          <label>
            Statement Ending Balance
            <span className="rc-input">
              <input
                className="num"
                required
                disabled={readOnly}
                inputMode="decimal"
                autoFocus
                value={closing}
                onChange={(e) => setClosing(e.target.value)}
              />
            </span>
          </label>
          <label>
            <span>
              Deposits <em>(Optional)</em>
            </span>
            <span className="rc-input">
              <input
                className="num"
                disabled={readOnly}
                inputMode="decimal"
                value={deposits}
                onChange={(e) => setDeposits(e.target.value)}
              />
            </span>
          </label>
          <label>
            <span>
              Withdrawals <em>(Optional)</em>
            </span>
            <span className="rc-input">
              <input
                className="num"
                disabled={readOnly}
                inputMode="decimal"
                value={withdrawals}
                onChange={(e) => setWithdrawals(e.target.value)}
              />
            </span>
          </label>
          {error && <div className="rc-dialog-error" role="alert">{error}</div>}
        </div>
        <div className="rc-dialog-foot">
          <button type="button" className="rc-pill" onClick={onCancel}>
            {readOnly ? "Close" : "Cancel"}
          </button>
          {!readOnly && (
            <button type="submit" className="rc-pill teal" disabled={busy}>
              {isStart ? "Build Reconciliation" : "Reconfigure"}
            </button>
          )}
        </div>
      </form>
    </div>,
    document.body
  );
};

export const FinalizeDialog: React.FC<{
  detail: any;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}> = ({ detail, onCancel, onConfirm }) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const diff = (bank: number | null, ledger: number) =>
    bank === null ? null : Math.round((bank - ledger) * 100) / 100;
  const ending = diff(detail.bank.closing, detail.ledger.closing);
  const shown = (v: number | null) => (v === null ? "-" : fmtCents(v));

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work. Try again.");
      setBusy(false);
    }
  }

  return createPortal(
    <div className="rc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="rc-dialog" role="dialog" aria-label="Finalize Reconciliation">
        <div className="rc-dialog-band">
          <Scale size={20} strokeWidth={1.7} />
          Finalize Reconciliation
        </div>
        <div className="rc-dialog-card rc-final-acct">
          <Landmark size={24} strokeWidth={1.5} />
          <span>
            <b>{detail.account.name}</b>
            <small>{statementDate(detail.month, { month: "short", day: "numeric", year: "numeric" })}</small>
          </span>
        </div>
        <div className="rc-dialog-card rc-final-diff">
          {detail.balanced ? (
            <CheckCircle2 size={28} strokeWidth={1.5} className="ok" />
          ) : (
            <AlertTriangle size={28} strokeWidth={1.5} className="bad" />
          )}
          <div>
            <small>Unreconciled Difference:</small>
            <b>{shown(ending)}</b>
            <p>
              <span>Withdrawals Difference:</span>
              <em>
                {shown(detail.bank.withdrawals === null ? null : diff(detail.ledger.withdrawals, detail.bank.withdrawals))}
              </em>
            </p>
            <p>
              <span>Deposits Difference:</span>
              <em>{shown(diff(detail.bank.deposits, detail.ledger.deposits))}</em>
            </p>
          </div>
        </div>
        {error && <div className="rc-dialog-error pad" role="alert">{error}</div>}
        <div className="rc-dialog-foot">
          <button type="button" className="rc-pill" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="rc-pill teal" disabled={busy} onClick={confirm}>
            Finalize
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

const WELCOME_STEPS = [
  {
    Icon: MousePointer2,
    title: "Upload statement to start",
    text: "Drag & drop anywhere, attach to a specific category, or upload to Vault",
  },
  {
    Icon: Zap,
    title: "Sit back while Kira reconciles for you",
    text: "View an in-depth comparison of your statement to the activity in your ledger",
  },
  {
    Icon: Flag,
    title: "Review flags for anything that needs your attention",
    text: "Easily take action to add missing transactions, evaluate date mismatches, and more",
  },
];

const WELCOME_KEY = "kira.reconciliationsWelcomed";

export function wasWelcomed() {
  try {
    return localStorage.getItem(WELCOME_KEY) === "1";
  } catch {
    return false;
  }
}

export async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Turns a dropped or chosen file into the statement upload body. */
export async function statementBody(file: File): Promise<string | null> {
  if (/\.csv$/i.test(file.name)) {
    return JSON.stringify({ filename: file.name, csv_text: await file.text() });
  }
  if (/\.(pdf|png|jpe?g)$/i.test(file.name)) {
    return JSON.stringify({ filename: file.name, file_base64: await fileBase64(file) });
  }
  return null;
}

/** Asks which account a statement belongs to, when its name and contents don't say. */
export const AccountPickerDialog: React.FC<{
  filename: string;
  accounts: any[];
  onPick: (accountId: number) => void;
  onSkip: () => void;
}> = ({ filename, accounts, onPick, onSkip }) =>
  createPortal(
    <div className="rc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onSkip()}>
      <div className="rc-dialog" role="dialog" aria-label="Which account is this statement for?">
        <div className="rc-dialog-band">
          <Scale size={20} strokeWidth={1.7} /> Choose an Account
        </div>
        <div className="rc-dialog-card rc-picker">
          <p>
            Which account is <b>{filename}</b> for?
          </p>
          {accounts.map((a) => (
            <button type="button" key={a.id} onClick={() => onPick(a.id)}>
              <Landmark size={16} strokeWidth={1.7} /> {a.name}
            </button>
          ))}
        </div>
        <div className="rc-dialog-foot">
          <button type="button" className="rc-pill" onClick={onSkip}>
            Just Keep It in the Vault
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

/** The server's refusals that mean "this isn't a statement I can read". */
export const isUnreadable = (message: string) =>
  /no transactions|readable pdf|no text to read|couldn't be opened|password protected|over 10 mb|more than \d+ pages/i.test(message);

export const ReadyPrompt: React.FC<{
  count: number;
  accountName: string;
  placement: "center" | "right";
  onIgnore: () => void;
  onReview: () => void;
}> = ({ count, accountName, placement, onIgnore, onReview }) => (
  <div className={`rc-prompt ${placement}`} role="status">
    <span className="rc-prompt-icon">
      <Wand2 size={15} strokeWidth={2} />
    </span>
    <div>
      <b>
        Kira detected {count} more finalizable reconciliation{count > 1 ? "s" : ""}
      </b>
      <small>Finalize it for {accountName} too?</small>
    </div>
    <button type="button" className="rc-pill small" onClick={onIgnore}>
      Ignore
    </button>
    <button type="button" className="rc-pill small blue" onClick={onReview}>
      Review
    </button>
  </div>
);

export const WelcomeDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useEffect(() => {
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      // Non-essential: it just shows again next time.
    }
  }, []);
  return createPortal(
    <div className="rc-overlay rail" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rc-welcome" role="dialog" aria-label="The New Automated Bank Reconciliations">
        <span className="rc-welcome-badge">
          <Scale size={38} strokeWidth={1.4} />
        </span>
        <h2>The New Automated Bank Reconciliations</h2>
        <ul>
          {WELCOME_STEPS.map(({ Icon, title, text }) => (
            <li key={title}>
              <span>
                <Icon size={20} strokeWidth={1.5} />
              </span>
              <div>
                <b>{title}</b>
                <small>{text}</small>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" className="rc-pill teal big" onClick={onClose}>
          Start Auto-Reconciling
        </button>
      </div>
    </div>,
    document.body
  );
};
