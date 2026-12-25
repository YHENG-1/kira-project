// URL scheme: /@{workspace}/{section}/{year}/{month|quarter|year}/{value}
// Bad or period-less URLs redirect to a valid page instead of showing a 404.

/** The legal entity being worked on: the /@slug in the address. Every legal entity has its own books, as in Kira. */
export let WORKSPACE_SLUG = (() => {
  const m = typeof location !== "undefined" ? location.pathname.match(/^\/@([a-z0-9-]+)/) : null;
  return m ? m[1] : "";
})();
export function setWorkspaceSlug(slug: string) {
  WORKSPACE_SLUG = slug;
}

export type PeriodType = "month" | "quarter" | "year";
export interface Period {
  type: PeriodType;
  year: number;
  value: number;
  /** Number of intervals in a multi-period selection (e.g. Last 3 Months => count: 3). */
  count?: number;
  /** True when the user picked "All Time". */
  allTime?: boolean;
  /** True when the user picked "Year to Date" (or Fiscal YTD). */
  ytd?: boolean;
  /** Custom Day range start (YYYY-MM-DD). */
  startDay?: string;
  /** Custom Day range end (YYYY-MM-DD). */
  endDay?: string;
}

export type StatementId = "pnl" | "balance-sheet" | "cash-flow" | "ar-aging" | "ap-aging";

export const STATEMENTS: { id: StatementId; slug: string; label: string }[] = [
  { id: "pnl", slug: "ProfitAndLoss", label: "Profit & Loss" },
  { id: "balance-sheet", slug: "BalanceSheet", label: "Balance Sheet" },
  { id: "cash-flow", slug: "CashFlow", label: "Cash Flow" },
  { id: "ar-aging", slug: "ARAging", label: "AR Aging" },
  { id: "ap-aging", slug: "APAging", label: "AP Aging" },
];

const PERIOD_ROUTES: Record<string, string> = {
  home: "home",
  home_expenses: "home/expenses",
  home_expenses_categories: "home/expenses/categories",
  home_expenses_vendors: "home/expenses/vendors",
  home_revenue: "home/revenue",
  home_revenue_categories: "home/revenue/categories",
  home_revenue_customers: "home/revenue/customers",
  checklist_Book: "checklist/Book",
  checklist_Reconcile: "checklist/Reconcile",
  checklist_Schedule: "checklist/Schedule",
  checklist_Review: "checklist/Review",
  checklist_Report: "checklist/Report",
  checklist_Close: "checklist/Close",
  home_cogs: "home/cost-of-revenue",
  home_cogs_categories: "home/cost-of-revenue/categories",
  home_cogs_suppliers: "home/cost-of-revenue/suppliers",
  banks_cards: "banks-and-cards",
  ledger: "transactions",
  reconciliations: "reconciliations",
  // Kira' Schedules (firm clients only): /schedules/<year>/month/<n>
  schedules: "schedules",
  // Kira' Custom Reports: /reports/<year>/month/<n>
  custom_reports: "reports",
};

const PLAIN_ROUTES: Record<string, string> = {
  checklist_Setup: "checklist/Setup",
  checklist_Collaboration: "checklist/Collaboration",
  checklist_BillsAndInvoices: "checklist/BillsAndInvoices",
  checklist_ClosedPeriodRequests: "checklist/ClosedPeriodRequests",
  team: "team",
  vendors: "vendors",
  customers: "customers",
  bills: "bills",
  invoices: "invoices",
  products_services: "products-services",
  discounts: "discounts",
  coa: "category-manager",
  departments: "dimension/Department",
  locations: "dimension/Location",
  vault: "vault",
  connections: "connections",
  journal: "journal",
  audit_log: "audit-log",
  rules: "agent-playbooks",
  developer: "developer",
  budgets: "budgets",
  payroll: "payroll",
};

// Older tab names still passed by some views.
const TAB_ALIASES: Record<string, string> = {
  checklist: "checklist_Book",
  transactions: "ledger",
  parties: "vendors",
  operations: "reconciliations",
};

export interface ReconcileTarget {
  accountId: number;
  month: string;
}

