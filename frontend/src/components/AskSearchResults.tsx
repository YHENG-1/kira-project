// What the Ask Kira box shows while a name is being typed: the categories and parties it
// matches, each with its last twelve months, then the matching transactions, newest first.
import React from "react";
import { Building2, Maximize2, Tag, User } from "lucide-react";
import { fmtCurrency } from "../api";
import type { SearchHit, SearchResult, YearSummary } from "../graphql/statements";

export type Found = { text: string; top: SearchResult; transactions: SearchResult };

/** The name, with the typed letters picked out. */
function Marked({ text, hit, field }: { text: string; hit: SearchHit; field: string }) {
  const at = hit.highlights.find((h) => h.field === field);
  if (!at) return <>{text}</>;
  return (
    <>
      {text.slice(0, at.start)}
      <mark className="bg-transparent text-[#5E8BE8]">{text.slice(at.start, at.end)}</mark>
      {text.slice(at.end)}
    </>
  );
}

/** Twelve thin bars: the shape of the year, not a chart to read values from. */
function Months({ values }: { values: number[] }) {
  const peak = Math.max(...values.map((v) => Math.abs(v)), 1);
  return (
    <span className="flex items-end gap-[2px] h-7" aria-hidden="true">
      {values.map((v, i) => (
        <i
          key={i}
          className={`w-[3px] rounded-sm ${v < 0 ? "bg-[#f5c9a8]" : "bg-[#9fe8d8]"}`}
          style={{ height: `${Math.max(2, (Math.abs(v) / peak) * 28)}px`, opacity: v === 0 ? 0.35 : 1 }}
        />
      ))}
    </span>
  );
}

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });

export const AskSearchResults: React.FC<{
  found: Found;
  /** Each shown category's or party's last twelve months; they arrive a moment after the names. */
  summaries: Record<string, YearSummary>;
  expanded: boolean;
  onExpand: () => void;
  onOpen: (path: string) => void;
}> = ({ found, summaries, expanded, onExpand, onOpen }) => {
  const categories = new Map<string, any>((found.top.entities.categories || []).map((c: any) => [c.id, c]));
  const parties = new Map<string, any>((found.top.entities.parties || []).map((p: any) => [p.id, p]));
  const transactions = new Map<string, any>((found.transactions.entities.transactions || []).map((t: any) => [t.id, t]));
  const hidden = found.top.total - found.top.results.length + (found.transactions.total - found.transactions.results.length);

  return (
    <div role="region" aria-label="Search Results" className="flex flex-col min-h-0">
      <div className="px-6 py-4 border-b border-[#eaedf2] flex items-center justify-between">
        <h3 className="text-[15px] font-extrabold text-[#32497f]">Search Results</h3>
        {hidden > 0 && !expanded && (
          <button
            type="button"
            onClick={onExpand}
            className="px-3 py-1.5 rounded-full bg-[#eef1f6] text-[12.5px] font-extrabold text-[#32497f] flex items-center gap-1.5 hover:bg-[#e3e8f0]"
          >
            <Maximize2 className="w-3.5 h-3.5" /> See {hidden} more
          </button>
        )}
      </div>

      <div className="overflow-y-auto">
        {found.top.results.map((hit) => {
          const isCategory = hit.objectId.kind === "Category";
          const item = (isCategory ? categories : parties).get(hit.objectId.id);
          if (!item) return null;
          const Icon = isCategory ? Tag : item.kind === "customer" ? User : Building2;
          const path = isCategory ? `/category/${item.id}` : item.kind === "customer" ? "/customers" : "/vendors";
          const year = summaries[`${hit.objectId.kind}-${hit.objectId.id}`];
          return (
            <button
              key={`${hit.objectId.kind}-${hit.objectId.id}`}
              type="button"
              onClick={() => onOpen(path)}
              className="w-full px-6 py-3.5 border-b border-[#eaedf2] flex items-center gap-4 text-left hover:bg-[#f5f6f9]"
            >
              <Icon className="w-5 h-5 text-[#7080a5] shrink-0" strokeWidth={1.6} />
              <span className="flex-1 min-w-0 truncate text-[15px] text-[#32497f]">
                <Marked text={item.name} hit={hit} field="name" />
              </span>
              {year && <Months values={year.values} />}
              <span className="text-right shrink-0 min-h-[38px]">
                {year && (
                  <>
                    <b className={`block text-[15px] font-extrabold ${year.total < 0 ? "text-[#00a69c]" : "text-[#32497f]"}`}>
                      {fmtCurrency(year.total)}
                    </b>
                    <small className="text-[11px] text-[#7080a5]">Last 12 Months</small>
                  </>
                )}
              </span>
            </button>
          );
        })}

        {found.transactions.results.length > 0 && (
          <table className="w-full text-left">
            <thead>
              <tr className="text-[11px] text-[#7080a5]">
                <th className="font-normal px-6 py-2.5 w-24">Date</th>
                <th className="font-normal py-2.5">Party</th>
                <th className="font-normal px-6 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {found.transactions.results.map((hit) => {
                const t = transactions.get(hit.objectId.id);
                if (!t) return null;
                return (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    role="link"
                    onClick={() => onOpen(`/transactions/${t.id}`)}
                    onKeyDown={(e) => e.key === "Enter" && onOpen(`/transactions/${t.id}`)}
                    className="border-t border-[#eaedf2] cursor-pointer hover:bg-[#f5f6f9]"
                  >
                    <td className="px-6 py-3 align-top">
                      <b className="block text-[13.5px] font-extrabold text-[#32497f]">{shortDate(t.date)}</b>
                      <small className="text-[11px] text-[#7080a5]">{t.date.slice(0, 4)}</small>
                    </td>
                    <td className="py-3 min-w-0">
                      <span className="block text-[14.5px] text-[#32497f]">
                        {t.partyName ? <Marked text={t.partyName} hit={hit} field="party.name" /> : "No Party"}
                      </span>
                      <small className="block text-[11.5px] text-[#7080a5] truncate max-w-[340px]">
                        <Marked text={t.description} hit={hit} field="description" />
                        {" · "}
                        <Marked text={t.categoryName} hit={hit} field="category.name" />
                      </small>
                    </td>
                    <td className={`px-6 py-3 text-right text-[15px] font-extrabold ${t.amountCents > 0 ? "text-[#00a69c]" : "text-[#32497f]"}`}>
                      {fmtCurrency(t.amountCents / 100)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
