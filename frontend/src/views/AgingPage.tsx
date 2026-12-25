// AR / AP Aging on a page of its own, as Kira shows it at /chart/ARAging and /chart/APAging:
// the summary chart (hovering a bar names its bucket, "1-30 Days Overdue", and its amount), then
// the detail by customer or vendor with a total line each, the total outstanding and each
// bucket's share of it.
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useState } from "react";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, Download, Maximize2, Minimize2, Plus } from "lucide-react";
import { fmtCents } from "../api";
import { agingReport, type Aging } from "../graphql/metrics";
import { Period, periodLabel, periodRange, stepPeriod } from "../routing";
import { AGING_BUCKETS, AgingChart, agingTitle } from "../components/AgingChart";
import { BreakdownChartLoadingSkeleton, SkeletonTableRows } from "../components/Skeleton";
import "../chart-page.css";

const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Aging is counted as of today while the period is going on, else as of its last day. */
export const agingAsOf = (period: Period) => {
  const { end } = periodRange(period);
  const today = localIso(new Date());
  return end < today ? end : today;
};
export const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-MY", { month: "long", day: "numeric", year: "numeric" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-MY", { month: "short", day: "numeric", year: "numeric" });
const whole = (v: number) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", maximumFractionDigits: 0 }).format(v);