export interface Route {
  tab: string;
  statement: StatementId;
  period: Period | null;
  url: string;
  reconcile?: ReconcileTarget;
  transactionId?: number;
  /** A bill's page (/transactions/bill/<id>; old /bill/<id> links land here). */
  billId?: number;
  /** Create Bill: an unsaved bill (/bill/draft, as Kira). */
  billDraft?: boolean;
  /** An invoice's page (/transactions/invoice/<id>; old /invoice/<id> links land here) or Create Invoice
   * (/invoice/draft/create, as Kira). */
  invoiceRoute?: "new" | number;
  /** Connections' section, as on Kira: "" (My Connections), banks-and-cards, bills-and-expenses, payroll, reporting, ecommerce. */
  connectionsSection?: string;
  /** A catalog page of its own, as on Kira: /products-services/create|<id>, /discounts/create|<id>. */
  catalogRoute?: { kind: "item" | "discount"; target: "new" | number };
  /** A review check's Agent Instructions page (/agent-instruction/<book|review>/<check>). */
  check?: string;
  /** Category manager: "" | "new" | "<id or type>" | "<id or type>/edit". */
  category?: string;
  /** One category's own page: an account id or a top-level type such as "opex". */
  categoryKey?: string;
  /** Kira' customer / vendor page. */
  partyId?: number;
  partyKind?: "customer" | "vendor";
  /** The dashboard figure whose chart page is open. */
  chart?: string;
  /** The Settings section (and sheet) being shown. */
  settings?: string;
  categoryView?: CategoryView;
  /** A transaction added by hand, on a page of its own. */
  journalId?: number;
  /** Whether the Create Vendor / Create Customer modal route (/vendors/create or /customers/create) is active. */
  partyCreate?: boolean;
  /** A report package's page (Kira' /report/<packageId>). */
  reportId?: string;
  /** A schedule's page (/schedules/<id>), or a draft (/schedules/new?transaction=&kind=&specialization=). */
  scheduleRoute?: { target: "new" | number; draft?: { transaction?: number; kind: string; specialization: string } };
  /** Its builder: "" (Activity Log), "options" (Cover Options), "layout/<page>" (Add Graphs), "options/layout/<page>" (the page's Options). */
  reportPanel?: string;
  /** Departments / Locations manager (Kira' /dimension/Department|Location): "" | "new" | "<id>" | "<id>/edit". */
  dimension?: string;
  /** A department's or location's own page (Kira' /department/<id>, /location/<id>); "root" is the kind's top. */
  dimensionPage?: { kind: "department" | "location"; id: string };
  /** Payroll sub-section: "" | "employees" | "employees/<id>" | "leave" | "settings". */
  payroll?: string;
  /** A specific Pay Run detail page (/payroll/runs/<id>). */
  payrollRunId?: number;
}

const DIMENSION_SEARCH_KEYS = ["status", "q", "parentId"];

/** Kira' Departments / Locations manager, with what's open on its right and its filters. */
export function buildDimensionRoute(kind: "department" | "location", sub = "", search = ""): Route {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of DIMENSION_SEARCH_KEYS) {
    const value = params.get(key);
    if (value) kept.set(key, value);
  }
  const clean = /^(new|(\d+|root)(\/edit)?)$/.test(sub) ? sub : "";
  const query = kept.toString();
  return {
    tab: kind === "department" ? "departments" : "locations",
    statement: "pnl",
    period: null,
    url: `/@${WORKSPACE_SLUG}/dimension/${kind === "department" ? "Department" : "Location"}${clean ? `/${clean}` : ""}${query ? `?${query}` : ""}`,
    dimension: clean,
  };
}

/** A department's or location's own page for a period (this month by default), like a category's. */
export function buildDimensionPageRoute(
  kind: "department" | "location",
  id: string,
  period: Period | null = null,
  view: Partial<CategoryView> = {}
): Route {
  const tab = view.tab === "subcategories" ? "subcategories" : "transactions";
  const range = view.range || "";
  const p = period || currentPeriod("month");
  const tabPath = tab === "subcategories" ? (kind === "department" ? "/subdepartments" : "/sublocations") : "";
  const when = range ? `range/${range.replace(/:/g, "/")}` : periodPath(p);
  const query = range ? "" : periodSearch(p);
  return {
    tab: "dimension_page",
    statement: "pnl",
    period: range ? null : p,
    url: `/@${WORKSPACE_SLUG}/${kind}/${id}${tabPath}/${when}${query}`,
    dimensionPage: { kind, id },
    categoryView: { tab, vendorView: "waterfall", range },
  };
}

function resolveDimensionPage(parts: string[], search = ""): Route | null {
  if ((parts[0] !== "department" && parts[0] !== "location") || !/^(\d+|root)$/.test(parts[1] || "")) return null;
  const kind = parts[0];
  let rest = parts.slice(2);
  let tab: CategoryTab = "transactions";
  if (rest[0] === "subdepartments" || rest[0] === "sublocations") {
    tab = "subcategories";
    rest = rest.slice(1);
  }
  if (rest[0] === "range") {
    let range = "";
    if (rest[1] === "custom" && ISO_DAY.test(rest[2] || "") && ISO_DAY.test(rest[3] || "") && rest[2] <= rest[3]) {
      range = `custom:${rest[2]}:${rest[3]}`;
    } else if (RANGE_PRESETS.includes(rest[1])) range = rest[1];
    if (range) return buildDimensionPageRoute(kind, parts[1], null, { tab, range });
  }
  return buildDimensionPageRoute(kind, parts[1], parsePeriodQuery(parseTrailingPeriod(rest).period, search), { tab });
}

/** A schedule's page, or a new one being drafted (Kira' /schedules/<id>, /schedules/new?…). */
export function buildScheduleRoute(target: "new" | number, draft?: { transaction?: number; kind: string; specialization: string }): Route {
  const q = draft
    ? `?${new URLSearchParams({ ...(draft.transaction ? { transaction: String(draft.transaction) } : {}), kind: draft.kind, specialization: draft.specialization })}`
    : "";
  return { tab: "schedule", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/schedules/${target}${target === "new" ? q : ""}`, scheduleRoute: { target, draft } };
}

/** A report package's page, as on Kira (/report/<packageId>). */
export function buildReportRoute(reportId: string, panel?: string): Route {
  const edit = panel === undefined ? "" : `/edit${panel ? `/${panel}` : ""}`;
  return { tab: "report_package", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/report/${reportId}${edit}`, reportId, reportPanel: panel };
}

