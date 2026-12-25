import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Lock01 } from "@untitled-ui/icons-react";
import { api, LockedChange, setLockedPeriodHandler } from "../api";
import "./lock-period.css";

/** Kira' locked-period confirmations (closedPeriodCopy, 2026-11-21). An approver confirms and the change goes through
 * past the lock; anyone else's change becomes a proposal for an approver (Checklist → Locked Periods). */

type Answer = "approve" | "proposed" | "cancel";
interface Pending {
  change: LockedChange;
  resolve: (a: Answer) => void;
}

const APPROVER_COPY: Record<LockedChange["kind"], [string, string]> = {
  edit: ["Edit locked period transaction?", "Save changes"],
  delete: ["Delete locked period transaction?", "Delete transaction"],
  create: ["Create locked period transaction?", "Create transaction"],
  match: ["Match locked period transactions?", "Match"],
  unmatch: ["Unmatch locked period transaction?", "Unmatch"],
};

export const LockedPeriodPrompt: React.FC<{ onToast: (message: string, error?: boolean) => void }> = ({ onToast }) => {
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useRef(onToast);
  toast.current = onToast;

  const file = async (change: LockedChange, note: string): Promise<Answer> => {
    try {
      await api("/api/closed-period-requests", {
        method: "POST",
        body: JSON.stringify({ method: change.method, path: change.path, body: change.body, reason: note, locked_date: change.date }),
      });
      toast.current("Proposal submitted");
      return "proposed";
    } catch (e) {
      toast.current(e instanceof Error ? e.message : "Couldn't submit the proposal.", true);
      return "cancel";
    }
  };

  useEffect(() => {
    setLockedPeriodHandler(
      (change) =>
        new Promise<Answer>((resolve) => {
          // Kira: a non-approver's edit is simply saved as a proposal.
          if (!change.canApprove && change.kind === "edit") {
            void file(change, "").then(resolve);
            return;
          }
          setReason("");
          setPending({ change, resolve });
        })
    );
    return () => setLockedPeriodHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pending) return null;
  const { change } = pending;
  const finish = (a: Answer) => {
    pending.resolve(a);
    setPending(null);
    setBusy(false);
  };
  const approver = change.canApprove;
  const [title, action] = approver
    ? APPROVER_COPY[change.kind]
    : change.kind === "delete"
    ? ["Delete this transaction?", "Propose Delete"]
    : ["Submit this change for review?", "Submit for Review"];

  return createPortal(
    <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && finish("cancel")}>
      <div className="lp-modal lpc-modal" role="alertdialog" aria-modal="true" aria-label={title}>
        <div className="lp-head">
          <Lock01 width={24} height={24} />
          <b>{title}</b>
        </div>
        <div className="lp-body">
          <div className="lp-card lpc-card">
            {approver ? (
              <div className="lpc-warn">
                <AlertTriangle width={20} height={20} />
                <span>
                  <b>Locked period</b>
                  This action affects a locked period and may change its balances and reports.
                </span>
              </div>
            ) : (
              <p className="lpc-copy">
                {change.kind === "delete"
                  ? "This transaction is within a locked period, so the deletion must be approved before it's applied."
                  : "This change is in a locked period, so it must be approved before it's applied."}
              </p>
            )}
            {!approver && (
              <label className="lpc-reason">
                <span>Reason (Optional)</span>
                <textarea rows={3} value={reason} placeholder="Add a note…" onChange={(e) => setReason(e.target.value)} />
              </label>
            )}
          </div>
        </div>
        <div className="lp-foot">
          <span />
          <button type="button" className="lp-btn grey" onClick={() => finish("cancel")}>
            Cancel
          </button>
          <button
            type="button"
            className={`lp-btn ${change.kind === "delete" ? "danger" : "teal"}`}
            disabled={busy}
            onClick={async () => {
              if (approver) return finish("approve");
              setBusy(true);
              finish(await file(change, reason.trim()));
            }}
          >
            {action}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
