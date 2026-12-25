// AutoCount Cloud Accounting, connected the way the RHB dialog connects a bank (Kira' connect-a-source dialog):
// the Account Book ID, Key ID and API Key from Cloud Accounting → Settings → API Keys. The API key goes to Windows
// Credential Manager; Kira then books AutoCount's journal entries (payroll journals included) into the ledger.
import React, { useEffect, useRef, useState } from "react";
import { DSvgCheckCircle, DSvgEye, DSvgXClose } from "./KiraPageIcons";
import { connectAutoCount, disconnectAutoCount, readAutoCount, syncAutoCount, type AutoCountStatus } from "../onboard/onboardApi";
import "../connections.css";

/** AutoCount's tile: Kira's own lettermark (AutoCount's logo isn't copied). */
export function AutoCountTile({ size = 48 }: { size?: number }) {
  return (
    <span className="kat-tile" style={{ width: size, height: size, fontSize: Math.round(size * 0.36), borderRadius: Math.max(4, Math.round(size / 8)) }} aria-hidden="true">
      AC
    </span>
  );
}

const ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h10M17 15l2 2 3-4" />
  </svg>
);

export function ConnectAutoCountDialog({ onClose, onConnected }: { onClose: () => void; onConnected: (s: AutoCountStatus) => void }) {
  const [book, setBook] = useState("");
  const [keyId, setKeyId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<AutoCountStatus | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [busy, onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const s = await connectAutoCount(book, keyId, apiKey);
      setApiKey("");
      setDone(s);
    } catch (err: any) {
      setError(err.message || "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  const made = done?.sync?.created_categories || [];
  return (
    <div className="kcd-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="kcd-dialog" role="dialog" aria-modal="true" aria-labelledby="kac-title">
        <div className="kcd-head">
          {ICON}
          <h2 id="kac-title">Connect AutoCount Cloud Accounting</h2>
          {!busy && (
            <button type="button" aria-label="Close" className="kcd-close" onClick={onClose}>
              <DSvgXClose size={20} />
            </button>
          )}
        </div>
        {!done ? (
          <form className="kcd-body" onSubmit={submit} autoComplete="off">
            <div className="kcd-card">
              <div className="kcd-bank">
                <AutoCountTile size={40} />
                <div>
                  <b>AutoCount Cloud Accounting</b>
                  <small>autocountcloud.com</small>
                </div>
              </div>
              <p className="kcd-lead">
                In AutoCount Cloud Accounting, open <b>Settings → API Keys</b> and choose <b>Create API Key</b>, then copy its Key ID and API Key here. Kira keeps the
                API key in Windows Credential Manager on this computer and books your AutoCount journal entries, including payroll journals from AutoCount Cloud Payroll.
              </p>
              <div className="kcd-field">
                <label htmlFor="kac-book">Account Book ID</label>
                <input id="kac-book" ref={first} autoComplete="off" spellCheck={false} inputMode="numeric" value={book} onChange={(e) => setBook(e.target.value)} />
              </div>
              <div className="kcd-field">
                <label htmlFor="kac-key-id">Key ID</label>
                <input id="kac-key-id" autoComplete="off" spellCheck={false} value={keyId} onChange={(e) => setKeyId(e.target.value)} />
              </div>
              <div className="kcd-field">
                <span className="kcd-field-row">
                  <label htmlFor="kac-key">API Key</label>
                  <button type="button" className="kcd-show" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-controls="kac-key">
                    <DSvgEye size={16} />
                    {show ? "Hide" : "Show"}
                  </button>
                </span>
                <input
                  id="kac-key"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  spellCheck={false}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </div>
              <div className="kcd-message">
                <b>Which permissions does the key need?</b>
                <span>Company Profile, Account and Journal Entry (view). A key left on All Permissions works too.</span>
              </div>
              {error && <div className="kcd-error">{error}</div>}
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-secondary" onClick={onClose} disabled={busy}>
                Back
              </button>
              <button type="submit" className="kcd-primary" disabled={busy || !book.trim() || !keyId.trim() || !apiKey.trim()}>
                {busy ? "Connecting…" : "Connect"}
              </button>
            </div>
          </form>
        ) : (
          <div className="kcd-body">
            <div className="kcd-card kcd-progress">
              <span className="kcd-done" aria-hidden="true">
                <DSvgCheckCircle size={40} />
              </span>
              <b className="kcd-phase">AutoCount is connected</b>
              <span className="kcd-hint">
                {done.company_name ? `${done.company_name}: ` : ""}
                {done.sync_error
                  ? done.sync_error
                  : `${done.sync?.imported ?? 0} journal entr${(done.sync?.imported ?? 0) === 1 ? "y" : "ies"} booked into your Ledger.`}
              </span>
              {made.length > 0 && (
                <ul className="kcd-results">
                  {made.slice(0, 6).map((m) => (
                    <li key={m}>
                      <DSvgCheckCircle size={16} />
                      New category {m}
                    </li>
                  ))}
                  {made.length > 6 && <li>and {made.length - 6} more</li>}
                </ul>
              )}
            </div>
            <div className="kcd-foot">
              <button type="button" className="kcd-primary" onClick={() => onConnected(done)}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** AutoCount on the Connections page (Payroll and My Connections): connect, sync, disconnect. */
export function AutoCountRow({
  isAdmin,
  onlyIfConnected = false,
  onChanged,
  onError,
}: {
  isAdmin: boolean;
  onlyIfConnected?: boolean;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [s, setS] = useState<AutoCountStatus | null>(null);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const load = () => readAutoCount().then(setS, () => setS(null));
  useEffect(() => {
    load();
  }, []);
  if (!s || (onlyIfConnected && !s.connected)) return null;
  const when = s.last_synced_at ? new Date(s.last_synced_at.endsWith("Z") ? s.last_synced_at : s.last_synced_at + "Z").toLocaleString() : "";
  return (
    <div className="kcn-row">
      <div className="kcn-row-main">
        <AutoCountTile />
        <div className="kcn-row-text">
          <div className="kcn-name">AutoCount Cloud Accounting</div>
          {s.connected ? (
            s.status === "error" ? (
              <span className="kcn-status err">{s.message || "The last sync didn't finish."}</span>
            ) : (
              <span className="kcn-status ok">
                {s.company_name ? `${s.company_name} · ` : ""}Synced {when || "never"} · {s.last_imported} new journal entr{s.last_imported === 1 ? "y" : "ies"}
              </span>
            )
          ) : (
            <div className="kcn-domain">autocountcloud.com · payroll and journal entries</div>
          )}
        </div>
        {s.connected ? (
          <>
            <button
              type="button"
              className="kcn-btn ghost"
              disabled={!isAdmin || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await syncAutoCount();
                  setS(r);
                  onChanged(`AutoCount synced: ${r.sync?.imported ?? 0} new journal entr${(r.sync?.imported ?? 0) === 1 ? "y" : "ies"}.`);
                } catch (e: any) {
                  onError(e.message);
                  load();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Syncing…" : "Sync Now"}
            </button>
            {confirm ? (
              <button
                type="button"
                className="kcn-btn"
                disabled={!isAdmin || busy}
                onClick={async () => {
                  setConfirm(false);
                  try {
                    setS(await disconnectAutoCount());
                    onChanged("AutoCount is disconnected. What it booked stays in your Ledger.");
                  } catch (e: any) {
                    onError(e.message);
                  }
                }}
              >
                Confirm Disconnect
              </button>
            ) : (
              <button type="button" className="kcn-btn ghost" disabled={!isAdmin || busy} onClick={() => setConfirm(true)}>
                Disconnect…
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="kcn-btn"
            aria-label="Connect AutoCount Cloud Accounting"
            disabled={!isAdmin}
            title={isAdmin ? undefined : "Only an admin can connect AutoCount."}
            onClick={() => setDialog(true)}
          >
            Connect
          </button>
        )}
      </div>
      {dialog && (
        <ConnectAutoCountDialog
          onClose={() => setDialog(false)}
          onConnected={(r) => {
            setDialog(false);
            setS(r);
            onChanged("AutoCount is connected.");
          }}
        />
      )}
    </div>
  );
}