export type CategoryTab = "transactions" | "subcategories" | "vendors";
/** Which list a category page shows, and a preset range used instead of a month, quarter or year. */
export interface CategoryView {
  tab: CategoryTab;
  vendorView: "waterfall" | "list";
  /** "" | last3m | last12m | ytd | last10y | all | custom:YYYY-MM-DD:YYYY-MM-DD */
  range: string;
}
const RANGE_PRESETS = ["last3m", "last12m", "ytd", "last10y", "all"];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const CATEGORY_SEARCH_KEYS = ["types", "status", "q", "parent"];

/** The category manager, with what's open on its right and its filters. */
export function buildCategoryRoute(sub = "", search = ""): Route {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of CATEGORY_SEARCH_KEYS) {
    const value = params.get(key);
    if (value) kept.set(key, value);
  }
  const clean = /^(new|([a-z_]+|\d+)(\/edit)?)$/.test(sub) ? sub : "";
  const query = kept.toString();
  return {
    tab: "coa",
    statement: "pnl",
    period: null,
    url: `/@${WORKSPACE_SLUG}/category-manager${clean ? `/${clean}` : ""}${query ? `?${query}` : ""}`,
    category: clean,
  };
}

const SETTINGS_PAGES = ["", "accounting", "bill-pay", "bill-pay/ledger-integration", "invoicing", "invoicing/profile", "invoicing/ledger-integration", "wallet", "business-verification"];

const CHART_METRICS = ["TotalCash", "GrossIncome", "NetBurn", "RunwayChart", "CashSummaryChart", "ARAging", "APAging"];

/** One dashboard figure on a page of its own, for a period (this quarter by default). */
export function buildChartRoute(metric: string, period: Period | null = null): Route {
  const p = period || currentPeriod("quarter");
  return { tab: "chart", statement: "pnl", period: p, url: `/@${WORKSPACE_SLUG}/chart/${metric}/${periodPath(p)}${periodSearch(p)}`, chart: metric };
}

/** The dashboard's Edit page, for a period (this quarter by default). */
export function buildDashboardEditRoute(period: Period | null = null): Route {
  const p = period || currentPeriod("quarter");
  return { tab: "home_edit", statement: "pnl", period: p, url: `/@${WORKSPACE_SLUG}/home/edit/${periodPath(p)}${periodSearch(p)}` };
}

/** The page for creating a service account, opened from the Developer Dashboard. */
export function buildServiceAccountRoute(): Route {
  return { tab: "developer_new", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/developer/service-account-new` };
}

/** Settings, a page of its own; `sub` names the section and any sheet open over it. */
export function buildSettingsRoute(sub = ""): Route {
  const clean = SETTINGS_PAGES.includes(sub) ? sub : "";
  return { tab: "settings", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/settings${clean ? `/${clean}` : ""}`, settings: clean };
}

/** One category, on a page of its own, for a period (this quarter by default) or a preset range. */
export function buildCategoryPageRoute(
  categoryKey: string,
  period: Period | null = null,
  view: Partial<CategoryView> = {}
): Route {
  const tab = view.tab || "transactions";
  const vendorView = view.vendorView || "waterfall";
  const range = view.range || "";
  const p = period || currentPeriod("month");
  const tabPath = tab === "subcategories" ? "/subcategories" : tab === "vendors" ? `/vendor/${vendorView}` : "";
  const when = range ? `range/${range.replace(/:/g, "/")}` : periodPath(p);
  // Kira keeps the period's own query (?intervalCount=3, YTD's maxTime) on a category page opened from Revenue.
  const query = range ? "" : periodSearch(p);
  return {
    tab: "category_page",
    statement: "pnl",
    period: range ? null : p,
    url: `/@${WORKSPACE_SLUG}/category/${categoryKey}${tabPath}/${when}${query}`,
    categoryKey,
    categoryView: { tab, vendorView, range },
  };
}

/** Kira' customer / vendor page (/customer/<id>/<period>?…&partyTypes=customer), opened from a Revenue / Expenses row. */
export function buildPartyPageRoute(kind: "customer" | "vendor", partyId: number, period: Period | null = null): Route {
  const p = period || currentPeriod("month");
  const q = new URLSearchParams(periodSearch(p).replace(/^\?/, ""));
  q.set("partyTypes", kind);
  return {
    tab: "party_page",
    statement: "pnl",
    period: p,
    url: `/@${WORKSPACE_SLUG}/${kind}/${partyId}/${periodPath(p)}?${q.toString()}`,
    partyId,
    partyKind: kind,
  };
}

