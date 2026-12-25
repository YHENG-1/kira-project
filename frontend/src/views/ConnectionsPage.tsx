// Connections, as Kira has it (recorded 2026-11-15 in the user's account): a page of its own with "Back to
// Dashboard", a blue section list (My Connections | Banks & Cards, Bills & Expenses, Payroll, Reporting, Revenue)
// and a panel. The one difference: the only bank is RHB Bank, connected with your online-banking sign-in
// (kept in Windows Credential Manager) and your approval in RHB Secure Plus, instead of Kira' Plaid flow.
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import rhbLogo from "../assets/rhb-logo.png";
import {
  DSvgArrowNarrowLeft,
  DSvgBank,
  DSvgBankPlus,
  DSvgBarChartSquare02,
  DSvgCheckCircle,
  DSvgChevronDown,
  DSvgCurrencyDollarCircle,
  DSvgDotsVerticalSolid,
  DSvgElectrical01,
  DSvgEye,
  DSvgPlus,
  DSvgRefreshCw04,
  DSvgSearchSm,
  DSvgUsers01,
  DSvgWallet02,
  DSvgXClose,
} from "../components/KiraPageIcons";
import { AlertModal } from "../components/KiraUI";
import { AutoCountRow } from "../components/AutoCountConnect";
import { readAutoCount } from "../onboard/onboardApi";
import {
  BankConnection,
  ConnectionJob,
  Institution,
  cancelConnectionJob,
  connectBank,
  connectionSignal,
  disconnectBank,
  getConnectionJob,
  listConnections,
  listInstitutions,
  syncConnection,
  updateBankCredentials,
} from "../graphql/connections";
import "../connections.css";

export type ConnectionsSection = "" | "banks-and-cards" | "bills-and-expenses" | "payroll" | "reporting" | "ecommerce";

const SECTIONS: { key: ConnectionsSection; label: string; Icon: React.FC<{ size?: number }> }[] = [
  { key: "", label: "My Connections", Icon: DSvgElectrical01 },
  { key: "banks-and-cards", label: "Banks & Cards", Icon: DSvgBank },
  { key: "bills-and-expenses", label: "Bills & Expenses", Icon: DSvgWallet02 },
  { key: "payroll", label: "Payroll", Icon: DSvgUsers01 },
  { key: "reporting", label: "Reporting", Icon: DSvgBarChartSquare02 },
  { key: "ecommerce", label: "Revenue", Icon: DSvgCurrencyDollarCircle },
];

const PHASES: Record<string, string> = {
  opening: "Opening RHB Online Banking…",
  signing_in: "Signing in with your saved User Name and Password…",
  waiting_approval: "Approve the sign-in in your RHB Secure Plus app",
  capturing: "Reading your transactions…",
  waiting_login: "Sign in to RHB in the window that opened",
  waiting_account: "Open an account's transaction history",
  finished: "Finishing up…",
};

