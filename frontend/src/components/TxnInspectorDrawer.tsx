import React, { useEffect, useState } from "react";
import {
  X,
  Lock,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Network,
  Scale,
  Sparkles,
} from "lucide-react";
import { api, fmtCurrency, AI_SOURCE_META } from "../api";
import { getTransaction, updateTransaction } from "../graphql/books";

interface TxnInspectorProps {
  txnId: number | null;
  accounts: any[];
  onClose: () => void;
  onUpdated: (msg?: string) => void;
}

export const TxnInspectorDrawer: React.FC<TxnInspectorProps> = ({
  txnId,
  accounts,
  onClose,
  onUpdated,
}) => {
  const [txn, setTxn] = useState<any>(null);
  const [selectedAcct, setSelectedAcct] = useState<number | "">("");
  const [memo, setMemo] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!txnId) return;
    getTransaction(txnId).then((d) => {
      setTxn(d);
      setSelectedAcct(d.category?.id || "");
      setMemo(d.memo || "");
    });
  }, [txnId]);

  if (!txnId || !txn) return null;

  const srcMeta = AI_SOURCE_META[txn.ai_source] || AI_SOURCE_META.none;

  async function handleSave(confirm: boolean) {
    if (!selectedAcct) return;
    setSaving(true);
    try {
      const res = await updateTransaction(txn.id, {
          category_account_id: Number(selectedAcct),
          memo,
          confirm,
        });
      const prop = res.propagated_count || 0;
      onUpdated(
        prop > 0
          ? `Verified & taught Kira AI! Auto-updated ${prop} other pending transaction${prop > 1 ? "s" : ""}.`
          : "Transaction verified & posted to Autonomous General Ledger."
      );
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[2px]">
      <div className="w-full max-w-xl bg-white border-l border-slate-200 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-violet-50 border border-violet-200 flex items-center justify-center text-violet-600">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 text-base">
                Autonomous General Ledger® Inspector
              </h3>
              <p className="text-xs text-slate-500">
                Transaction #{txn.id} · {txn.date} · {txn.source_account?.name}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Summary Card */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Extracted Party
              </div>
              <div className="text-lg font-semibold text-slate-900 mt-0.5 flex items-center gap-2">
                {txn.party && (
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: txn.party.color }}
                  />
                )}
                {txn.description}
              </div>
              <div className="font-mono text-xs text-slate-500 mt-1">
                Raw Statement: "{txn.raw_description}"
              </div>
            </div>
            <div className="text-right">
              <div
                className={`font-mono text-xl font-bold tabular-nums ${
                  txn.amount > 0 ? "text-emerald-600" : "text-slate-900"
                }`}
              >
                {txn.amount > 0 ? "+" : ""}
                {fmtCurrency(txn.amount)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                State:{" "}
                <span className="uppercase font-mono font-semibold text-slate-700">
                  {txn.status.replace("_", " ")}
                </span>
              </div>
            </div>
          </div>

          {txn.flags?.includes("duplicate") && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3 text-rose-800 text-xs">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-rose-900">
                  Duplicate Guardrail Triggered
                </div>
                Same vendor and exact dollar amount detected within 3 days. Paused for human review.
              </div>
            </div>
          )}

          {/* AI Multi-Layer Reasoning */}
          <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-violet-600" />
                Kira Multi-Tier AI Classification
              </div>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full border font-medium flex items-center gap-1.5 ${srcMeta.badge}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${srcMeta.dot}`} />
                {srcMeta.label} · {Math.round(txn.confidence * 100)}%
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-200/80">
              {txn.ai_reason || "No automated reasoning recorded."}
            </p>
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  txn.confidence >= 0.8
                    ? "bg-emerald-500"
                    : txn.confidence >= 0.5
                    ? "bg-amber-500"
                    : "bg-rose-500"
                }`}
                style={{ width: `${Math.round(txn.confidence * 100)}%` }}
              />
            </div>
          </div>

          {/* Vector Nearest Neighbors */}
          {txn.vector_neighbors && txn.vector_neighbors.length > 0 && (
            <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Network className="w-3.5 h-3.5 text-indigo-600" />
                Vector Database k-NN Matches (Cosine Similarity)
              </div>
              <div className="space-y-2">
                {txn.vector_neighbors.map((n: any, idx: number) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-lg border border-slate-200/70"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-500">{n.account_code}</span>
                      <span className="text-slate-800 font-medium">{n.account_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-20 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-indigo-600 h-full"
                          style={{ width: `${Math.round(n.similarity * 100)}%` }}
                        />
                      </div>
                      <span className="font-mono text-indigo-700 font-medium w-10 text-right">
                        {(n.similarity * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Double-Entry Journal Entry */}
          {txn.journal_entry && (
            <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-emerald-600" />
                  Underlying Double-Entry Journal (JE #{txn.journal_entry.id})
                </div>
                <span className="text-[11px] font-mono font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  Balanced (Dr = Cr)
                </span>
              </div>
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-1.5 text-left font-medium">Account</th>
                    <th className="py-1.5 text-right font-medium">Debit</th>
                    <th className="py-1.5 text-right font-medium">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {txn.journal_entry.lines.map((l: any, i: number) => (
                    <tr key={i}>
                      <td className="py-2 text-slate-800 font-medium">
                        <span className="font-mono text-slate-400 mr-2">
                          {l.account_code}
                        </span>
                        {l.account_name}
                      </td>
                      <td className="py-2 text-right font-mono text-slate-800 tabular-nums">
                        {l.debit > 0 ? fmtCurrency(l.debit) : "—"}
                      </td>
                      <td className="py-2 text-right font-mono text-slate-800 tabular-nums">
                        {l.credit > 0 ? fmtCurrency(l.credit) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {txn.locked && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-slate-700 text-xs">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              This transaction is in a locked period. Reopen the period from the Checklist to change it.
            </div>
          )}

          {/* Category Assignment & Rule Learning */}
          {!txn.locked && (
          <div className="p-4 rounded-xl bg-violet-50/50 border border-violet-200 space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-violet-900">
              GL Category Account (Override to Teach Kira AI)
            </label>
            <select
              value={selectedAcct}
              onChange={(e) => setSelectedAcct(Number(e.target.value))}
              className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-violet-600"
            >
              <option value="">Select an account…</option>
              {accounts
                .filter((a) => a.subtype !== "suspense")
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name} ({a.type.toUpperCase()})
                  </option>
                ))}
            </select>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Memo / Note</label>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Optional audit note…"
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-violet-600"
              />
            </div>
          </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm text-slate-600 hover:bg-slate-200/70 transition"
          >
            {txn.locked ? "Close" : "Cancel"}
          </button>
          {!txn.locked && (
          <button
            onClick={() => handleSave(true)}
            disabled={saving || !selectedAcct}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-medium flex items-center gap-2 transition shadow-sm"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            {txn.category?.id !== selectedAcct
              ? "Verify & Teach Rule"
              : "Verify Booking"}
          </button>
          )}
        </div>
      </div>
    </div>
  );
};