function resolveCategoryPage(parts: string[], search = ""): Route | null {
  if (parts[0] !== "category" || !/^(\d+|[a-z_]+)$/.test(parts[1] || "")) return null;
  let rest = parts.slice(2);
  let tab: CategoryTab = "transactions";
  let vendorView: "waterfall" | "list" = "waterfall";
  if (rest[0] === "subcategories") {
    tab = "subcategories";
    rest = rest.slice(1);
  } else if (rest[0] === "vendor" && (rest[1] === "waterfall" || rest[1] === "list")) {
    tab = "vendors";
    vendorView = rest[1];
    rest = rest.slice(2);
  }
  if (rest[0] === "range") {
    let range = "";
    if (rest[1] === "custom" && ISO_DAY.test(rest[2] || "") && ISO_DAY.test(rest[3] || "") && rest[2] <= rest[3]) {
      range = `custom:${rest[2]}:${rest[3]}`;
    } else if (RANGE_PRESETS.includes(rest[1])) range = rest[1];
    if (range) return buildCategoryPageRoute(parts[1], null, { tab, vendorView, range });
  }
  return buildCategoryPageRoute(parts[1], parsePeriodQuery(parseTrailingPeriod(rest).period, search), { tab, vendorView });
}

/** A transaction added by hand, on a page of its own. */
export function buildJournalRoute(journalId: number): Route {
  return { tab: "journal_entry", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/transactions/journal/${journalId}`, journalId };
}

/** A new transaction, entered by hand. */
export function buildNewTransactionRoute(period: Period | null = null): Route {
  const p = period || currentPeriod("quarter");
  return { tab: "transaction_new", statement: "pnl", period: p, url: `/@${WORKSPACE_SLUG}/transactions/new/${periodPath(p)}` };
}

export function buildCatalogRoute(kind: "item" | "discount", target: "new" | number): Route {
  const base = kind === "item" ? "products-services" : "discounts";
  const suffix = target === "new" ? "create" : String(target);
  return {
    tab: kind === "item" ? "catalog_item" : "catalog_discount",
    statement: "pnl",
    period: null,
    url: `/@${WORKSPACE_SLUG}/${base}/${suffix}`,
    catalogRoute: { kind, target },
  };
}

export const CONNECTION_SECTIONS = ["banks-and-cards", "bills-and-expenses", "payroll", "reporting", "ecommerce"];

/** Connections, a page of its own: /connections or /connections/<section>. */
export function buildConnectionsRoute(section = ""): Route {
  const key = CONNECTION_SECTIONS.includes(section) ? section : "";
  return { tab: "connections", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/connections${key ? `/${key}` : ""}`, connectionsSection: key };
}

/** A bill's page. Kira opens a bill from the Bills board under /transactions/ (its ledger transaction's
 * page, which for a Kira bill shows the bill itself); Kira's bills live at /transactions/bill/<id>.
 * The old /bill/<id> address still resolves here and is rewritten. */
export function buildBillRoute(billId: number): Route {
  return { tab: "bill", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/transactions/bill/${billId}`, billId };
}

/** Create Bill: Kira' unsaved bill page, /bill/draft. Nothing is stored until it's saved or approved. */
export function buildBillDraftRoute(): Route {
  return { tab: "bill", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/bill/draft`, billDraft: true };
}

/** An invoice's page. Like bills, Kira keeps invoices under /transactions/ (/transactions/invoice/<id>; the
 * numeric id would clash with a bank transaction's /transactions/<id>). Create Invoice is Kira' unsaved
 * draft page, /invoice/draft/create. Old /invoice/<id> and /invoice/new links still resolve here and are rewritten. */
export function buildInvoiceRoute(target: "new" | number): Route {
  const url = target === "new" ? `/@${WORKSPACE_SLUG}/invoice/draft/create` : `/@${WORKSPACE_SLUG}/transactions/invoice/${target}`;
  return { tab: "invoice_detail", statement: "pnl", period: null, url, invoiceRoute: target };
}

/** A review check's Agent Instructions, on a page of its own as on Kira (/agent-instruction/<group>/<check>). */
export function buildAgentInstructionRoute(check = "uncategorized", group = "book"): Route {
  return {
    tab: "agent_instruction",
    statement: "pnl",
    period: null,
    url: `/@${WORKSPACE_SLUG}/agent-instruction/${group.toLowerCase()}/${check}`,
    check,
  };
}

export function buildTransactionRoute(transactionId: number): Route {
  return {
    tab: "transaction",
    statement: "pnl",
    period: null,
    url: `/@${WORKSPACE_SLUG}/transactions/${transactionId}`,
    transactionId,
  };
}

export function monthPeriod(month: string): Period {
  return { type: "month", year: Number(month.slice(0, 4)), value: Number(month.slice(5)) };
}

/** One account's reconciliation for one month, on a page of its own. */
export function buildReconcileRoute(reconcile: ReconcileTarget): Route {
  return {
    tab: "reconciliation",
    statement: "pnl",
    period: monthPeriod(reconcile.month),
    url: `/@${WORKSPACE_SLUG}/reconciliation/${reconcile.accountId}/${reconcile.month}`,
    reconcile,
  };
}

function isValidPeriod(p: Period): boolean {
  if (!Number.isInteger(p.year) || p.year < 1900 || p.year > 2200) return false;
  if (p.type === "month") return p.value >= 1 && p.value <= 12;
  if (p.type === "quarter") return p.value >= 1 && p.value <= 4;
  return p.value === p.year;
}

