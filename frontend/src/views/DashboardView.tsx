import React, { useEffect, useState } from "react";
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  Flame,
  Hourglass,
  Landmark,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ShieldAlert,
  Info,
  Check,
  SlidersHorizontal,
  FileSpreadsheet,
} from "lucide-react";
import { api, fmtCents, fmtCurrency, getKiraAvatarColor } from "../api";
import { DashboardCards } from "../components/DashboardCards";
import { DimensionChart } from "../components/DashboardWidgets";
import { KiraChart, KiraGroupedBarChart } from "../components/KiraChart";
import { SkeletonDashboardGrid } from "../components/Skeleton";
import { Period } from "../routing";
import { listTransactions, profitAndLoss, updateTransaction } from "../graphql/books";

// The Dashboard scene shows the six main cards; these extra Kira widgets are
// switched on from the header's Edit button. Other scenes show them all.
const ALL_WIDGETS = {
  aiBriefing: true,
  kpis: true,
  charts: true,
  condensedPnl: true,
  bottomRow: true,
  byDepartment: true,
  byLocation: true,
};

interface DashboardProps {
  period?: Period | null;
  data: any;
  accounts: any[];
  subScene?: "dashboard" | "expenses" | "revenue" | "cogs";
  onNavigate: (tab: string, filter?: any) => void;
  onDrilldown: (accountId: number, label?: string) => void;
  onInspectTxn: (txnId: number) => void;
  onAskKira: (q: string) => void;
  onChanged: (msg?: string) => void;
  customizing?: boolean;
  onOpenChart?: (metric: string, period?: Period, search?: string) => void;
  onOpenEntity?: (kind: "category" | "party", id: string, role: string, period: Period) => void;
  /** Whoever may change the dashboard's layout, and how to get to its Edit page. */
  canEditLayout?: boolean;
  onEditLayout?: () => void;
}

