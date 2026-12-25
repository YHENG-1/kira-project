import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Lock01 } from "@untitled-ui/icons-react";
import { api } from "../api";
import "./lock-period.css";

/** Kira' Lock Period dialog (opened from a Ledger period's pencil → "Lock Period…", read 2026-11-20): the business,
 * one date the books are locked through ("No locked date" when there's none), Unlock All Periods, Cancel, Save.
 * Everything on or before the date is locked — it cascades. In Kira only approvers (ApprovalQueue: Update) change it
 * directly; in Kira that's the books' admins, and anyone else sees it read-only. */

interface Lock {
  business: string;
  locked_through: string | null;
  can_manage: boolean;
}

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDay = (iso: string) => `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

export const LockPeriodDialog: React.FC<{
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}> = ({ onClose, onSaved, onError }) => {
  const [lock, setLock] = useState<Lock | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [autoApprove, setAutoApprove] = useState<{ n: number; unlockAll: boolean } | null>(null);
  useEffect(() => {
    api<Lock>("/api/books-lock").then(
      (l) => {
        setLock(l);
        setDate(l.locked_through || "");
      },
      (e) => onError(e instanceof Error ? e.message : "Couldn't read the lock date.")
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const can = Boolean(lock?.can_manage);
  const changed = lock && (date || null) !== lock.locked_through;
  const earlier = Boolean(lock?.locked_through && (!date || date < lock.locked_through));
  // Kira: unchanged → "Save"; a non-approver's change → "Propose Edits"; an approver's → "Lock Period" / "Unlock Period".
  const primary = !changed ? "Save" : !can ? "Propose Edits" : earlier ? "Unlock Period" : "Lock Period";
  const save = async (unlockAll: boolean, confirmed = false) => {
    setBusy(true);
    try {
      // An approver's unlock approves the pending proposals it reopens: say so first.
      if (can && !confirmed && (unlockAll || earlier)) {
        const q = unlockAll || !date ? "" : `?locked_through=${date}`;
        const { affected } = await api<{ affected: number }>(`/api/closed-period-requests/affected${q}`);
        if (affected > 0) {
          setAutoApprove({ n: affected, unlockAll });
          setBusy(false);
          return;
        }
      }
      const l = await api<Lock & { proposed?: boolean }>("/api/books-lock", {
        method: "PUT",
        body: JSON.stringify(unlockAll ? { unlock_all: true } : { locked_through: date || null }),
      });
      onSaved(
        l.proposed
          ? unlockAll
            ? "Proposal to unlock all periods submitted"
            : "Lock date change proposed"
          : unlockAll
          ? "All periods have been unlocked"
          : "Lock date updated"
      );
    } catch (e) {
      onError(unlockAll ? "Unable to unlock all periods" : "Unable to update lock date");
      setBusy(false);
    }
  };

  return createPortal(
    <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lp-modal" role="dialog" aria-modal="true" aria-label="Lock Period">
        <div className="lp-head">
          <Lock01 width={20} height={20} />
          <b>Lock Period</b>
        </div>
        <div className="lp-body">
          <div className="lp-card lp-business">
            <span className="lp-avatar">{(lock?.business || "?").charAt(0).toUpperCase()}</span>
            <span>{lock?.business || ""}</span>
          </div>
          <div className="lp-card lp-date">
            <Lock01 width={32} height={32} className="lp-lock" />
            <label className={`lp-input ${date ? "" : "empty"}`}>
              <input type="date" aria-label="Lock books through" value={date} title={earlier ? "Unlocking this period allows Kira to automatically apply any new or updated transactions if detected." : undefined} onChange={(e) => setDate(e.target.value)} />
              {!date && <span className="lp-placeholder">No locked date</span>}
            </label>
          </div>
          {confirmAll && (
            <div className="lp-card lp-confirm">
              <span>Are you sure you would like to unlock all prior periods?</span>
              <button type="button" className="lp-btn grey" onClick={() => setConfirmAll(false)}>
                Cancel
              </button>
              <button type="button" className={`lp-btn ${can ? "danger" : "teal"}`} disabled={busy} onClick={() => save(true)}>
                {can ? "Unlock" : "Propose Edits"}
              </button>
            </div>
          )}
          {autoApprove && (
            <div className="lp-card lp-confirm" role="alert">
              <span>
                <b>Unlock Books</b>
                <br />
                Unlocking the books will auto-approve {autoApprove.n} pending {autoApprove.n === 1 ? "proposal" : "proposals"}.
              </span>
              <button type="button" className="lp-btn grey" onClick={() => setAutoApprove(null)}>
                Go Back
              </button>
              <button type="button" className="lp-btn danger" disabled={busy} onClick={() => (setAutoApprove(null), save(autoApprove.unlockAll, true))}>
                Unlock Books
              </button>
            </div>
          )}
        </div>
        <div className="lp-foot">
          <button type="button" className="lp-link" disabled={busy || !lock?.locked_through} onClick={() => setConfirmAll(true)}>
            Unlock All Periods
          </button>
          <span />
          <button type="button" className="lp-btn grey" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="lp-btn teal" disabled={busy || !changed} onClick={() => save(false)}>
            {busy ? (earlier ? "Unlocking…" : "Locking…") : primary}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