export function defaultPeriod(): Period {
  // Most recent complete month.
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return { type: "month", year: d.getFullYear(), value: d.getMonth() + 1 };
}

// The period a page without one in its address opens on, as Kira does it: the period of the page you were just on
// while moving around the app, and This Quarter on a fresh load (a typed address, a reload, the logo).
let carriedPeriod: Period | null = null;

function lastPeriod(): Period {
  return carriedPeriod && isValidPeriod(carriedPeriod) ? carriedPeriod : currentPeriod("quarter");
}

export function rememberPeriod(p: Period) {
  carriedPeriod = p;
  try {
    // Older builds kept the period across reloads; Kira doesn't, so drop what they left.
    localStorage.removeItem("kira.lastPeriod");
  } catch {
    // Non-essential convenience only.
  }
}

function periodPath(p: Period): string {
  // Kira: All Time is /all/year/to-date.
  if (p.allTime) return "all/year/to-date";
  return `${p.year}/${p.type}/${p.value}`;
}

export function periodSearch(p: Period | null): string {
  if (!p) return "";
  const q = new URLSearchParams();
  if (p.allTime) {
    // In the path (all/year/to-date).
  } else if (p.startDay && p.endDay) {
    q.set("start", p.startDay);
    q.set("end", p.endDay);
  } else {
    if (p.count && p.count > 1) q.set("intervalCount", String(p.count));
    // Kira: Year to Date is ?intervalCount=<months>&maxTime=today.
    if (p.ytd) q.set("maxTime", "today");
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

function parsePeriodQuery(p: Period | null, search: string): Period | null {
  if (!p || !search) return p;
  const q = new URLSearchParams(search);
  if (q.get("all") === "1") return { ...p, allTime: true, count: undefined, ytd: undefined, startDay: undefined, endDay: undefined };
  const sDay = q.get("start") || "";
  const eDay = q.get("end") || "";
  if (ISO_DAY.test(sDay) && ISO_DAY.test(eDay) && sDay <= eDay) {
    return { ...p, startDay: sDay, endDay: eDay, count: undefined, allTime: undefined, ytd: undefined };
  }
  const cnt = Number(q.get("intervalCount") || "0");
  const ytd = q.get("ytd") === "1" || q.get("maxTime") === "today";
  if ((Number.isInteger(cnt) && cnt > 1) || ytd) {
    return { ...p, count: cnt > 1 ? cnt : p.count, ...(ytd ? { ytd: true } : {}) };
  }
  return p;
}

export function buildRoute(
  tabName: string,
  period: Period | null,
  statement: StatementId = "pnl"
): Route {
  const tab = TAB_ALIASES[tabName] || tabName;
  const base = `/@${WORKSPACE_SLUG}`;

  if (tab === "reports") {
    const p = period || lastPeriod();
    const slug = STATEMENTS.find((s) => s.id === statement)!.slug;
    return { tab, statement, period: p, url: `${base}/financials/${slug}/${periodPath(p)}${periodSearch(p)}` };
  }
  if (PERIOD_ROUTES[tab]) {
    // Kira opens Schedules on this month when no period is carried over (a typed address, a reload).
    const p = period || (tab === "schedules" && !(carriedPeriod && isValidPeriod(carriedPeriod)) ? currentPeriod("month") : lastPeriod());
    let search = periodSearch(p);
    // Kira' ledger: a range or All Time adds &activity=All (rv spec §4).
    if (tab === "ledger" && ((p.count || 1) > 1 || p.ytd || p.allTime)) search += `${search ? "&" : "?"}activity=All`;
    return { tab, statement, period: p, url: `${base}/${PERIOD_ROUTES[tab]}/${periodPath(p)}${search}` };
  }
  if (PLAIN_ROUTES[tab]) {
    return { tab, statement, period: null, url: `${base}/${PLAIN_ROUTES[tab]}` };
  }
  return buildRoute("home", period, statement);
}

function parseTrailingPeriod(parts: string[]): { rest: string[]; period: Period | null } {
  if (parts.length >= 3 && parts.slice(-3).join("/") === "all/year/to-date") {
    const y = new Date().getFullYear();
    return { rest: parts.slice(0, -3), period: { type: "year", year: y, value: y, allTime: true } };
  }
  if (parts.length >= 3) {
    const [y, type, v] = parts.slice(-3);
    if (type === "month" || type === "quarter" || type === "year") {
      const candidate: Period = { type, year: Number(y), value: Number(v) };
      return {
        rest: parts.slice(0, -3),
        period: isValidPeriod(candidate) ? candidate : null,
      };
    }
  }
  return { rest: parts, period: null };
}

const LEDGER_FILTER_KEYS = ["parties", "min", "max", "users", "sources", "matched", "types"];

/** The ledger's address with the filters it was opened with (see LedgerFilters.toQuery). */
function withLedgerFilters(route: Route, search: string): Route {
  const given = new URLSearchParams(search);
  const [path, own = ""] = route.url.split("?");
  const kept = new URLSearchParams(own);
  for (const key of LEDGER_FILTER_KEYS) {
    const value = given.get(key);
    if (value) kept.set(key, value);
  }
  // Kira keeps activity=All once it's on (prev/next of a range or All Time).
  if (given.get("activity") === "All") kept.set("activity", "All");
  const query = kept.toString();
  return { ...route, url: query ? `${path}?${query}` : path };
}

/** Turns any pathname into a valid route; route.url is its canonical address. */
/** Kira' ledger setup (/setup): chart of accounts, start date, opening balances. */
export function buildSetupRoute(): Route {
  return { tab: "setup", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/setup` };
}

export function buildPayrollRoute(sub = ""): Route {
  const clean = sub.replace(/^\/+|\/+$/g, "");
  return {
    tab: "payroll",
    statement: "pnl",
    period: null,
    payroll: clean,
    url: `/@${WORKSPACE_SLUG}/payroll${clean ? `/${clean}` : ""}`,
  };
}

export function buildPayrollRunRoute(runId: number): Route {
  return {
    tab: "payroll",
    statement: "pnl",
    period: null,
    payrollRunId: runId,
    url: `/@${WORKSPACE_SLUG}/payroll/runs/${runId}`,
  };
}

export function resolvePath(pathname: string, search = ""): Route {
  let parts = decodeURIComponent(pathname).split("/").filter(Boolean);
  // Any workspace resolves to the only workspace, keeping the rest of the path.
  if (parts[0]?.startsWith("@")) parts = parts.slice(1);
  else parts = [];

  if (parts[0] === "setup") return buildSetupRoute();
  if (parts[0] === "payroll") {
    if (parts[1] === "runs" && /^\d+$/.test(parts[2] || "")) return buildPayrollRunRoute(Number(parts[2]));
    return buildPayrollRoute(parts.slice(1).join("/"));
  }
  if (parts[0] === "category-manager") return buildCategoryRoute(parts.slice(1).join("/"), search);
  if (parts[0] === "dimension" && (parts[1] === "Department" || parts[1] === "Location")) {
    return buildDimensionRoute(parts[1] === "Department" ? "department" : "location", parts.slice(2).join("/"), search);
  }
  // Kira's earlier addresses for the two managers.
  if (parts.length === 1 && (parts[0] === "departments" || parts[0] === "locations")) {
    return buildDimensionRoute(parts[0] === "departments" ? "department" : "location", "", search);
  }
  if (parts[0] === "settings") return buildSettingsRoute(parts.slice(1).join("/"));
  if (parts[0] === "home" && parts[1] === "edit") return buildDashboardEditRoute(parsePeriodQuery(parseTrailingPeriod(parts.slice(2)).period, search));
  if (parts[0] === "chart" && CHART_METRICS.includes(parts[1])) return buildChartRoute(parts[1], parsePeriodQuery(parseTrailingPeriod(parts.slice(2)).period, search));
  if (parts[0] === "developer" && parts[1] === "service-account-new") return buildServiceAccountRoute();
  if (parts[0] === "vendors" && parts[1] === "create") {
    return { tab: "vendors", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/vendors/create`, partyCreate: true };
  }
  if (parts[0] === "customers" && parts[1] === "create") {
    return { tab: "customers", statement: "pnl", period: null, url: `/@${WORKSPACE_SLUG}/customers/create`, partyCreate: true };
  }
  const categoryPage = resolveCategoryPage(parts, search);
  if (categoryPage) return categoryPage;
  const dimensionPage = resolveDimensionPage(parts, search);
  if (dimensionPage) return dimensionPage;
  if ((parts[0] === "customer" || parts[0] === "vendor") && /^\d+$/.test(parts[1] || "")) {
    return buildPartyPageRoute(parts[0], Number(parts[1]), parsePeriodQuery(parseTrailingPeriod(parts.slice(2)).period, search));
  }
  if (parts.length >= 3 && parts[0] === "transactions" && parts[1] === "bill" && /^\d+$/.test(parts[2])) {
    return buildBillRoute(Number(parts[2]));
  }
  if (parts.length >= 3 && parts[0] === "transactions" && parts[1] === "invoice" && /^\d+$/.test(parts[2])) {
    return buildInvoiceRoute(Number(parts[2]));
  }
  if (parts.length === 3 && parts[0] === "transactions" && parts[1] === "journal" && /^\d+$/.test(parts[2])) {
    return buildJournalRoute(Number(parts[2]));
  }
  if (parts[0] === "transactions" && parts[1] === "new") {
    return buildNewTransactionRoute(parseTrailingPeriod(parts.slice(2)).period);
  }

  const { rest, period: rawPeriod } = parseTrailingPeriod(parts);
  const period = parsePeriodQuery(rawPeriod, search);
  const path = rest.join("/");

  if (path === "checklist") return buildRoute("checklist", period);

  if (parts[0] === "connections") {
    // Kira' /connections/all/<connector> (a bank's own page) opens the bank list.
    return buildConnectionsRoute(parts[1] === "all" ? "banks-and-cards" : parts[1] || "");
  }
  if (parts.length >= 2 && parts[0] === "report" && /^[0-9a-f-]{36}$/.test(parts[1])) {
    // Kira' builder: /report/<id>/edit[/options | /layout/<page> | /options/layout/<page>]
    if (parts[2] !== "edit") return buildReportRoute(parts[1]);
    const rest = parts.slice(3).join("/");
    const ok = rest === "" || rest === "options" || /^(options\/)?layout\/[0-9a-z]{1,40}$/.test(rest);
    return buildReportRoute(parts[1], ok ? rest : "");
  }
  if (parts.length === 2 && parts[0] === "schedules" && (parts[1] === "new" || /^\d+$/.test(parts[1]))) {
    if (parts[1] !== "new") return buildScheduleRoute(Number(parts[1]));
    const qs = new URLSearchParams(search || "");
    const t = Number(qs.get("transaction"));
    return buildScheduleRoute("new", { transaction: Number.isInteger(t) && t > 0 ? t : undefined, kind: qs.get("kind") || "fixed_asset", specialization: qs.get("specialization") || "" });
  }
  if (parts[0] === "bill" && parts[1] === "draft") return buildBillDraftRoute();
  // Old /bill/<id> links (and Kira' /bill/<id>/payment, /comments…) open the bill at its /transactions/ address.
  if (parts.length >= 2 && parts[0] === "bill" && /^\d+$/.test(parts[1])) {
    return buildBillRoute(Number(parts[1]));
  }
  if (parts[0] === "invoice" && (parts[1] === "new" || (parts[1] === "draft" && parts[2] === "create"))) {
    return buildInvoiceRoute("new");
  }
  if (parts.length === 2 && (parts[0] === "products-services" || parts[0] === "discounts") && (parts[1] === "create" || /^\d+$/.test(parts[1]))) {
    return buildCatalogRoute(parts[0] === "discounts" ? "discount" : "item", parts[1] === "create" ? "new" : Number(parts[1]));
  }
  // Old /invoice/<id> links (and Kira' /invoice/<id>/send…) open the invoice at its /transactions/ address.
  if (parts.length >= 2 && parts[0] === "invoice" && /^\d+$/.test(parts[1])) {
    return buildInvoiceRoute(Number(parts[1]));
  }
  if (parts.length === 2 && parts[0] === "transactions" && /^\d+$/.test(parts[1])) {
    return buildTransactionRoute(Number(parts[1]));
  }

  if (
    parts.length === 3 &&
    parts[0] === "reconciliation" &&
    /^\d+$/.test(parts[1]) &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(parts[2])
  ) {
    return buildReconcileRoute({ accountId: Number(parts[1]), month: parts[2] });
  }

  if (rest[0] === "financials" && rest.length === 2) {
    const statement = STATEMENTS.find((s) => s.slug === rest[1]);
    if (statement) return buildRoute("reports", period, statement.id);
  }
  for (const [tab, p] of Object.entries(PERIOD_ROUTES)) {
    if (p === path) return tab === "ledger" ? withLedgerFilters(buildRoute(tab, period), search) : buildRoute(tab, period);
  }
  for (const [tab, p] of Object.entries(PLAIN_ROUTES)) {
    if (p === path) return buildRoute(tab, null);
  }
  if (parts[0] === "agent-instruction") {
    return parts.length === 3 && /^[a-z_]+$/.test(parts[2])
      ? buildAgentInstructionRoute(parts[2], parts[1] === "review" ? "review" : "book")
      : buildAgentInstructionRoute();
  }
  return buildRoute("home", period);
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodStart(p: Period): Period {
  const cnt = p.count && p.count > 1 ? p.count : 1;
  return cnt > 1 ? stepPeriod({ type: p.type, year: p.year, value: p.value }, -(cnt - 1)) : { type: p.type, year: p.year, value: p.value };
}

function singleLabel(p: Period, omitYear = false, short = false): string {
  if (p.type === "month") {
    const m = short ? SHORT_MONTHS[p.value - 1] : MONTHS[p.value - 1];
    return omitYear ? m : `${m} ${p.year}`;
  }
  if (p.type === "quarter") return omitYear ? `Q${p.value}` : `Q${p.value} ${p.year}`;
  return String(p.year);
}

/** Bold part and regular part (or range text for multi-period ranges & All Time). */
export function periodLabel(p: Period): [string, string] {
  if (p.allTime) return ["All Time", ""];
  if (p.startDay && p.endDay) {
    const f = (iso: string, yr: boolean) => {
      const [y, m, d] = iso.split("-").map(Number);
      return yr ? `${SHORT_MONTHS[m - 1]} ${d}, ${y}` : `${SHORT_MONTHS[m - 1]} ${d}`;
    };
    if (p.startDay === p.endDay) return [f(p.startDay, false), p.startDay.slice(0, 4)];
    const sameYear = p.startDay.slice(0, 4) === p.endDay.slice(0, 4);
    return [`${f(p.startDay, !sameYear)} to ${f(p.endDay, true)}`, ""];
  }
  if (p.count && p.count > 1) {
    const startP = periodStart(p);
    const sameYear = startP.year === p.year;
    const s = singleLabel(startP, sameYear, true);
    const e = singleLabel(p, false, true);
    return [`${s} to ${e}`, ""];
  }
  if (p.type === "month") return [MONTHS[p.value - 1], String(p.year)];
  if (p.type === "quarter") return [`Q${p.value}`, String(p.year)];
  return [String(p.year), ""];
}

export function stepPeriod(p: Period, delta: number): Period {
  const cnt = p.count && p.count > 1 ? p.count : 1;
  const shift = delta * cnt;
  if (p.type === "year") {
    const year = p.year + shift;
    return { type: "year", year, value: year, ...(cnt > 1 ? { count: cnt } : {}) };
  }
  const size = p.type === "month" ? 12 : 4;
  const idx = p.year * size + (p.value - 1) + shift;
  return { type: p.type, year: Math.floor(idx / size), value: ((idx % size) + size) % size + 1, ...(cnt > 1 ? { count: cnt } : {}) };
}

/** The current date's period of the given type. */
export function currentPeriod(type: PeriodType): Period {
  const now = new Date();
  const year = now.getFullYear();
  if (type === "month") return { type, year, value: now.getMonth() + 1 };
  if (type === "quarter") return { type, year, value: Math.floor(now.getMonth() / 3) + 1 };
  return { type, year, value: year };
}

/** Same point in time expressed as another period type, e.g. Oct 2026 -> Q4 2026. */
export function convertPeriod(p: Period, type: PeriodType): Period {
  if (p.type === type && !p.allTime && !p.count && !p.startDay) return p;
  const lastMonth =
    p.type === "month" ? p.value : p.type === "quarter" ? p.value * 3 : 12;
  if (type === "month") return { type, year: p.year, value: lastMonth };
  if (type === "quarter") return { type, year: p.year, value: Math.ceil(lastMonth / 3) };
  return { type, year: p.year, value: p.year };
}

/** Order two periods of the same type: negative when a comes first. */
export function comparePeriods(a: Period, b: Period): number {
  return a.year - b.year || a.value - b.value;
}

/** Every month a period covers, as "2026-10". */
export function monthKeys(p: Period): string[] {
  const { start, end } = periodRange(p);
  const keys: string[] = [];
  let year = Number(start.slice(0, 4));
  let month = Number(start.slice(5, 7));
  while (`${year}-${String(month).padStart(2, "0")}` <= end.slice(0, 7)) {
    keys.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return keys;
}

/** A row of period pills ending just after the selected one, never past today. */
export function pillWindow(period: Period, count: number): Period[] {
  const now = currentPeriod(period.type);
  const next = stepPeriod(period, 1);
  const last = comparePeriods(next, now) > 0 ? period : next;
  return Array.from({ length: count }, (_, i) => stepPeriod(last, i - count + 1));
}

export function periodRange(p: Period): { start: string; end: string } {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (p.allTime) {
    return { start: "2020-01-01", end: iso(new Date()) };
  }
  if (p.startDay && p.endDay) {
    return { start: p.startDay, end: p.endDay };
  }
  const startP = periodStart(p);
  const firstMonth = (q: Period) => (q.type === "month" ? q.value - 1 : q.type === "quarter" ? (q.value - 1) * 3 : 0);
  const spanCount = (q: Period) => (q.type === "month" ? 1 : q.type === "quarter" ? 3 : 12);
  return {
    start: iso(new Date(startP.year, firstMonth(startP), 1)),
    end: p.ytd ? iso(new Date()) : iso(new Date(p.year, firstMonth(p) + spanCount(p), 0)),
  };
}

export function periodKey(p: Period): string {
  if (p.type === "month") return `${p.year}-${String(p.value).padStart(2, "0")}`;
  if (p.type === "quarter") return `${p.year}-Q${p.value}`;
  return String(p.year);
}

/** Presets from the date menu, all expressed as URL periods. */
export function presetPeriod(preset: string): Period {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const thisMonth: Period = { type: "month", year, value: month };
  const thisQuarter: Period = { type: "quarter", year, value: Math.floor(now.getMonth() / 3) + 1 };
  const thisYear: Period = { type: "year", year, value: year };
  switch (preset) {
    case "Last Month":
      return stepPeriod(thisMonth, -1);
    case "Last 3 Months":
      return { ...stepPeriod(thisMonth, -1), count: 3 };
    case "Last 12 Months":
      return { ...stepPeriod(thisMonth, -1), count: 12 };
    case "This Quarter":
      return thisQuarter;
    case "Last Quarter":
      return stepPeriod(thisQuarter, -1);
    case "This Year":
      return thisYear;
    case "Last Year":
      return { type: "year", year: year - 1, value: year - 1 };
    case "Year to Date":
      return month > 1 ? { type: "month", year, value: month, count: month, ytd: true } : { type: "month", year, value: 1, ytd: true };
    case "Last 10 Years":
      return { ...thisYear, count: 10 };
    case "All Time":
      return { ...thisYear, allTime: true };
    default:
      return thisMonth;
  }
}

/** Opened by Kira's server to print a report for Download Report PDF (?pdf=1). Read once, before the app tidies the URL. */
export const REPORT_PDF_MODE = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("pdf") === "1";
