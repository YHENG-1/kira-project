// A dashboard figure taken apart: the terms of its formula and the lines in the books behind each.
import { gql } from "../api";

export type Metric = "TotalCash" | "GrossIncome" | "NetBurn" | "RunwayChart" | "CashSummaryChart";
export const METRICS: Metric[] = ["TotalCash", "GrossIncome", "NetBurn", "RunwayChart", "CashSummaryChart"];

export type MetricLine = {
  entry_id: number;
  /** The journal line itself. */
  line_id: number;
  /** True on a line of an entry made by hand, which is changed line by line. */
  manual: boolean;
  /** The whole amount of the bank transaction, which is what matching compares. */
  transaction_amount: number | null;
  /** How many other records are matched into the bank transaction. */
  matched_count: number;
  /** The bank and card feeds it came from: two records that share one can't be matched. */
  feed_account_ids: number[];
  /** The accounts on the other lines of its entry. */
  other_account_ids: number[];
  /** Set when the line came from a bank transaction, which has a page of its own. */
  transaction_id: number | null;
  date: string;
  party: string;
  party_color: string;
  memo: string;
  account_id: number;
  account_name: string;
  department_id: number | null;
  location_id: number | null;
  /** Who entered it by hand; empty when it came from a bank feed. */
  created_by: string;
  /** True on the line that carries a bank transaction's category and on every line entered by hand: Edit mode can change these. */
  editable: boolean;
  amount: number;
};
export type MetricComponent = {
  key: string;
  label: string;
  sign: "" | "+" | "-" | "÷";
  total: number;
  count: number;
  lines: MetricLine[];
  /** What its lines are, when that differs from the term's own name. */
  group_label: string | null;
  /** The months its lines cover, when they aren't the period being looked at. */
  range_label: string | null;
};
export type MetricChart = { metric: Metric; title: string; basis: string; unit: "money" | "months"; value: number | null; components: MetricComponent[] };

/** One period of the dashboard's charts (see backend dashboard_series.py). */
export type SeriesPoint = {
  key: string;
  revenue: number;
  expenses: number;
  receivables: number;
  income: number;
  burn: number;
  gross_burn: number;
  gross_profit: number;
  net_operating_income: number;
  net_other_income: number;
  net_income: number;
  cash: number;
  cash_accounts: { name: string; amount: number }[];
  runway: number | null;
  cash_in: number;
  financing: number;
  investing: number;
  net_cash: number;
};

/** 12 months, 4 quarters or 6 years, ending at the period that holds `end`. */
export const dashboardSeries = (interval: "month" | "quarter" | "year", end: string, count?: number): Promise<SeriesPoint[]> =>
  gql(
    `query DashboardSeries($interval: String!, $end: Date!, $count: Int) {
      dashboard_series(interval: $interval, end: $end, count: $count) {
        key revenue expenses receivables income burn gross_burn gross_profit net_operating_income net_other_income net_income
        cash cash_accounts { name amount } runway cash_in financing investing net_cash
      }
    }`,
    { interval, end, count }
  ).then((d) => d.dashboard_series);

export type AnalysisHover = {
  kind: "category" | "party";
  id: string;
  name: string;
  role: string;
  color: string;
  icon: string;
  account_type: string;
  account_subtype: string;
  history: { key: string; amount: number }[];
  parties: { id: string; name: string; color: string; amount: number; count: number }[];
  transactions: { line_id: number; transaction_id: number | null; date: string; title: string; party: boolean; party_color: string; category: string; amount: number }[];
};
export type DashboardAnalysis = { sentence: string; in_flight: boolean; hovers: AnalysisHover[] };
/** Expenses or Revenue Analysis: Kira' template sentence, marked up as Kira marks it, and what each name's hover card shows. */
export const dashboardAnalysis = (kind: "expenses" | "revenue", interval: "month" | "quarter" | "year", end: string): Promise<DashboardAnalysis> =>
  gql(
    `query DashboardAnalysis($kind: String!, $interval: String!, $end: Date!) {
      dashboard_analysis(kind: $kind, interval: $interval, end: $end) {
        sentence in_flight
        hovers {
          kind id name role color icon account_type account_subtype
          history { key amount }
          parties { id name color amount count }
          transactions { line_id transaction_id date title party party_color category amount }
        }
      }
    }`,
    { kind, interval, end }
  ).then((d) => d.dashboard_analysis);

export type Aging = {
  kind: "ar" | "ap";
  as_of: string;
  buckets: { name: string; amount: number }[];
  total: number;
  shares: number[];
  parties: { id: number; name: string; color: string; totals: number[]; total: number; rows: { id: number; number: string; date: string; due_date: string; bucket: number; amount: number }[] }[];
};
/** AR Aging (open invoices) or AP Aging (open bills) as of a day, in Kira' five buckets. */
export const agingReport = (kind: "ar" | "ap", asOf: string): Promise<Aging> =>
  gql(
    `query Aging($kind: String!, $asOf: Date!) {
      aging(kind: $kind, as_of: $asOf) {
        kind as_of total shares
        buckets { name amount }
        parties { id name color totals total rows { id number date due_date bucket amount } }
      }
    }`,
    { kind, asOf }
  ).then((d) => d.aging);

export type DashboardRunway = {
  current: { key: string; cash: number }[];
  future: { key: string; cash: number }[];
  cash_out_date: string | null;
  previous_cash_out_date: string | null;
  burn: number;
  lookback: number;
};
/** The Runway card: cash period by period, then projected until it runs out. */
export const dashboardRunway = (interval: "month" | "quarter" | "year", end: string, lookback = 3, count?: number): Promise<DashboardRunway> =>
  gql(
    `query DashboardRunway($interval: String!, $end: Date!, $lookback: Int!, $count: Int) {
      dashboard_runway(interval: $interval, end: $end, lookback: $lookback, count: $count) {
        current { key cash } future { key cash } cash_out_date previous_cash_out_date burn lookback
      }
    }`,
    { interval, end, lookback, count }
  ).then((d) => d.dashboard_runway);

export const metricChart = (metric: Metric, start: string, end: string, lookback = 3): Promise<MetricChart> =>
  gql(
    `query MetricChart($metric: String!, $start: Date!, $end: Date!, $lookback: Int!) {
      metric_chart(metric: $metric, start: $start, end: $end, lookback: $lookback) {
        metric title basis unit value
        components { key label sign total count group_label range_label lines { entry_id line_id manual transaction_amount matched_count feed_account_ids other_account_ids transaction_id date party party_color memo account_id account_name department_id location_id created_by editable amount } }
      }
    }`,
    { metric, start, end, lookback }
  ).then((d) => d.metric_chart);