export function AgingPage({
  kind,
  period,
  onBack,
  backLabel = "Back to Dashboard",
  onHome,
  onChangePeriod,
  onAddTransaction,
}: {
  kind: "ar" | "ap";
  period: Period;
  onBack: () => void;
  /** "Back to <page you came from>", as Kira labels it; "Back to Dashboard" when opened directly. */
  backLabel?: string;
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  onChangePeriod: (p: Period) => void;
  onAddTransaction: () => void;
}) {
  const asOf = agingAsOf(period);
  const { end } = periodRange(period);
  const [data, setData] = useState<Aging | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null);
    agingReport(kind, asOf).then((a) => live && setData(a));
    return () => {
      live = false;
    };
  }, [kind, asOf]);
  const short = kind === "ap" ? "AP" : "AR";
  const full = kind === "ap" ? "Accounts Payable" : "Accounts Receivable";
  const people = kind === "ap" ? "Payables" : "Receivables";
  const empty = !!data && data.total === 0;
  const amounts = data ? data.buckets.map((b) => b.amount) : [];

  function download() {
    if (!data) return;
    const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [["", "Invoice Date", "Due Date", "Invoice #", ...AGING_BUCKETS, "Total"]];
    for (const p of data.parties) {
      for (const r of p.rows) {
        lines.push([p.name, r.date, r.due_date, r.number, ...AGING_BUCKETS.map((_, i) => (r.bucket === i ? String(r.amount) : "")), String(r.amount)]);
      }
      lines.push([`Total ${p.name}`, "", "", "", ...p.totals.map(String), String(p.total)]);
    }
    lines.push([`Total Outstanding ${people}`, "", "", "", ...amounts.map(String), String(data.total)]);
    lines.push(["Percentage of total", "", "", "", ...data.shares.map((s) => `${s}%`), "100%"]);
    const blob = new Blob([lines.map((l) => l.map(cell).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${short} Aging Detail as of ${end}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="kch-page">
      <div className={`kch-back-wrap ${pairClass(backLabel, onHome)}`}>
        <button type="button" className="kch-back" onClick={onBack}>
          <ArrowLeft size={18} /> {backLabel}
        </button>
        <HomeButton backLabel={backLabel} onHome={onHome} />
      </div>
      <div className="kch-stage">
        <div className={`kch-panel ${wide ? "wide" : ""}`}>
          <header>
            <h1>{short} Aging Summary</h1>
            <button type="button" className="kch-round" aria-label={wide ? "Restore" : "Maximize"} title={wide ? "Restore" : "Maximize"} onClick={() => setWide((v) => !v)}>
              {wide ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </header>
          <div className="kch-band">
            <div className="kch-stepper">
              <button type="button" aria-label="Previous period" onClick={() => onChangePeriod(stepPeriod(period, -1))}>
                <ChevronLeft size={18} />
              </button>
              <span>
                <Calendar size={18} strokeWidth={1.7} /> {periodLabel(period).filter(Boolean).join(" ")}
              </span>
              <button type="button" aria-label="Next period" onClick={() => onChangePeriod(stepPeriod(period, 1))}>
                <ChevronRight size={18} />
              </button>
            </div>
            <button type="button" className="kch-pill" onClick={onAddTransaction}>
              <Plus size={20} strokeWidth={1.7} /> Add Transaction
            </button>
          </div>
          <div className="kch-body">
            <section className="kch-card">
              <div className="kch-card-head">
                <div>
                  <h2>{hovered === null ? `${full} Aging Summary` : agingTitle(hovered)}</h2>
                  <p>as of {longDate(asOf)}</p>
                </div>
                {data && <strong>{fmtCents(hovered === null ? data.total : amounts[hovered])}</strong>}
              </div>
              <div className="kch-chart kag-page-chart">
                {!data ? (
                  <BreakdownChartLoadingSkeleton height={280} />
                ) : empty ? (
                  <div className="kch-none">No Activity</div>
                ) : (
                  <AgingChart amounts={amounts} size="l" height={300} hovered={hovered} onHover={setHovered} />
                )}
              </div>
            </section>

            <section className="kch-card kag-detail">
              <div className="kag-detail-head">
                <h2>{short} Aging Detail</h2>
                <button type="button" className="kag-download" onClick={download} disabled={!data}>
                  <Download size={16} strokeWidth={1.8} /> Download
                </button>
              </div>
              <p className="kag-asof">as of {longDate(end)}</p>
              {!data ? (
                <SkeletonTableRows rows={5} cols={6} />
              ) : (
                <table className="kag-table">
                  <thead>
                    <tr>
                      <th colSpan={3} />
                      {AGING_BUCKETS.map((b) => (
                        <th key={b} className="num">
                          {b}
                        </th>
                      ))}
                      <th className="num">Total</th>
                    </tr>
                  </thead>
                  {data.parties.map((p) => (
                    <tbody key={p.id}>
                      <tr className="kag-party">
                        <td colSpan={9}>{p.name}</td>
                      </tr>
                      <tr className="kag-sub">
                        <td>Invoice Date</td>
                        <td>Due Date</td>
                        <td>Invoice #</td>
                        {AGING_BUCKETS.map((b) => (
                          <td key={b} className="num">
                            {b}
                          </td>
                        ))}
                        <td className="num">Total</td>
                      </tr>
                      {p.rows.map((r) => (
                        <tr key={r.id} className="kag-row">
                          <td>{shortDate(r.date)}</td>
                          <td>{shortDate(r.due_date)}</td>
                          <td>#{r.number}</td>
                          {AGING_BUCKETS.map((_, i) => (
                            <td key={i} className="num">
                              {r.bucket === i ? whole(r.amount) : "-"}
                            </td>
                          ))}
                          <td className="num">{whole(r.amount)}</td>
                        </tr>
                      ))}
                      <tr className="kag-total">
                        <td colSpan={3}>Total {p.name}</td>
                        {p.totals.map((t, i) => (
                          <td key={i} className="num">
                            {whole(t)}
                          </td>
                        ))}
                        <td className="num">{whole(p.total)}</td>
                      </tr>
                    </tbody>
                  ))}
                  <tfoot>
                    <tr className="kag-grand">
                      <td colSpan={3}>Total Outstanding {people}</td>
                      {amounts.map((t, i) => (
                        <td key={i} className="num">
                          {whole(t)}
                        </td>
                      ))}
                      <td className="num">{whole(data.total)}</td>
                    </tr>
                    <tr className="kag-share">
                      <td colSpan={3}>Percentage of total</td>
                      {data.shares.map((s, i) => (
                        <td key={i} className="num">
                          {s}%
                        </td>
                      ))}
                      <td className="num">{data.total ? "100%" : "0%"}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
