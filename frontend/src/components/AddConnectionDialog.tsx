// Kira' "Add New Connection" step behind Add New Bank Account (on a bill's Pay With and in the Invoice
// Profile's Payout Method): a bank account comes from a Connection, so the only choice is New Connection,
// which opens Connections. While it is open the page URL carries ?add-connection=true, as Kira' does.
import React, { useEffect } from "react";
import { DSvgBank, DSvgPlus, DSvgXClose } from "./KiraPageIcons";
import "../add-connection.css";

function setFlag(on: boolean) {
  try {
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("add-connection", "true");
    else url.searchParams.delete("add-connection");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    /* the flag is only cosmetic */
  }
}

export function AddConnectionDialog({ onClose, onNewConnection }: { onClose: () => void; onNewConnection: () => void }) {
  useEffect(() => {
    setFlag(true);
    // Escape closes only this dialog, not the Invoice Profile under it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setFlag(false);
    };
  }, []);
  return (
    <div className="kac-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="kac-dialog" role="dialog" aria-modal="true" aria-labelledby="kac-title">
        <div className="kac-head">
          <h2 id="kac-title">Add New Connection</h2>
          <button type="button" aria-label="Close" className="kac-close" onClick={onClose}>
            <DSvgXClose size={20} />
          </button>
        </div>
        <p className="kac-text">Create a Connection in order to add a bank account.</p>
        <button
          type="button"
          className="kac-row"
          onClick={() => {
            setFlag(false);
            onNewConnection();
          }}
        >
          <DSvgBank size={20} />
          <span>New Connection</span>
          <i>
            <DSvgPlus size={14} />
          </i>
        </button>
      </div>
    </div>
  );
}
