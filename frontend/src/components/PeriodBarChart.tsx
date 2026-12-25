import React, { useEffect, useMemo, useState } from "react";
import { api, fmtCurrency } from "../api";
import { KiraChart } from "./KiraChart";
import { ChartZeroState } from "./ChartZeroState";
import { periodRange, type Period } from "../routing";
import { trendParams, type TrendWho } from "./TrendChart";

/** Kira' category page chart (measured 2026-11-21, rv3 spec 2.3): a range shows its own buckets (Last 3 Months = 3,
 * YTD = 11, Last 12 Months = 12); a single period shows the default history (12 months, 10 quarters or 10 years). Only
 * the last bucket is highlighted, and the header shows that bucket's amount and label with its change on the one before. */

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const addMonths = (key: string, n: number) => {
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const Q = (k: string) => Math.floor((Number(k.slice(5, 7)) - 1) / 3) + 1;

export const PeriodBarChart: React.FC<{
  who: TrendWho;
  period: Period;
  name: string;
  goodWhenUp: boolean;
}> = ({ who, period, name, goodWhenUp }) => {
  const unit = period.type === "quarter" ? 3 : period.type === "year" ? 12 : 1;
  const isRange = Boolean((period.count || 1) > 1 || period.ytd || period.allTime);
  const count = isRange ? (period.allTime ? 10 : period.count || 1) : period.type === "month" ? 12 : 10;
  const end = periodRange(period).end;
  // The bucket the period ends in, as a month key (a quarter's / year's last month).
  const lastMonth = end.slice(0, 7);
  const months = Math.min(132, (count + 1) * unit);
  const [data, setData] = useState<{ kind: string; points: { month: string; value: number }[] } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    const qs = new URLSearchParams({
      months: String(Math.max(2, months)),
      end: lastMonth,
      ...trendParams(who),
    });
    api<{ kind: string; points: { month: string; value: number }[] }>(`/api/category-trend?${qs}`).then(
      (d) => live && setData(d),
      () => live && setData({ kind: "activity", points: [] })
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who.group, who.account_id, who.department_id, who.location_id, who.dimension, months, lastMonth]);

  const buckets = useMemo(() => {
    const at = new Map((data?.points || []).map((p) => [p.month.slice(0, 7), p.value]));
    const balance = data?.kind === "balance";
    // count + 1 buckets ending with the period's last month (the extra one is for the first change).
    return Array.from({ length: count + 1 }, (_, b) => {
      const endKey = addMonths(lastMonth, -(count - b) * unit);
      const startKey = addMonths(endKey, -(unit - 1));
      const ms = Array.from({ length: unit }, (_, i) => addMonths(startKey, i));
      const value = balance ? at.get(endKey) || 0 : ms.reduce((t, m) => t + (at.get(m) || 0), 0);
      return { key: `${startKey}-01`, value };
    });
  }, [data, count, unit, lastMonth]);
  const shown = buckets.slice(1);
  const n = shown.length;
  const at = hover ?? n - 1;
  const cur = shown[at];
  const prev = buckets[at];
  const label = (k: string) =>
    !k ? "" : period.type === "quarter" ? `Q${Q(k)} ${k.slice(0, 4)}` : period.type === "year" ? k.slice(0, 4) : `${LONG[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const short = (k: string) =>
    period.type === "quarter" ? `Q${Q(k)} '${k.slice(2, 4)}` : period.type === "year" ? `'${k.slice(2, 4)}` : `${SHORT[Number(k.slice(5, 7)) - 1]} '${k.slice(2, 4)}`;
  const pct = prev && prev.value ? ((cur.value - prev.value) / Math.abs(prev.value)) * 100 : null;
  const up = (pct || 0) >= 0;
  const good = up === goodWhenUp;

  return (
    <div className="cp-chart-card">
      <div className="cp-chart-head">
        <div>
          <h2>{name}</h2>
          <div className="cp-chart-sub">{cur ? label(cur.key) : ""}</div>
        </div>
        {cur && (
          <div className="cp-chart-right">
            <div className="cp-chart-total">{fmtCurrency(cur.value)}</div>
            {pct !== null && isFinite(pct) && (
              <span className="tc-change">
                <span className={good ? "good" : "bad"}>
                  <i className={up ? "up" : "down"} aria-hidden="true" />
                  {Math.abs(pct) < 1 ? "Under 1%" : `${Math.round(Math.abs(pct))}%`}
                </span>{" "}
                vs {short(prev.key)}
              </span>
            )}
          </div>
        )}
      </div>
      {data === null ? (
        <ChartZeroState variant="bar" busy height={190} className="cp-ghost-zero" />
      ) : shown.some((b) => b.value !== 0) ? (
        <div className="cp-trend">
          <KiraChart
            keys={shown.map((b) => b.key)}
            interval={period.type}
            kind="bar"
            values={shown.map((b) => b.value)}
            selected={n - 1}
            height={218}
            onHover={setHover}
          />
        </div>
      ) : (
        <ChartZeroState variant="bar" label="No Activity" height={190} className="cp-ghost-zero" />
      )}
    </div>
  );
};