export const DashboardView: React.FC<DashboardProps> = ({
  data,
  accounts,
  subScene = "dashboard",
  onNavigate,
  onDrilldown,
  onInspectTxn,
  onAskKira,
  onChanged,
  customizing = false,
  onOpenChart,
  onOpenEntity,
  period,
  canEditLayout = false,
  onEditLayout,
}) => {
  const [reviewItems, setReviewItems] = useState<any[]>([]);
  const [visibleWidgets, setVisibleWidgets] = useState<Record<string, boolean>>({
    aiBriefing: false,
    kpis: false,
    charts: false,
    condensedPnl: false,
    bottomRow: false,
    byDepartment: false,
    byLocation: false,
  });
  const shown: Record<string, boolean> =
    subScene === "dashboard" ? visibleWidgets : ALL_WIDGETS;

  useEffect(() => {
    listTransactions("status=needs_review&limit=5").then((res) =>
      setReviewItems(res.items || [])
    );
  }, [data]);

  async function quickVerify(txnId: number, accountId: number) {
    const res = await updateTransaction(txnId, { category_account_id: accountId, confirm: true });
    const prop = res.propagated_count || 0;
    onChanged(
      prop > 0
        ? `Verified & taught Kira AI! Auto-updated ${prop} other pending transaction${prop > 1 ? "s" : ""}.`
        : "Transaction verified from Home Checklist Queue."
    );
  }

  if (!data && subScene !== "dashboard") {
    return (
      <div className="p-6" aria-busy="true">
        <SkeletonDashboardGrid />
      </div>
    );
  }

  const latestPeriod = data?.series?.[data.series.length - 1] || {};
  const netIncomeLast =
    ((data?.revenue_last_month || 0) - (data?.expenses_last_month || 0));

  return (
    <div className="space-y-5">
      {subScene === "dashboard" && period && (
        <DashboardCards
          data={data}
          period={period}
          onNavigate={onNavigate}
          onDrilldown={onDrilldown}
          onOpenChart={onOpenChart}
          onOpenEntity={onOpenEntity}
          onInspectTxn={onInspectTxn}
          canEdit={canEditLayout}
          onEdit={onEditLayout}
        />
      )}

      {/* PortalLayoutProvider Widget Toggles */}
      {customizing && (
        <div className="kira-card flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-extrabold text-[#32497f] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#5E5BE9]" />
            Portal Widgets (Click to show/hide):
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: "aiBriefing", label: "Insight & ActionItems" },
              { key: "kpis", label: "TotalCash & Runway Cards" },
              { key: "charts", label: "SummaryLineItem Charts" },
              { key: "condensedPnl", label: "Statement (P&L) Widget" },
              { key: "bottomRow", label: "TopEntities & Variances" },
              { key: "byDepartment", label: "By Department" },
              { key: "byLocation", label: "By Location" },
            ].map((w) => (
              <button
                key={w.key}
                onClick={() =>
                  setVisibleWidgets((prev) => ({
                    ...prev,
                    [w.key]: !prev[w.key],
                  }))
                }
                className={`px-2.5 py-1 rounded-[6px] text-xs font-extrabold transition ${
                  visibleWidgets[w.key]
                    ? "bg-[#00ffbe] text-[#32497f]"
                    : "bg-[#f5f6f9] text-[#7080a5]"
                }`}
              >
                {visibleWidgets[w.key] ? "✓ " : "+ "}
                {w.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-Scene Filtered Banner for Expenses / Revenue / Cost of Revenue */}
      {subScene !== "dashboard" && (
        <div className="kira-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#98a4bf]">
              Kira Home · {subScene.toUpperCase()} Scene
            </div>
            <h2 className="text-lg font-extrabold text-[#32497f] mt-0.5">
              {subScene === "expenses"
                ? `Operating Expenses (${fmtCurrency(data.expenses_last_month)} in ${data.last_month_label})`
                : subScene === "revenue"
                ? `Operating Income (${fmtCurrency(data.revenue_last_month)} in ${data.last_month_label})`
                : `Cost of Goods Sold — Cloud & Infrastructure`}
            </h2>
          </div>
          <button
            onClick={() => onNavigate("reports")}
            className="px-3.5 py-2 rounded-[6px] bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold flex items-center gap-1.5 transition"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#00ffbe]" />
            View Full Statement
          </button>
        </div>
      )}

      {/* 1. Insight Widget + ActionItems Queue */}
      {shown.aiBriefing && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Kira AI Insight Widget (PortalLayoutProvider: Insight) */}
          <div className="xl:col-span-7 kira-card flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[14px] font-extrabold text-[#32497f] flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-white"
                      style={{
                        background:
                          "linear-gradient(84deg, #399CD4 -4.07%, #5E5BE9 95.1%)",
                      }}
                    >
                      <Sparkles className="w-3 h-3" />
                    </span>
                    Executive Financial Insight
                  </div>
                  <div className="text-[12px] text-[#98a4bf]">
                    {data.last_month_label} · Autonomous General Ledger®
                  </div>
                </div>
                <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-[6px] bg-[#00ffbe] text-[#32497f]">
                  Live Reconciled
                </span>
              </div>
              <p className="text-[13.5px] text-[#32497f] leading-relaxed pt-1">
                {data.narrative?.text}
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-[#eaedf2] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  "Why did expenses change?",
                  "What's our runway?",
                  "Top vendors this year",
                ].map((q) => (
                  <button
                    key={q}
                    onClick={() => onAskKira(q)}
                    className="text-xs px-2.5 py-1 rounded-full bg-[#f5f6f9] hover:bg-[#f1f5fd] text-[#32497f] hover:text-[#205DFC] transition font-semibold"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <button
                onClick={() => onNavigate("reports")}
                className="text-xs font-extrabold text-[#32497f] hover:text-[#2490ce] flex items-center gap-1 transition"
              >
                Open Statements <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Kira ActionItems / Checklist Review Queue (TransactionsCard-CV5DcnOq.css) */}
          <div className="xl:col-span-5 kira-card flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-[14px] font-extrabold text-[#32497f] flex items-center gap-2">
                    Action Items · Close Checklist
                    {data.needs_review > 0 && (
                      <span className="px-2 py-0.2 rounded-[6px] bg-[#00ffbe] text-[#32497f] text-[11px] font-extrabold">
                        {data.needs_review}
                      </span>
                    )}
                  </h3>
                  <p className="text-[12px] text-[#98a4bf]">
                    Transactions flagged for human verification
                  </p>
                </div>
                <button
                  onClick={() => onNavigate("checklist")}
                  className="text-xs font-extrabold text-[#2490ce] hover:text-[#32497f]"
                >
                  View All →
                </button>
              </div>

              {reviewItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#98a4bf] flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-6 h-6 text-[#00a69c]" />
                  All transactions have been autonomously booked!
                </div>
              ) : (
                <div className="divide-y divide-[#eaedf2]">
                  {reviewItems.slice(0, 3).map((t) => (
                    <div
                      key={t.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div
                        onClick={() => onInspectTxn(t.id)}
                        className="min-w-0 flex-1 cursor-pointer group"
                      >
                        <div className="font-extrabold text-[#32497f] group-hover:text-[#2490ce] flex items-center gap-1.5 truncate">
                          {t.description}
                          {t.flags?.includes("duplicate") && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#da576e]/15 text-[#da576e] font-mono">
                              Duplicate
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#98a4bf] font-mono truncate">
                          {t.date} · {fmtCurrency(t.amount)}
                        </div>
                      </div>
                      <select
                        value={t.category?.id || ""}
                        onChange={(e) =>
                          quickVerify(t.id, Number(e.target.value))
                        }
                        className="bg-[#f5f6f9] border border-[#c1c8d9] rounded-[6px] px-2 py-1 text-[11px] text-[#32497f] font-semibold max-w-[155px] focus:outline-none"
                      >
                        <option value="">Assign Category…</option>
                        {accounts
                          .filter((a) => a.subtype !== "suspense")
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name}
                            </option>
                          ))}
                      </select>
                      {t.category?.id && (
                        <button
                          onClick={() => quickVerify(t.id, t.category.id)}
                          title="Confirm Category"
                          className="p-1.5 rounded-[6px] bg-[#00ffbe] hover:opacity-90 text-[#32497f] transition"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. 4 Modular Portal KPI Cards (ComponentSummary-D76RTUWO.css) */}
      {shown.kpis && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Total Cash */}
          <div className="kira-card flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-extrabold text-[#32497f]">
                  Total Cash
                </div>
                <div className="text-[12px] text-[#98a4bf]">
                  Mercury Checking & Treasury
                </div>
              </div>
              <Landmark className="w-4 h-4 text-[#2c9d80]" />
            </div>
            <div className="mt-3">
              <div className="font-mono text-2xl font-extrabold text-[#32497f] tabular-nums">
                {fmtCurrency(data.cash)}
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-[#eaedf2] space-y-1">
                {data.cash_accounts?.map((a: any) => (
                  <button
                    key={a.id}
                    onClick={() => onDrilldown(a.id, `${a.name} Ledger`)}
                    className="w-full flex items-center justify-between text-xs text-[#7080a5] hover:text-[#32497f] transition"
                  >
                    <span className="font-medium">{a.name}</span>
                    <span className="font-mono text-[#32497f] font-bold tabular-nums">
                      {fmtCurrency(a.balance)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Monthly Net Burn */}
          <div className="kira-card flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-extrabold text-[#32497f]">
                  Net Burn
                </div>
                <div className="text-[12px] text-[#98a4bf]">
                  Trailing 3-month average
                </div>
              </div>
              <Flame className="w-4 h-4 text-[#fb902f]" />
            </div>
            <div className="mt-3">
              <div className="font-mono text-2xl font-extrabold text-[#32497f] tabular-nums">
                {fmtCurrency(data.burn)}
                <span className="text-xs font-normal text-[#98a4bf]">/mo</span>
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-[#eaedf2] flex items-center justify-between text-xs text-[#7080a5]">
                <span>{data.last_month_label} Expenses</span>
                <span className="font-mono text-[#32497f] font-bold tabular-nums">
                  {fmtCurrency(data.expenses_last_month)}{" "}
                  {data.expenses_mom !== null && (
                    <span
                      style={{
                        color: data.expenses_mom > 0 ? "#fb902f" : "#2c9d80",
                      }}
                    >
                      ({data.expenses_mom > 0 ? "+" : ""}
                      {data.expenses_mom}%)
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Runway */}
          <div className="kira-card flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-extrabold text-[#32497f]">
                  Runway
                </div>
                <div className="text-[12px] text-[#98a4bf]">
                  At current net burn rate
                </div>
              </div>
              <Hourglass className="w-4 h-4 text-[#2490ce]" />
            </div>
            <div className="mt-3">
              <div className="font-mono text-2xl font-extrabold text-[#32497f] tabular-nums">
                {data.runway_months
                  ? `${data.runway_months} mos`
                  : "∞ Cash Positive"}
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-[#eaedf2] flex items-center justify-between text-xs text-[#7080a5]">
                <span>Brex Card · Open AP</span>
                <span className="font-mono text-[#32497f] font-bold tabular-nums">
                  {fmtCurrency(data.card_balance)} · {fmtCurrency(data.ap)}
                </span>
              </div>
            </div>
          </div>

          {/* Revenue */}
          <div className="kira-card flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-extrabold text-[#32497f]">
                  Revenue
                </div>
                <div className="text-[12px] text-[#98a4bf]">
                  {data.last_month_label} accrual income
                </div>
              </div>
              {data.revenue_mom >= 0 ? (
                <TrendingUp className="w-4 h-4 text-[#79c37e]" />
              ) : (
                <TrendingDown className="w-4 h-4 text-[#fb902f]" />
              )}
            </div>
            <div className="mt-3">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-extrabold text-[#32497f] tabular-nums">
                  {fmtCurrency(data.revenue_last_month)}
                </span>
                {data.revenue_mom !== null && (
                  <span
                    className="text-xs font-mono font-bold px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor:
                        data.revenue_mom >= 0
                          ? "rgba(121, 195, 126, 0.16)"
                          : "rgba(251, 144, 47, 0.16)",
                      color: data.revenue_mom >= 0 ? "#2c9d80" : "#dc812d",
                    }}
                  >
                    {data.revenue_mom >= 0 ? "+" : ""}
                    {data.revenue_mom}%
                  </span>
                )}
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-[#eaedf2] flex items-center justify-between text-xs text-[#7080a5]">
                <span>Accounts Receivable</span>
                <button
                  onClick={() => onNavigate("invoices")}
                  className="font-mono text-[#32497f] font-bold hover:text-[#2490ce]"
                >
                  {fmtCurrency(data.ar)}{" "}
                  {data.overdue_invoices > 0 && (
                    <span className="text-[#fb902f]">
                      ({data.overdue_invoices} overdue)
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. SummaryLineItemChart & TotalCash Stacked Chart Row */}
      {shown.charts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="kira-card">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#32497f]">
                  Revenue vs. Expenses
                </h3>
                <p className="text-[12px] text-[#98a4bf]">
                  Last 12 months
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <span className="flex items-center gap-1.5 text-[#32497f]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#33BDD0]" /> Revenue
                </span>
                <span className="flex items-center gap-1.5 text-[#32497f]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#FA8072]" /> Expenses
                </span>
              </div>
            </div>
            <div className="h-60">
              <KiraGroupedBarChart
                keys={(data.series || []).map((s: any) => s.key || s.month)}
                rawLabels={!data.series?.[0]?.key}
                height={232}
                series={[
                  {
                    name: "Revenue",
                    topColor: "#89E3E9",
                    bottomColor: "#AEF2D6",
                    selTopColor: "#33E4C5",
                    selBottomColor: "#71F5BB",
                    values: (data.series || []).map((s: any) => s.revenue || 0),
                  },
                  {
                    name: "Expenses",
                    topColor: "#F6DFAC",
                    bottomColor: "#FDB9AB",
                    selTopColor: "#FCE6B6",
                    selBottomColor: "#FF997A",
                    values: (data.series || []).map((s: any) => s.expenses || 0),
                  },
                ]}
              />
            </div>
          </div>

          <div className="kira-card">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#32497f]">
                  Cash & Runway
                </h3>
                <p className="text-[12px] text-[#98a4bf]">
                  Last 12 months
                </p>
              </div>
              <span className="font-mono text-xs font-extrabold text-[#32497f] bg-[#00ffbe] px-2.5 py-0.5 rounded-[6px]">
                {fmtCurrency(data.cash, true)}
              </span>
            </div>
            <div className="h-60">
              <KiraChart
                keys={(data.series || []).map((s: any) => s.key || s.month)}
                rawLabels={!data.series?.[0]?.key}
                interval="month"
                kind="line"
                height={200}
                values={(data.series || []).map((s: any) => s.cash ?? 0)}
                tooltip={(i) => (
                  <div className="dch-tip-list">
                    <div>
                      <small>{data.series[i]?.month || data.series[i]?.key}</small>
                      <b>{fmtCents(data.series[i]?.cash || 0)}</b>
                    </div>
                  </div>
                )}
              />
            </div>
          </div>
        </div>
      )}

      {/* Revenue and spend split by department or location, from the same P&L drill-down as Reports. */}
      {(shown.byDepartment || shown.byLocation) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {shown.byDepartment && <DimensionChart kind="department" customizing={customizing} onOpen={() => onNavigate("departments")} />}
          {shown.byLocation && <DimensionChart kind="location" customizing={customizing} onOpen={() => onNavigate("locations")} />}
        </div>
      )}

      {/* 4. Portal Statement Card (Condensed Profit & Loss Widget) */}
      {shown.condensedPnl && (
        <div className="kira-card !p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#eaedf2] flex items-center justify-between">
            <div>
              <h3 className="text-[14px] font-extrabold text-[#32497f]">
                Profit & Loss
              </h3>
              <p className="text-[12px] text-[#98a4bf]">
                {data.last_month_label} summary
              </p>
            </div>
            <button
              onClick={() => onNavigate("reports")}
              className="text-xs font-extrabold text-[#2490ce] hover:text-[#32497f] flex items-center gap-1"
            >
              View Statement <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#eaedf2] text-xs">
            <div
              onClick={() => onNavigate("reports")}
              className="p-4 hover:bg-[#f5f6f9] cursor-pointer transition flex items-center justify-between"
            >
              <span className="flex items-center gap-2 font-bold text-[#32497f]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#33BDD0]" />
                Revenue
              </span>
              <span className="font-mono font-extrabold text-sm text-[#32497f]">
                {fmtCurrency(data.revenue_last_month || latestPeriod.revenue || 0)}
              </span>
            </div>
            <div
              onClick={() => onNavigate("reports")}
              className="p-4 hover:bg-[#f5f6f9] cursor-pointer transition flex items-center justify-between"
            >
              <span className="flex items-center gap-2 font-bold text-[#32497f]">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FA8072]" />
                Operating Expenses & COGS
              </span>
              <span className="font-mono font-extrabold text-sm text-[#32497f]">
                {fmtCurrency(
                  data.expenses_last_month || latestPeriod.expenses || 0
                )}
              </span>
            </div>
            <div
              onClick={() => onNavigate("reports")}
              className="p-4 hover:bg-[#f5f6f9] cursor-pointer transition flex items-center justify-between"
            >
              <span className="flex items-center gap-2 font-extrabold text-[#32497f]">
                <span
                  className="w-2.5 h-2.5 rounded-xs"
                  style={{
                    backgroundColor: netIncomeLast >= 0 ? "#79c37e" : "#fb902f",
                  }}
                />
                Net Income
              </span>
              <span
                className="font-mono font-extrabold text-sm"
                style={{ color: netIncomeLast >= 0 ? "#2c9d80" : "#dc812d" }}
              >
                {fmtCurrency(netIncomeLast)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 5. Bottom 3-Column Row: Variance Drivers, Top Expenses, Top Vendors */}
      {shown.bottomRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Variance Drivers & Alerts */}
          <div className="kira-card flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#32497f]">
                  Insights & Variances
                </h3>
                <p className="text-[12px] text-[#98a4bf]">
                  {data.last_month_label}
                </p>
              </div>
              <span className="text-xs font-mono text-[#7080a5]">
                {data.insights?.length || 0} active
              </span>
            </div>
            <div className="space-y-2 flex-1 overflow-y-auto max-h-72 pr-1">
              {data.insights?.map((ins: any) => {
                const isCrit = ins.severity === "critical";
                const isWarn = ins.severity === "warning";
                return (
                  <div
                    key={ins.id}
                    onClick={() => {
                      if (ins.transaction_id) onInspectTxn(ins.transaction_id);
                      else if (ins.account_id)
                        onDrilldown(ins.account_id, ins.title);
                      else if (ins.party_id)
                        onNavigate("vendors", { partyId: ins.party_id });
                      else if (ins.kind === "ar") onNavigate("invoices");
                    }}
                    className="p-3 rounded-[8px] bg-[#f5f6f9] hover:bg-[#f1f5fd] cursor-pointer transition group"
                  >
                    <div className="flex items-start gap-2.5">
                      {isCrit ? (
                        <ShieldAlert className="w-4 h-4 text-[#da576e] shrink-0 mt-0.5" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-4 h-4 text-[#fb902f] shrink-0 mt-0.5" />
                      ) : (
                        <Info className="w-4 h-4 text-[#2490ce] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-[#32497f] group-hover:text-[#2490ce] flex items-center justify-between gap-2">
                          <span className="truncate">{ins.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition shrink-0" />
                        </div>
                        <p className="text-xs text-[#7080a5] mt-0.5 leading-relaxed">
                          {ins.detail}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Expense Composition */}
          <div className="kira-card flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#32497f]">
                  Expenses by Category
                </h3>
                <p className="text-[12px] text-[#98a4bf]">
                  {data.last_month_label}
                </p>
              </div>
            </div>
            <div className="space-y-3 flex-1">
              {data.expense_breakdown?.map((item: any, idx: number) => {
                const max = data.expense_breakdown[0]?.amount || 1;
                const pct = Math.min(100, Math.round((item.amount / max) * 100));
                return (
                  <div
                    key={idx}
                    onClick={() =>
                      item.account_id && onDrilldown(item.account_id, item.name)
                    }
                    className={`${
                      item.account_id ? "cursor-pointer group" : ""
                    } space-y-1`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#32497f] font-bold group-hover:text-[#2490ce] truncate">
                        {item.name}
                      </span>
                      <span className="font-mono text-[#32497f] font-extrabold tabular-nums">
                        {fmtCurrency(item.amount)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#eaedf2] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#FA8072] group-hover:bg-[#2490ce] transition-colors"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* TopEntities (Top Vendors) */}
          <div className="kira-card flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#32497f]">
                  Top Vendors
                </h3>
                <p className="text-[12px] text-[#98a4bf]">
                  Last 90 days
                </p>
              </div>
              <button
                onClick={() => onNavigate("vendors")}
                className="text-xs font-extrabold text-[#2490ce] hover:text-[#32497f]"
              >
                All Vendors →
              </button>
            </div>
            <div className="divide-y divide-[#eaedf2] flex-1">
              {data.top_vendors?.map((v: any) => (
                <div
                  key={v.party_id}
                  onClick={() =>
                    onNavigate("vendors", { partyId: v.party_id })
                  }
                  className="py-2.5 flex items-center justify-between cursor-pointer kira-row-hover px-2 -mx-2 rounded-md transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-6 h-6 rounded-[3px] flex items-center justify-center text-[11px] font-medium text-white shrink-0 uppercase"
                      style={{ backgroundColor: getKiraAvatarColor(v.color || v.name) }}
                    >
                      {v.name.slice(0, 1)}
                    </span>
                    <span className="text-xs font-bold text-[#32497f] truncate">
                      {v.name}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-extrabold text-[#32497f] tabular-nums">
                    {fmtCurrency(v.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