function ago(iso: string | null): string {
  if (!iso) return "never";
  const t = new Date(iso.endsWith("Z") ? iso : iso + "Z").getTime();
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  for (const [n, u] of [[86400, "day"], [3600, "hour"], [60, "minute"]] as const) {
    if (s >= n) {
      const v = Math.floor(s / n);
      return `${v} ${u}${v === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

/** RHB's tile: the bank's own logo (from rhbgroup.com) on white, as Kira shows each bank's logo. */
export function RhbTile({ size = 48 }: { size?: number }) {
  return (
    <span className="kcn-logo" style={{ width: size, height: size, padding: Math.max(3, Math.round(size / 12)) }} aria-hidden="true">
      <img src={rhbLogo} alt="" />
    </span>
  );
}

// ---------------------------------------------------------------- the zero-state picture (one bank, Kira in the middle)
export function ZeroStateArt() {
  return (
    <svg className="kcn-art" viewBox="0 0 520 380" aria-hidden="true">
      <defs>
        <radialGradient id="kcn-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#7fe9ff" stopOpacity="0.75" />
          <stop offset="45%" stopColor="#c8d6ff" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#e4ebf2" stopOpacity="0" />
        </radialGradient>
        <filter id="kcn-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#32497f" floodOpacity="0.18" />
        </filter>
      </defs>
      <circle cx="260" cy="200" r="190" fill="url(#kcn-glow)" />
      <g stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.95">
        <path d="M316 176 H350 Q358 176 358 168 V112 Q358 104 366 104 H382" />
        <path d="M204 224 H170 Q162 224 162 232 V276 Q162 284 154 284 H142" />
        <path d="M260 262 V300 Q260 308 268 308 H296" />
      </g>
      <g fill="#ffffff">
        <circle cx="336" cy="176" r="4" />
        <circle cx="358" cy="140" r="4" />
        <circle cx="382" cy="104" r="5" />
        <circle cx="184" cy="224" r="4" />
        <circle cx="162" cy="258" r="4" />
        <circle cx="142" cy="284" r="5" />
        <circle cx="260" cy="286" r="4" />
        <circle cx="296" cy="308" r="5" />
      </g>
      <g filter="url(#kcn-shadow)">
        <circle cx="260" cy="200" r="54" fill="#ffffff" />
        <circle cx="430" cy="104" r="42" fill="#ffffff" />
      </g>
      <g transform="translate(232 172) scale(2.8)" fill="none" stroke="#111827" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 3v14M15 3.5 8 10l7 6.5" />
      </g>
      <image href={rhbLogo} x="398" y="94" width="64" height="20.6" preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}

// ---------------------------------------------------------------- the sign-in dialog (QuickBooks' credentials form, drawn the Kira way)
type Step = "form" | "progress" | "done" | "error";

export function ConnectBankDialog({
  institution,
  mode,
  connection,
  onClose,
  onFinished,
}: {
  institution: Institution;
  mode: "connect" | "update";
  connection?: BankConnection | null;
  onClose: () => void;
  onFinished: (message: string) => void;
}) {
  const [step, setStep] = useState<Step>("form");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [job, setJob] = useState<ConnectionJob | null>(null);
  const [acctName, setAcctName] = useState("");
  const [acctType, setAcctType] = useState("savings");
  const userRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    userRef.current?.focus();
  }, []);
  // While the job runs, follow it.
  useEffect(() => {
    if (step !== "progress") return;
    let live = true;
    const tick = async () => {
      try {
        const j = await getConnectionJob();
        if (!live) return;
        setJob(j);
        if (!j.busy && j.state !== "running") {
          if (j.state === "done") setStep("done");
          else {
            setError(j.message || "The connection didn't finish.");
            setStep("error");
          }
          return;
        }
      } catch {
        /* keep polling */
      }
      if (live) window.setTimeout(tick, 1200);
    };
    tick();
    return () => {
      live = false;
    };
  }, [step]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && step !== "progress") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [step, onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your User Name and Password.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "update" && connection) {
        await updateBankCredentials(connection.id, username, password);
        setPassword("");
        onFinished("Updated your RHB sign-in.");
        return;
      }
      await connectBank(institution.key, username, password);
      setPassword("");
      setStep("progress");
    } catch (err: any) {
      setError(err.message || "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  const newCount = (job?.results || []).reduce((s, r) => s + r.new, 0);
  const phaseText = job ? PHASES[job.phase] || "Connecting…" : PHASES.opening;

  return (
    <div className="kcd-overlay" onMouseDown={(e) => e.target === e.currentTarget && step !== "progress" && onClose()}>
      <div className="kcd-dialog" role="dialog" aria-modal="true" aria-labelledby="kcd-title">
        <div className="kcd-head">
          <DSvgBank size={24} />
          <h2 id="kcd-title">{mode === "update" ? "Update your sign-in" : "Connect a bank or credit card"}</h2>
          {step !== "progress" && (
            <button type="button" aria-label="Close" className="kcd-close" onClick={onClose}>
              <DSvgXClose size={20} />
            </button>
          )}
        </div>

        {step === "form" && (
          <form className="kcd-body" onSubmit={submit} autoComplete="off">
            <div className="kcd-card">
              <div className="kcd-bank">
                <RhbTile size={40} />
                <div>
                  <b>{institution.name}</b>
                  <small>{institution.domain}</small>
                </div>
              </div>
              <p className="kcd-lead">
                Kira securely stores this info in Windows Credential Manager on this computer. We&rsquo;ll use it to sign in to RHB Online Banking and read your
                account data as needed. You approve every sign-in in RHB Secure Plus.
              </p>
              <div className="kcd-field">
                <label htmlFor="kcd-user">User Name</label>
                <input id="kcd-user" ref={userRef} name="rhb-username" autoComplete="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
              </div>
              <div className="kcd-field">
                <span className="kcd-field-row">
                  <label htmlFor="kcd-pass">Password</label>
                  <button type="button" className="kcd-show" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-controls="kcd-pass">
                    <DSvgEye size={16} />
                    {show ? "Hide" : "Show"}
                  </button>
                </span>
                <input
                  id="kcd-pass"
                  name="rhb-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <a className="kcd-forgot" href={institution.forgot_url} target="_blank" rel="noreferrer noopener">
                Forgot your sign-in? Let&rsquo;s go find it
              </a>
              <div className="kcd-message">
                <b>A message from {institution.name} (Malaysia)</b>
                <span>{institution.message}</span>
              </div>
              {error && <div className="kcd-error">{error}</div>}
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-secondary" onClick={onClose} disabled={busy}>
                Back
              </button>
              <button type="submit" className="kcd-primary" disabled={busy || !username.trim() || !password}>
                {busy ? "Saving…" : "Continue"}
              </button>
            </div>
          </form>
        )}

        {step === "progress" && (
          <div className="kcd-body">
            <div className="kcd-card kcd-progress">
              <div className={`kcd-spinner ${job?.phase === "waiting_approval" ? "phone" : ""}`} aria-hidden="true">
                {job?.phase === "waiting_approval" ? <span className="kcd-phone" /> : <span className="kcd-ring" />}
              </div>
              <b className="kcd-phase" role="status">
                {phaseText}
              </b>
              {job?.phase === "waiting_approval" && (
                <span className="kcd-hint">Open RHB Secure Plus on your phone and approve the request. Kira waits up to 5 minutes.</span>
              )}
              {(job?.phase === "signing_in" || job?.phase === "opening") && <span className="kcd-hint">A browser window opens so you can watch every step.</span>}
              {job?.phase === "capturing" && <span className="kcd-hint">{job.message}</span>}
              {job?.phase === "waiting_login" && (
                <>
                  <span className="kcd-hint">This is the first connection, so Kira learns the way in. Sign in yourself and approve it in Secure Plus.</span>
                  <button type="button" className="kcd-primary" onClick={() => connectionSignal("login_done").catch((e) => setError(e.message))}>
                    I&rsquo;m signed in
                  </button>
                </>
              )}
              {job?.phase === "waiting_account" && (
                <div className="kcd-teach">
                  <span className="kcd-hint">{job.message}</span>
                  <input placeholder="Account name, e.g. Savings Pro Account-i" value={acctName} onChange={(e) => setAcctName(e.target.value)} />
                  <select value={acctType} onChange={(e) => setAcctType(e.target.value)}>
                    <option value="savings">Savings</option>
                    <option value="current">Current</option>
                    <option value="credit_card">Credit Card</option>
                  </select>
                  <div className="kcd-teach-row">
                    <button
                      type="button"
                      className="kcd-primary"
                      disabled={!acctName.trim()}
                      onClick={() =>
                        connectionSignal("account", acctName, acctType)
                          .then(() => setAcctName(""))
                          .catch((e) => setError(e.message))
                      }
                    >
                      Save Account
                    </button>
                    <button type="button" className="kcd-secondary" onClick={() => connectionSignal("finish").catch((e) => setError(e.message))}>
                      Finish
                    </button>
                  </div>
                </div>
              )}
              {(job?.results || []).length > 0 && (
                <ul className="kcd-results">
                  {job!.results.map((r) => (
                    <li key={r.account}>
                      <DSvgCheckCircle size={16} />
                      {r.account}: {r.new} new
                    </li>
                  ))}
                </ul>
              )}
              {error && <div className="kcd-error">{error}</div>}
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-secondary" onClick={() => cancelConnectionJob().catch(() => undefined)}>
                Cancel
              </button>
              <button type="button" className="kcd-primary" disabled>
                Continue
              </button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="kcd-body">
            <div className="kcd-card kcd-progress">
              <span className="kcd-done" aria-hidden="true">
                <DSvgCheckCircle size={40} />
              </span>
              <b className="kcd-phase">{institution.name} is connected</b>
              <span className="kcd-hint">
                {newCount} new transaction{newCount === 1 ? "" : "s"} brought into your Ledger.
              </span>
              <ul className="kcd-results">
                {(job?.results || []).map((r) => (
                  <li key={r.account}>
                    <DSvgCheckCircle size={16} />
                    {r.account}: {r.captured} read, {r.new} new{r.skipped_locked ? `, ${r.skipped_locked} in locked months` : ""}
                  </li>
                ))}
              </ul>
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-primary" onClick={() => onFinished(`${institution.name} is connected: ${newCount} new transaction${newCount === 1 ? "" : "s"}.`)}>
                Done
              </button>
            </div>
          </div>
        )}

        {step === "error" && (
          <div className="kcd-body">
            <div className="kcd-card kcd-progress">
              <b className="kcd-phase">The connection didn&rsquo;t finish</b>
              <div className="kcd-error">{error}</div>
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-secondary" onClick={() => onFinished("")}>
                Close
              </button>
              <button
                type="button"
                className="kcd-primary"
                onClick={() => {
                  setError("");
                  setJob(null);
                  setStep("form");
                }}
              >
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the page
export function ConnectionsPage({
  section,
  isAdmin,
  backLabel,
  onHome,
  onBack,
  onSection,
  onChanged,
  onError,
}: {
  section: ConnectionsSection;
  isAdmin: boolean;
  backLabel: string;
  onBack: () => void;
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  onSection: (s: ConnectionsSection) => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [connections, setConnections] = useState<BankConnection[] | null>(null);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [job, setJob] = useState<ConnectionJob | null>(null);
  const [dialog, setDialog] = useState<{ mode: "connect" | "update"; connection?: BankConnection } | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<BankConnection | null>(null);
  const [busy, setBusy] = useState(false);
  // Search on Banks & Cards, as Kira has it: filters the bank list (Kira's list is RHB Bank only).
  const [query, setQuery] = useState<string | null>(null);
  // AutoCount Cloud Accounting counts as a connection too (My Connections lists it beside the bank).
  const [autoCount, setAutoCount] = useState(false);
  useEffect(() => {
    readAutoCount().then((s) => setAutoCount(s.connected), () => setAutoCount(false));
  }, [section]);

  const load = () =>
    Promise.all([listConnections(), getConnectionJob()]).then(
      ([c, j]) => {
        setConnections(c);
        setJob(j);
      },
      (e) => onError(e.message)
    );
  useEffect(() => {
    load();
    listInstitutions().then(setInstitutions, () => setInstitutions([]));
  }, []);
  // Keep the list current while a sync runs in the background.
  useEffect(() => {
    if (!job?.busy || dialog) return;
    const t = window.setTimeout(load, 2000);
    return () => window.clearTimeout(t);
  }, [job, dialog]);
  useEffect(() => {
    if (menu === null) return;
    const down = (e: MouseEvent) => !(e.target as HTMLElement).closest?.(".kcn-more-wrap") && setMenu(null);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [menu]);

  const rhb = institutions[0];
  const active = (connections || []).find((c) => c.institution === "rhb");
  const title = SECTIONS.find((s) => s.key === section)?.label || "My Connections";
  const openConnect = () => (active ? setDialog({ mode: "update", connection: active }) : setDialog({ mode: "connect" }));
  const adminTip = isAdmin ? undefined : "Only an admin can connect a bank.";

  async function sync(c: BankConnection) {
    setMenu(null);
    setBusy(true);
    try {
      await syncConnection(c.id);
      onChanged("Syncing RHB Bank. Approve the sign-in in RHB Secure Plus.");
      await load();
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const statusLine = (c: BankConnection) => {
    const running = job?.busy && job.connection_id === c.id;
    if (running) return <span className="kcn-status run">{PHASES[job!.phase] || "Syncing…"}</span>;
    if (c.status === "error") return <span className="kcn-status err">{c.message || "The last sync didn't finish."}</span>;
    if (c.status === "connecting") return <span className="kcn-status run">Connecting…</span>;
    return (
      <span className="kcn-status ok">
        Synced {ago(c.last_synced_at)} · {c.last_imported} new transaction{c.last_imported === 1 ? "" : "s"}
      </span>
    );
  };

  const bankMatches = (() => {
    const q = (query || "").trim().toLowerCase();
    if (!q) return true;
    const name = (rhb?.name || "RHB Bank").toLowerCase();
    const domain = (rhb?.domain || "rhbgroup.com").toLowerCase();
    return name.includes(q) || domain.includes(q) || "rhb bank berhad".includes(q);
  })();

  const bankRow = (
    <div className="kcn-row">
      <div className="kcn-row-main">
        <button type="button" className="kcn-chev" aria-label="Expand connection details" disabled>
          <DSvgChevronDown size={32} />
        </button>
        <RhbTile />
        <div className="kcn-row-text">
          <div className="kcn-name">{rhb?.name || "RHB Bank"}</div>
          <div className="kcn-domain">{rhb?.domain || "rhbgroup.com"}</div>
        </div>
        {active ? (
          <button type="button" className="kcn-btn ghost" onClick={() => onSection("")}>
            Connected
          </button>
        ) : (
          <button type="button" className="kcn-btn" aria-label="Connect RHB Bank" disabled={!isAdmin || !rhb} title={adminTip} onClick={openConnect}>
            Connect
          </button>
        )}
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (section === "") {
    if (connections === null) body = <div className="kcn-loading" aria-busy="true" />;
    else if (!active && !autoCount)
      body = (
        <div className="kcn-zero">
          <ZeroStateArt />
          <div className="kcn-zero-title">
            Seamless Connections <b>in a Snap</b>
          </div>
          <div className="kcn-zero-sub">Get started by connecting your bank.</div>
          <button type="button" className="kcn-btn big" disabled={!isAdmin || !rhb} title={adminTip} onClick={openConnect}>
            <DSvgPlus size={20} />
            Connect My Bank
          </button>
        </div>
      );
    else
      body = (
        <div className="kcn-list">
          {(active ? [active] : []).map((c) => (
            <div key={c.id} className="kcn-row">
              <div className="kcn-row-main">
                <RhbTile />
                <div className="kcn-row-text">
                  <div className="kcn-name">{c.name}</div>
                  {statusLine(c)}
                </div>
                <button
                  type="button"
                  className="kcn-btn ghost"
                  disabled={!isAdmin || busy || Boolean(job?.busy) || !c.has_credentials}
                  title={adminTip || (!c.has_credentials ? "Update the credentials first." : undefined)}
                  onClick={() => sync(c)}
                >
                  <DSvgRefreshCw04 size={16} />
                  Sync Now
                </button>
                <div className="kcn-more-wrap">
                  <button type="button" className="kcn-more" aria-label="Connection actions" aria-expanded={menu === c.id} onClick={() => setMenu(menu === c.id ? null : c.id)}>
                    <DSvgDotsVerticalSolid size={20} />
                  </button>
                  {menu === c.id && (
                    <div className="kcn-menu" role="menu">
                      <button type="button" role="menuitem" disabled={!isAdmin || Boolean(job?.busy) || !c.has_credentials} onClick={() => sync(c)}>
                        <DSvgRefreshCw04 size={20} />
                        Sync Now
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={!isAdmin}
                        onClick={() => {
                          setMenu(null);
                          setDialog({ mode: "update", connection: c });
                        }}
                      >
                        <DSvgEye size={20} />
                        Update Credentials…
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={!isAdmin}
                        onClick={() => {
                          setMenu(null);
                          setConfirm(c);
                        }}
                      >
                        <DSvgXClose size={20} />
                        Disconnect…
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <div className="kcn-accounts">
                {c.accounts.length === 0 ? (
                  <span className="kcn-acct none">Accounts appear here after the first sync.</span>
                ) : (
                  c.accounts.map((a) => (
                    <span key={a.name} className="kcn-acct">
                      <DSvgBank size={16} />
                      <b>{a.name}</b>
                      <small>{a.type === "credit_card" ? "Credit Card" : a.type === "current" ? "Current" : "Savings"}</small>
                      {a.account_name && <em>→ {a.account_name}</em>}
                    </span>
                  ))
                )}
                {c.username_hint && <span className="kcn-signin">Signed in as {c.username_hint}</span>}
              </div>
            </div>
          ))}
        </div>
      );
  } else if (section === "banks-and-cards") {
    body = (
      <>
        <div className="kcn-info">
          <DSvgBankPlus size={24} />
          <div>
            <b>Kira supports RHB Bank</b>
            <span>Don&rsquo;t see yours below? Search the full list</span>
          </div>
          {query === null ? (
            <button type="button" className="kcn-btn ghost kcn-search-btn" onClick={() => setQuery("")}>
              Search
            </button>
          ) : (
            <label className="kcn-search">
              <DSvgSearchSm size={16} />
              <input
                autoFocus
                type="search"
                aria-label="Search banks"
                placeholder="Search banks"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery(null);
                }}
                onBlur={() => {
                  if (!query.trim()) setQuery(null);
                }}
              />
            </label>
          )}
        </div>
        {bankMatches ? (
          <div className="kcn-list">{bankRow}</div>
        ) : (
          <div className="kcn-noresult">
            No banks match &ldquo;{query!.trim()}&rdquo;. Kira connects to RHB Bank for now.
          </div>
        )}
      </>
    );
  } else if (section === "payroll" || section === "reporting") {
    body = (
      <>
        <div className="kcn-info">
          <DSvgUsers01 size={24} />
          <div>
            <b>Kira supports AutoCount Cloud Accounting</b>
            <span>Kira has no payroll of its own: it books the payroll journals AutoCount Cloud Payroll posts to Cloud Accounting.</span>
          </div>
        </div>
        <div className="kcn-list">
          <AutoCountRow isAdmin={isAdmin} onChanged={onChanged} onError={onError} />
        </div>
      </>
    );
  } else {
    body = (
      <div className="kcn-info">
        <DSvgBankPlus size={24} />
        <div>
          <b>No {title} connections yet</b>
          <span>Kira connects to RHB Bank and AutoCount Cloud Accounting for now. Add them from Banks &amp; Cards and Payroll.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="kcn-page">
      <div className="kcn-top">
        <div className="kcn-top-inner">
          <div className={pairClass(backLabel, onHome)}>
            <button type="button" className="kcn-back" onClick={onBack}>
              <DSvgArrowNarrowLeft size={20} />
              {backLabel}
            </button>
            <HomeButton backLabel={backLabel} onHome={onHome} />
          </div>
        </div>
      </div>
      <div className="kcn-shell">
        <nav className="kcn-nav" aria-label="Connections sections">
          <div className="kcn-nav-title">Connections</div>
          <div className="kcn-nav-list">
            {SECTIONS.map((s, i) => (
              <React.Fragment key={s.key || "mine"}>
                <a
                  href={`#${s.key || "my-connections"}`}
                  className={`kcn-nav-item ${section === s.key ? "on" : ""}`}
                  aria-current={section === s.key ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    onSection(s.key);
                  }}
                >
                  <s.Icon size={24} />
                  {s.label}
                </a>
                {i === 0 && <div className="kcn-nav-sep" />}
              </React.Fragment>
            ))}
          </div>
        </nav>
        <section className="kcn-panel">
          <div className="kcn-panel-head">
            <h1>{title}</h1>
          </div>
          <div className="kcn-panel-body">
            {body}
            {section === "" && connections !== null && (
              <div className="kcn-list kcn-list-more">
                <AutoCountRow isAdmin={isAdmin} onlyIfConnected onChanged={onChanged} onError={onError} />
              </div>
            )}
          </div>
        </section>
      </div>

      {dialog && rhb && (
        <ConnectBankDialog
          institution={rhb}
          mode={dialog.mode}
          connection={dialog.connection}
          onClose={() => {
            setDialog(null);
            load();
          }}
          onFinished={(message) => {
            setDialog(null);
            if (message) onChanged(message);
            onSection("");
            load();
          }}
        />
      )}
      <AlertModal
        open={Boolean(confirm)}
        title="Disconnect RHB Bank?"
        confirmLabel="Disconnect"
        confirmVariant="error"
        loading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          setBusy(true);
          try {
            await disconnectBank(confirm.id);
            onChanged("Disconnected RHB Bank. Its sign-in was removed from Windows Credential Manager.");
            setConfirm(null);
            await load();
          } catch (e: any) {
            onError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-xs text-[#5b6d99]">
          Kira removes your RHB sign-in from Windows Credential Manager and stops syncing. Transactions already brought in stay in your books.
        </p>
      </AlertModal>
    </div>
  );
}
