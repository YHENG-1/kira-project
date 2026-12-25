import React, { useEffect, useState } from "react";
import { X, ArrowUpRight, BookOpen, Calendar, Building2 } from "lucide-react";
import { fmtCurrency } from "../api";
import { accountActivity } from "../graphql/categories";
import { SkeletonListRows } from "./Skeleton";

interface DrilldownProps {
  accountId: number | null;
  start?: string;
  end?: string;
  label?: string;
  onClose: () => void;
  onInspectTxn?: (txnId: number) => void;
}

export const DrilldownDrawer: React.FC<DrilldownProps> = ({
  accountId,
  start,
  end,
  label,
  onClose,
  onInspectTxn,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    setLoading(true);
    accountActivity(accountId, start, end)
      .then(setData)
      .finally(() => setLoading(false));
  }, [accountId, start, end]);

  if (!accountId) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl bg-white border-l border-slate-200 h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                {data?.account && (
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                    {data.account.code}
                  </span>
                )}
                <h3 className="font-semibold text-slate-900 text-base">
                  {data?.account?.name || "Living Report Drill-Down"}
                </h3>
              </div>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                <Calendar className="w-3 h-3" />
                {label || (start && end ? `${start} → ${end}` : "All recorded ledger activity")}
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

        {loading ? (
          <div className="flex-1 p-6" aria-busy="true">
            <SkeletonListRows rows={7} />
          </div>
        ) : data ? (
          <>
            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="text-xs text-slate-500">
                <span className="text-slate-900 font-semibold">{data.lines.length}</span> journal lines · Account Type:{" "}
                <span className="uppercase tracking-wider text-emerald-700 font-semibold">
                  {data.account.type}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 mr-2">Net Period Activity:</span>
                <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {fmtCurrency(data.total)}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {data.lines.length === 0 ? (
                <div className="p-12 text-center text-slate-400 text-sm">
                  No journal lines recorded in this period.
                </div>
              ) : (
                data.lines.map((l: any, idx: number) => (
                  <div
                    key={`${l.entry_id}-${idx}`}
                    className="px-6 py-3 hover:bg-slate-50 transition flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-slate-500">{l.date}</span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                          {l.source}
                        </span>
                        {l.party && (
                          <span className="text-xs font-medium text-slate-800 flex items-center gap-1 truncate">
                            <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                            {l.party}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">{l.memo}</div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {fmtCurrency(l.amount)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          Dr {fmtCurrency(l.debit)} · Cr {fmtCurrency(l.credit)}
                        </div>
                      </div>
                      {l.transaction_id && onInspectTxn && (
                        <button
                          onClick={() => onInspectTxn(l.transaction_id)}
                          title="Inspect AI Categorization & Journal"
                          className="p-1.5 rounded-md bg-slate-100 hover:bg-emerald-600 text-slate-600 hover:text-white transition"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};
