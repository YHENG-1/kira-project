import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { api, ApiError } from "../api";
import { createTransaction, importTransactionsCsv } from "../graphql/books";

export const AddTransactionModal: React.FC<{
  /** Books it on this date instead of today. */
  date?: string;
  sourceCode?: string;
  onClose: () => void;
  onAdded: (message: string) => void;
}> = ({ date, sourceCode, onClose, onAdded }) => {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("-450.00");
  const [source, setSource] = useState(sourceCode || "2000");
  const [csv, setCsv] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function addSingle(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await createTransaction({
          ...(date ? { date } : {}),
          raw_description: description,
          amount: parseFloat(amount),
          source_account_code: source,
        });
      onAdded(created?.category ? "Transaction added and categorized." : "Transaction added for review.");
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "That transaction couldn't be added. Check the amount and try again."
      );
    }
  }

  async function importCsv() {
    setError(null);
    try {
      const res = await importTransactionsCsv({ csv_text: csv, source_account_code: source });
      const skipped = res.skipped_locked
        ? ` Skipped ${res.skipped_locked} dated in locked periods.`
        : "";
      onAdded(`Imported and categorized ${res.imported} transactions.${skipped}`);
    } catch {
      setError("That CSV couldn't be imported. Check its columns and try again.");
    }
  }

  // Rendered on the body so it sits above the header band and the Ask bar.
  return createPortal(
    <div className="lg-modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lg-modal" role="dialog" aria-label="Add Transaction">
        <div className="lg-modal-head">
          <h3>Add Transaction</h3>
          <button type="button" className="lg-icon-btn" title="Close" onClick={onClose}>
            <X size={18} strokeWidth={1.7} />
          </button>
        </div>

        <form onSubmit={addSingle} className="lg-form">
          <label>
            Description
            <input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. POS DEBIT GITHUB INC SAN FRANCISCO CA"
            />
          </label>
          <div className="lg-form-row">
            <label>
              Amount (- out, + in)
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              Account
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="1000">1000 · Mercury Checking</option>
                <option value="1010">1010 · Mercury Treasury</option>
                <option value="2000">2000 · Brex Card</option>
              </select>
            </label>
          </div>
          <button type="submit" className="lg-primary">
            Add Transaction
          </button>
        </form>

        <div className="lg-form lg-form-csv">
          <label>
            Or import a CSV (date, description, amount; department and location are optional)
            <textarea
              rows={4}
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder={"date,description,amount\n2026-11-01,AMAZON WEB SERVICES,-1850.00"}
            />
          </label>
          <button type="button" className="lg-secondary" disabled={!csv.trim()} onClick={importCsv}>
            Import CSV
          </button>
        </div>

        {error && <div className="lg-error">{error}</div>}
      </div>
    </div>,
    document.body
  );
};
