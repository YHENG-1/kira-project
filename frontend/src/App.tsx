import { HomeButton, pairClass } from "./components/HomeButton";
import { BarChartSquarePlus } from "@untitled-ui/icons-react";
import { useExpandedView } from "./components/transactionColumns";
import { NotificationStack } from "./components/Threads";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  BarChart2,
  BookOpen,
  Building2,
  Calculator,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code,
  CreditCard,
  Download,
  Eye,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  FileLock2,
  FileText,
  Home,
  Keyboard,
  Landmark,
  LineChart,
  type LucideIcon,
  Maximize2,
  Minimize2,
  MessageCircleQuestion,
  Package,
  Plug,
  Receipt,
  ReceiptText,
  Scale,
  Settings,
  ShieldCheck,
  Store,
  Tag,
  Tags,
  Ticket,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { setNegativeNumbers, api, ApiError, ClosePeriodPill } from "./api";
import { listCategories } from "./graphql/categories";
import {
  buildAgentInstructionRoute,
  buildBillRoute,
  buildBillDraftRoute,
  buildScheduleRoute,
  buildReportRoute,
  buildInvoiceRoute,
  buildChartRoute,
  buildDashboardEditRoute,
  buildServiceAccountRoute,
  buildSettingsRoute,
  WORKSPACE_SLUG,
  buildCategoryRoute,
  buildCategoryPageRoute,
  buildDimensionRoute,
  buildDimensionPageRoute,
  buildPartyPageRoute,
  buildNewTransactionRoute,
  buildJournalRoute,
  buildReconcileRoute,
  buildRoute,
  buildTransactionRoute,
  monthPeriod,
  comparePeriods,
  convertPeriod,
  currentPeriod,
  defaultPeriod,
  Period,
  periodKey,
  periodLabel,
  periodRange,
  pillWindow,
  rememberPeriod,
  resolvePath,
  Route,
  StatementId,
  STATEMENTS,
  stepPeriod, buildCatalogRoute, buildConnectionsRoute, buildPayrollRoute, buildPayrollRunRoute } from "./routing";
import { LIVE_CHANGE_EVENT, watchLive } from "./graphql/live";
import { getSettings, negativeFormat } from "./graphql/settings";
import { getDashboardLayout } from "./graphql/layout";
const PayrollView = React.lazy(() => import("./views/PayrollView").then((m) => ({ default: m.PayrollView })));
const PayrollRunPage = React.lazy(() => import("./views/PayrollRunPage").then((m) => ({ default: m.PayrollRunPage })));
const CustomReportsView = React.lazy(() => import("./views/CustomReportsView").then((m) => ({ default: m.CustomReportsView })));
const ReportPackageView = React.lazy(() => import("./views/ReportPackageView").then((m) => ({ default: m.ReportPackageView })));
const SidebarInviteClient = React.lazy(() => import("./org/OrgApp").then((m) => ({ default: m.SidebarInviteClient })));
const SettingsView = React.lazy(() => import("./views/SettingsView").then((m) => ({ default: m.SettingsView })));
const ChartPage = React.lazy(() => import("./views/ChartPage").then((m) => ({ default: m.ChartPage })));
import { AgingPage } from "./views/AgingPage";
const SchedulesView = React.lazy(() => import("./views/SchedulesView").then((m) => ({ default: m.SchedulesView })));
const SchedulePage = React.lazy(() => import("./views/SchedulePage").then((m) => ({ default: m.SchedulePage })));
const BillPage = React.lazy(() => import("./views/BillPage").then((m) => ({ default: m.BillPage })));
const InvoicePage = React.lazy(() => import("./views/InvoicePage").then((m) => ({ default: m.InvoicePage })));
import { AgentInstructionsPage } from "./views/AgentInstructionsPage";
import { DashboardEditView } from "./views/DashboardEditView";
import type { Metric } from "./graphql/metrics";
import { DeveloperBand, DeveloperView, ServiceAccountForm } from "./views/DeveloperView";
import { DashboardView } from "./views/DashboardView";
import type { LegalEntityInfo, CurrentUser, OrganizationInfo } from "./components/AuthGate";
import { LegalEntityMenu } from "./org/LegalEntityMenu";
import { PersonAvatar } from "./org/EntityMenu";
const ChecklistView = React.lazy(() => import("./views/ChecklistView").then((m) => ({ default: m.ChecklistView })));
import { ReconciliationsView } from "./views/ReconciliationsView";
const ReconciliationReviewView = React.lazy(() => import("./views/ReconciliationReviewView").then((m) => ({ default: m.ReconciliationReviewView })));
import { TeamView } from "./views/TeamView";
const ReportsView = React.lazy(() => import("./views/ReportsView").then((m) => ({ default: m.ReportsView })));
import { HomeSceneView, Scene, Section } from "./views/HomeSceneView";
const LedgerView = React.lazy(() => import("./views/LedgerView").then((m) => ({ default: m.LedgerView })));
import type { LedgerCommand } from "./views/LedgerView";
const PartiesView = React.lazy(() => import("./views/PartiesView").then((m) => ({ default: m.PartiesView })));
const OperationsView = React.lazy(() => import("./views/OperationsView").then((m) => ({ default: m.OperationsView })));
import { DrilldownDrawer } from "./components/DrilldownDrawer";
import { AskKiraDrawer } from "./components/AskKiraDrawer";
import { AlertModal } from "./components/KiraUI";
const TransactionPage = React.lazy(() => import("./views/TransactionPage").then((m) => ({ default: m.TransactionPage })));
const VaultView = React.lazy(() => import("./views/VaultView").then((m) => ({ default: m.VaultView })));
import { CategoriesView } from "./views/CategoriesView";
const CategoryPage = React.lazy(() => import("./views/CategoryPage").then((m) => ({ default: m.CategoryPage })));
const PartyPage = React.lazy(() => import("./views/PartyPage"));
import { NewTransactionPage } from "./views/NewTransactionPage";
import { DimensionsView } from "./views/DimensionsView";
import { AuditLogView } from "./views/CatalogAndAuditViews";
import { ProductsServicesView, DiscountsView } from "./views/CatalogViews";
import { CatalogItemPage, DiscountPage } from "./views/CatalogPages";
import { ConnectionsPage, ConnectionsSection } from "./views/ConnectionsPage";
import { FinancialPackageDialog, ImportBankTransactionsDialog, ImportJournalEntryDialog } from "./components/LedgerDialogs";
import { DSvgBank, DSvgBookEdit, DSvgDownload01, DSvgFileDownload02, DSvgFileLock03 } from "./components/KiraPageIcons";
import { exportLedgerToVault } from "./graphql/connections";
import { KiraMark } from "./components/KiraMark";
import { BootScreen } from "./components/BootScreen";
import { DateRangePopover } from "./components/DateRangePopover";
import * as Nav from "./components/NavIcons";
import ReactDOM from "react-dom";
import { LockPeriodDialog } from "./components/LockPeriodDialog";
import { LockedPeriodPrompt } from "./components/LockedPeriodPrompt";
import { Edit03, Lock01 } from "@untitled-ui/icons-react";
import { useIntervalOrigin, useTransactionsUpdates } from "./core";
import {
  getDashboard,
  getMeta,
  listPeriods,
  lockPeriods,
  reopenPeriods,
} from "./graphql/books";

// Kira features with no matching item in the live sidebar. Their URLs always
// work; set this to true to list them in the navigation as well.
const SHOW_EXTRA_NAV = false;

type IconType = Nav.NavIcon;
interface NavItem {
  tab: string;
  label: string;
  Icon: IconType;
  payrollSub?: string;
}
interface NavGroup {
  key: string;
  label: string;
  Icon: IconType;
  children: NavItem[];
}

const GROUPS: Record<string, NavGroup> = {
  home: {
    key: "home",
    label: "Home",
    Icon: Nav.NavHome,
    children: [
      { tab: "home", label: "Dashboard", Icon: Nav.NavDashboard },
      { tab: "home_expenses", label: "Expenses", Icon: Nav.NavExpenses },
      { tab: "home_revenue", label: "Revenue", Icon: Nav.NavRevenue },
      // Kira: Home → Dashboards, Expenses, Revenue, Cost of Revenue.
      { tab: "home_cogs", label: "Cost of Revenue", Icon: Nav.NavCostOfRevenue },
    ],
  },
  // Kira' Financials: Statements and Custom Reports.
  financials: {
    key: "financials",
    label: "Financials",
    Icon: Nav.NavFinancials,
    children: [
      { tab: "reports", label: "Statements", Icon: Nav.NavStatements },
      { tab: "custom_reports", label: "Custom Reports", Icon: Nav.NavCustomReports },
    ],
  },
  bills_invoices: {
    key: "bills_invoices",
    label: "Bills & Invoices",
    Icon: Nav.NavBillsInvoices,
    children: [
      { tab: "bills", label: "Bills", Icon: Nav.NavBills },
      { tab: "invoices", label: "Invoices", Icon: Nav.NavInvoices },
      ...(SHOW_EXTRA_NAV
        ? [
            { tab: "products_services", label: "Products & Services", Icon: Nav.NavPackage },
            { tab: "discounts", label: "Discounts", Icon: Nav.NavDiscounts },
          ]
        : []),
    ],
  },
  hr_payroll: {
    key: "hr_payroll",
    label: "HR & Payroll",
    Icon: Nav.NavTeam,
    children: [
      { tab: "payroll", payrollSub: "", label: "Payroll", Icon: Nav.NavBillsInvoices },
      { tab: "payroll", payrollSub: "employees", label: "Employees", Icon: Nav.NavCustomers },
      { tab: "payroll", payrollSub: "leave", label: "Leave", Icon: Nav.NavSchedules },
    ],
  },
  accounting: {
    key: "accounting",
    label: "Accounting",
    Icon: Nav.NavAccounting,
    children: [
      { tab: "ledger", label: "Ledger", Icon: Nav.NavLedger },
      // Kira only lists Schedules on a business that works with an accounting firm (see SideGroup).
      { tab: "schedules", label: "Schedules", Icon: Nav.NavSchedules },
      { tab: "coa", label: "Categories", Icon: Nav.NavCategories },
      ...(SHOW_EXTRA_NAV
        ? [
            { tab: "reconciliations", label: "Reconciliations", Icon: Nav.NavReconciliations },
            { tab: "departments", label: "Departments", Icon: Nav.NavDepartments },
            { tab: "locations", label: "Locations", Icon: Nav.NavLocations },
            { tab: "journal", label: "Journal Entries", Icon: Nav.NavStatements },
            { tab: "rules", label: "Agent Playbooks", Icon: Nav.NavDeveloper },
            { tab: "audit_log", label: "Audit Log", Icon: Nav.NavVault },
          ]
        : []),
    ],
  },
};

const TITLES: Record<string, { title: string; Icon: IconType }> = {
  checklist: { title: "Checklist", Icon: Nav.NavChecklist },
  home: { title: "Dashboard", Icon: Nav.NavDashboard },
  home_expenses: { title: "Expenses", Icon: Nav.NavExpenses },
  home_revenue: { title: "Revenue", Icon: Nav.NavRevenue },
  home_cogs: { title: "Cost of Revenue", Icon: Nav.NavCostOfRevenue },
  reports: { title: "Statements", Icon: Nav.NavStatements },
  budgets: { title: "Budgets", Icon: Nav.NavStatements },
  custom_reports: { title: "Custom Reports", Icon: Nav.NavCustomReports },
  banks_cards: { title: "Banks & Cards", Icon: Nav.NavBanks },
  vendors: { title: "Vendors", Icon: Nav.NavVendors },
  customers: { title: "Customers", Icon: Nav.NavCustomers },
  bills: { title: "Bills", Icon: Nav.NavBills },
  invoices: { title: "Invoices", Icon: Nav.NavInvoices },
  products_services: { title: "Products & Services", Icon: Nav.NavPackage },
  discounts: { title: "Discounts", Icon: Nav.NavDiscounts },
  ledger: { title: "Ledger", Icon: Nav.NavLedger },
  reconciliations: { title: "Reconciliations", Icon: Nav.NavReconciliations },
  schedules: { title: "Schedules", Icon: Nav.NavSchedules },
  coa: { title: "Categories", Icon: Nav.NavCategories },
  journal: { title: "Journal Entries", Icon: Nav.NavStatements },
  audit_log: { title: "Audit Log", Icon: Nav.NavVault },
  rules: { title: "Agent Playbooks", Icon: Nav.NavDeveloper },
  developer: { title: "Developer Dashboard", Icon: Nav.NavDeveloper },
  vault: { title: "Vault", Icon: Nav.NavVault },
  connections: { title: "Connections", Icon: Nav.NavConnections },
  payroll: { title: "Payroll", Icon: Nav.NavTeam },
  team: { title: "Team", Icon: Nav.NavTeam },
  departments: { title: "Departments", Icon: Nav.NavDepartments },
  locations: { title: "Locations", Icon: Nav.NavLocations },
};

// The Expenses, Revenue, and Cost of Revenue pages, each with three header tabs.
const SCENES: Record<string, { scene: Scene; section: Section; base: string }> = {
  home_expenses: { scene: "expenses", section: "overview", base: "home_expenses" },
  home_expenses_categories: { scene: "expenses", section: "categories", base: "home_expenses" },
  home_expenses_vendors: { scene: "expenses", section: "parties", base: "home_expenses" },
  home_revenue: { scene: "revenue", section: "overview", base: "home_revenue" },
  home_revenue_categories: { scene: "revenue", section: "categories", base: "home_revenue" },
  home_revenue_customers: { scene: "revenue", section: "parties", base: "home_revenue" },
  // Kira: Cost of Revenue is laid out like Revenue (Overview / Categories / Suppliers), without the insight carousel.
  home_cogs: { scene: "cogs", section: "overview", base: "home_cogs" },
  home_cogs_categories: { scene: "cogs", section: "categories", base: "home_cogs" },
  home_cogs_suppliers: { scene: "cogs", section: "parties", base: "home_cogs" },
};
const SCENE_TABS: Record<string, { tab: string; label: string }[]> = {
  home_expenses: [
    { tab: "home_expenses", label: "Overview" },
    { tab: "home_expenses_categories", label: "Categories" },
    { tab: "home_expenses_vendors", label: "Vendors" },
  ],
  home_revenue: [
    { tab: "home_revenue", label: "Overview" },
    { tab: "home_revenue_categories", label: "Categories" },
    { tab: "home_revenue_customers", label: "Customers" },
  ],
  home_cogs: [
    { tab: "home_cogs", label: "Overview" },
    { tab: "home_cogs_categories", label: "Categories" },
    { tab: "home_cogs_suppliers", label: "Suppliers" },
  ],
};

/** The sidebar item a page belongs to. */
const navTab = (tab: string) => SCENES[tab]?.base || tab;

// Pages drawn on their own (no sidebar). As on Kira (recorded 2026-11-15), their back button names the page they were
// opened from ("Back to Banks & Cards", "Back to Ledger", "Back to Invoices"…) and returns to it, period and all;
// opened directly, it reads "Back to Dashboard".
const OWN_PAGES = new Set(["coa", "settings", "connections", "chart", "category_page", "party_page", "departments", "locations", "dimension_page"]);
const isOwnPage = (tab: string) => OWN_PAGES.has(tab) || tab.startsWith("checklist_");
/** The name a page goes by in "Back to …". */
const backTitle = (tab: string): string | null => (tab.startsWith("checklist_") ? "Checklist" : TITLES[navTab(tab)]?.title || null);

function groupOf(tab: string): string | null {
  const base = navTab(tab);
  for (const g of Object.values(GROUPS)) {
    if (g.children.some((c) => c.tab === base)) return g.key;
  }
  return null;
}

export function App({
  user,
  onSignOut,
  legalEntity,
  legalEntities = [],
  organizations = [],
}: {
  user: CurrentUser;
  onSignOut: () => void;
  legalEntity?: LegalEntityInfo;
  legalEntities?: LegalEntityInfo[];
  organizations?: OrganizationInfo[];
  onLegalEntityChanged?: () => void;
}) {
  const [route, setRoute] = useState<Route>(() =>
    resolvePath(window.location.pathname, window.location.search)
  );
  const [tabFilter, setTabFilter] = useState<any>(null);
  // Where the Agent Instructions page was opened from: Kira' back button reads "Back to Checklist"
  // after the checklist and "Back to Dashboard" otherwise, and returns to that checklist section.
  const lastPage = useRef<{ from: "checklist" | "dashboard"; tab: string }>({ from: "dashboard", tab: "checklist_Book" });
  useEffect(() => {
    if (route.tab === "agent_instruction") return;
    lastPage.current = route.tab.startsWith("checklist_")
      ? { from: "checklist", tab: route.tab }
      : { from: "dashboard", tab: lastPage.current.tab };
  }, [route.tab]);
  const [openGroup, setOpenGroup] = useState<string | null>(() =>
    groupOf(route.tab)
  );
  // Kira' Maximize / Minimize, kept between visits and shared with Show All in transaction tables.
  const [railHidden, setExpandedView] = useExpandedView();
  const setRailHidden = (next: boolean | ((v: boolean) => boolean)) => setExpandedView(typeof next === "function" ? next(railHidden) : next);
  const [customizing, setCustomizing] = useState(false);
  const [ledgerEdit, setLedgerEdit] = useState(false);
  // Kira shows View | Edit only to people who may update transactions (useAllowTransactionsTableEdits: Transactions
  // Update); a Read Only entity role never sees it. On Vendors / Customers it is also hidden on 1099 Readiness.
  const canEditBooks = user.role !== "readonly";
  const [partiesSection, setPartiesSection] = useState<string>("activity");
  const [ledgerCommand, setLedgerCommand] = useState<LedgerCommand | null>(null);
  const [ledgerMenu, setLedgerMenu] = useState<"type" | "more" | "add" | null>(null);
  const [downloadSignal, setDownloadSignal] = useState(0);
  const [reconStartSignal, setReconStartSignal] = useState(0);
  const [scheduleNewSignal, setScheduleNewSignal] = useState(0);
  const [scheduleImportSignal, setScheduleImportSignal] = useState(0);
  const [scheduleMenu, setScheduleMenu] = useState(false);
  const [lockDialog, setLockDialog] = useState(false);
  const [stripOffset, setStripOffset] = useState(0);
  const ledgerTypeRef = useRef<HTMLButtonElement>(null);
  const [ledgerPresetOpen, setLedgerPresetOpen] = useState(false);
  const [pillCard, setPillCard] = useState<{ key: string; rect: DOMRect } | null>(null);
  const pillTimer = useRef<number | undefined>(undefined);
  const [bookLock, setBookLock] = useState<{ locked_through: string | null; locked_by: string | null; locked_by_email?: string | null } | null>(null);
  const loadBookLock = () =>
    api<{ locked_through: string | null; locked_by: string | null; locked_by_email?: string | null }>("/api/books-lock").then(setBookLock, () => setBookLock(null));
  // The sections visited, latest first — Kira' "Back to …" menu lists them (Categories, Ledger, Dashboard).
  const visited = useRef<string[]>(
    (() => {
      try {
        return JSON.parse(sessionStorage.getItem("kira.visited-sections") || "[]");
      } catch {
        return [];
      }
    })()
  );
  const [reconSortByName, setReconSortByName] = useState(false);
  const [reconHelpSignal, setReconHelpSignal] = useState(0);
  const [reconMenu, setReconMenu] = useState(false);
  // After finalizing, the account to offer its next ready reconciliation for.
  const [reconReadyAccount, setReconReadyAccount] = useState<number | null>(null);
  const [userPanel, setUserPanel] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const dateMenuRef = useRef<HTMLButtonElement>(null);
  // The footer casts its shadow only while more of the nav is hidden below it, as in Kira.
  const navRef = useRef<HTMLElement>(null);
  const [navHasMore, setNavHasMore] = useState(false);
  const checkNavMore = () => {
    const nav = navRef.current;
    setNavHasMore(Boolean(nav && nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1));
  };
  useLayoutEffect(checkNavMore);
  useEffect(() => {
    window.addEventListener("resize", checkNavMore);
    return () => window.removeEventListener("resize", checkNavMore);
  }, []);

  // Toggle .show-footer-shadow on modal footers whenever their scrollable body has content below.
  useEffect(() => {
    const syncFooterShadows = () => {
      document.querySelectorAll<HTMLElement>(".cm-modal, .pt-modal").forEach((modal) => {
        const foot = modal.querySelector<HTMLElement>(".cm-modal-foot, .cm-confirm-foot, .pt-modal-footer");
        const body = modal.querySelector<HTMLElement>(".cm-modal-body, .cm-confirm-body, .pt-modal-body");
        if (!foot || !body) return;
        const hasMoreBelow = body.scrollHeight - body.clientHeight > 2 && body.scrollTop + body.clientHeight < body.scrollHeight - 2;
        foot.classList.toggle("show-footer-shadow", hasMoreBelow);
      });
    };
    const onScroll = () => syncFooterShadows();
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", syncFooterShadows);
    const observer = new MutationObserver(() => requestAnimationFrame(syncFooterShadows));
    observer.observe(document.body, { childList: true, subtree: true });
    syncFooterShadows();
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", syncFooterShadows);
      observer.disconnect();
    };
  }, []);

  const [periods, setPeriods] = useState<ClosePeriodPill[]>([]);
  const [meta, setMeta] = useState<any>(null);
  const [dash, setDash] = useState<any>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [billApprover, setBillApprover] = useState<{ id: number; name: string; email: string } | null>(null);
  // Where Connections' back button returns to (Kira: "Back to Bill" from a bill's Add New Bank Account).
  const [connectionsReturn, setConnectionsReturn] = useState<{ label: string; route: Route } | null>(null);
  const [toast, setToast] = useState<{ message: string; isError: boolean; seq: number; action?: { label: string; run: () => void } } | null>(null);
  // The Ledger's dialogs (Kira: Add Transaction ▾ imports, ⋮ Download Financial Package…).
  const [ledgerDialog, setLedgerDialog] = useState<"bank" | "journal" | "package" | null>(null);
  const toastTimer = useRef<number | null>(null);

  const [drilldown, setDrilldown] = useState<{
    accountId: number | null;
    label?: string;
    start?: string;
    end?: string;
  }>({ accountId: null });
  // Where the transaction page goes back to, when it was opened from within the app.
  const [transactionFrom, setTransactionFrom] = useState<string | null>(null);
  // The category manager's address when a category's own page was opened, so Back keeps its filters.
  const categoryReturn = useRef<string | null>(null);
  // The Departments / Locations manager's address when a department's or location's page was opened from it.
  const dimensionReturn = useRef<string | null>(null);
  // Where Add Transaction was pressed, so Cancel and Save go back there.
  const newTransactionFrom = useRef<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  // Kira' sidebar Invite Client / Add Team Member (see the footer).
  const [invitingClient, setInvitingClient] = useState(false);
  // Custom Reports puts Run Report in the period band.
  const [bandSlot, setBandSlot] = useState<HTMLDivElement | null>(null);
  const ownOrg = organizations.find((o) => o.slug === legalEntity?.organization && o.kind === "operator");
  const firmOrg = legalEntity?.firm ? organizations.find((o) => o.slug === legalEntity.firm) : undefined;
  const [askInitialQ, setAskInitialQ] = useState<string | undefined>(undefined);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { setOrigin: setKiraOrigin } = useIntervalOrigin();
  const { notifyTransactionMutation, refreshEntities } = useTransactionsUpdates();

  function dismissToast() {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
    setToast(null);
  }

  function showToast(message: string, isError = false, action?: { label: string; run: () => void }) {
    // A locked-period change that was proposed (or cancelled) is already handled; its silent error says nothing.
    if (!message) return;
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast((prev) => ({ message, isError, action, seq: (prev?.seq ?? 0) + 1 }));
    toastTimer.current = window.setTimeout(() => {
      toastTimer.current = null;
      setToast(null);
    }, isError ? 7000 : 4500);
  }

  async function refreshAll(toastMsg?: string) {
    if (toastMsg) showToast(toastMsg);
    const [m, d, a, p] = await Promise.all([
      getMeta(),
      getDashboard(),
      listCategories(),
      listPeriods(),
    ]);
    setMeta(m);
    setDash(d);
    setAccounts(a);
    setPeriods(p);
    refreshEntities().catch(() => undefined);
    if (toastMsg) {
      notifyTransactionMutation({ type: "bulk_update" });
    }
  }

  // Kira shows its loading screen until the essentials are in; the slower dashboard
  // numbers keep loading behind the page.
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    // The number format and dashboard layout load with essentials so opening Home shows the real cards right away.
    Promise.all([getMeta(), listCategories(), getSettings(), getDashboardLayout().catch(() => null)])
      .then(([m, a, s]) => {
        setNegativeNumbers(negativeFormat(s));
        setBillApprover(s.bill_approver ?? null);
        setMeta(m);
        setAccounts(a);
      })
      .catch(() => undefined)
      .finally(() => setBooted(true));
    refreshAll();
  }, []);

  // Live updates: what teammates, other tabs and Kira itself change shows up without a reload.
  const live = useRef({ refreshAll, showToast });
  live.current = { refreshAll, showToast };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Several events can arrive for one piece of work, so the refresh waits for a quiet moment.
    const refreshSoon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        live.current.refreshAll().catch(() => undefined);
        notifyTransactionMutation({ type: "bulk_update" });
        window.dispatchEvent(new Event(LIVE_CHANGE_EVENT));
      }, 400);
    };
    const stop = watchLive({
      onWorkflowEvent: (e) => {
        if (e.definitionName === "SettingsChanged") {
          getSettings()
            .then((s) => {
              setNegativeNumbers(negativeFormat(s));
              setBillApprover(s.bill_approver ?? null);
            })
            .catch(() => undefined);
        }
        if (e.eventKind !== "Started") refreshSoon();
      },
      onWorkflowNotification: (n) => {
        live.current.showToast(n.message, n.kind === "Warning");
        refreshSoon();
      },
      onNotification: (n) => {
        live.current.showToast(`${n.name}: ${n.message}`);
        refreshSoon();
      },
    });
    return () => {
      if (timer) clearTimeout(timer);
      stop();
    };
  }, []);

  // Any refused action, from any view, tells the user why instead of failing silently.
  useEffect(() => {
    const onRejected = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof ApiError && e.reason.status < 500) {
        e.preventDefault();
        showToast(e.reason.message, true);
      }
    };
    window.addEventListener("unhandledrejection", onRejected);
    return () => window.removeEventListener("unhandledrejection", onRejected);
  }, []);

  // Period-less URLs reopen on the period the user actually viewed last.
  useEffect(() => {
    if (route.period) {
      rememberPeriod(route.period);
      setKiraOrigin({
        year: route.period.year,
        interval:
          route.period.type === "quarter"
            ? "Quarter"
            : route.period.type === "year"
            ? "Year"
            : "Month",
        index: route.period.value,
      });
    }
  }, [route.period, setKiraOrigin]);

  // Rewrite non-canonical URLs on load, and follow browser back/forward.
  useEffect(() => {
    // Kira' ?edit-profile=true survives the rewrite, so a deep link still opens the Invoice Profile
    // once the page under it has loaded.
    const kept = new URLSearchParams();
    const here = new URLSearchParams(window.location.search);
    if (here.get("edit-profile")) kept.set("edit-profile", here.get("edit-profile")!);
    const canonical = kept.toString() ? `${route.url}${route.url.includes("?") ? "&" : "?"}${kept}` : route.url;
    if (window.location.pathname + window.location.search !== canonical) {
      window.history.replaceState(null, "", canonical);
    }
    const onPop = () => {
      const next = resolvePath(window.location.pathname, window.location.search);
      setRoute(next);
      setTabFilter(null);
      const g = groupOf(next.tab);
      if (g) setOpenGroup(g);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAskOpen((v) => !v);
        return;
      }
      const el = e.target as HTMLElement | null;
      const typing =
        !el ||
        el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable;
      if (e.key === "Escape" && shortcutsOpen) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key.toLowerCase() === "m" && !e.shiftKey) {
        setRailHidden((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [shortcutsOpen]);

  useEffect(() => {
    if (!ledgerMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(".lg-type, .lg-more")) setLedgerMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLedgerMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [ledgerMenu]);

  // Where the own pages' back button returns to (see OWN_PAGES).
  const pageReturn = useRef<{ label: string; route: Route } | null>(null);

  function go(next: Route, filter?: any) {
    // Leaving a sidebar page for an own page remembers it; moving between own pages (Categories → a category,
    // Connections → Settings…) keeps where the first one was opened from.
    if (isOwnPage(next.tab) && !isOwnPage(route.tab)) {
      const title = backTitle(route.tab);
      pageReturn.current = title ? { label: `Back to ${title}`, route } : null;
    }
    // Leaving the category pages forgets where they were opened from, so a later direct
    // visit shows Back to Dashboard, as on Kira.
    if (!["category_page", "transaction", "transaction_new", "journal_entry"].includes(next.tab)) {
      categoryReturn.current = null;
      newTransactionFrom.current = null;
    }
    if (!["dimension_page", "transaction", "transaction_new", "journal_entry"].includes(next.tab)) dimensionReturn.current = null;
    if (next.url !== window.location.pathname + window.location.search) {
      window.history.pushState(null, "", next.url);
    }
    setRoute(next);
    setTabFilter(filter || null);
    const g = groupOf(next.tab);
    if (g) setOpenGroup(g);
  }

  function navigate(tab: string, filter?: any) {
    if (tab === "transaction_new") {
      newTransactionFrom.current = route.url;
      go(buildNewTransactionRoute(route.period), filter);
      return;
    }
    go(buildRoute(tab, route.period, route.statement), filter);
  }

  const backLabel = pageReturn.current?.label || "Back to Dashboard";
  // Kira' home segment ("Go to Dashboard") opens the last complete month; the logo opens This Quarter.
  const goHome = () => go(buildRoute("home", defaultPeriod()));
  {
    const t = navTab(route.tab);
    if (TITLES[t] && t !== "home" && visited.current[0] !== t) {
      visited.current = [t, ...visited.current.filter((x) => x !== t)].slice(0, 6);
      try {
        sessionStorage.setItem("kira.visited-sections", JSON.stringify(visited.current));
      } catch {
        /* private mode: the menu just forgets */
      }
    }
  }

  function goBack() {
    const back = pageReturn.current;
    pageReturn.current = null;
    if (back) go(back.route);
    else go(buildRoute("home", route.period, route.statement));
  }

  // Kira: Schedules exist only on a business kept by an accounting firm; anywhere else /schedules… lands on the
  // Dashboard (this quarter) in place of the page.
  const schedulesOff = (route.tab === "schedules" || route.tab === "schedule") && !legalEntity?.firm;
  useEffect(() => {
    if (!schedulesOff) return;
    const home = buildRoute("home", currentPeriod("quarter"));
    window.history.replaceState(null, "", home.url);
    setRoute(home);
  }, [schedulesOff]);

  /** Opens a page from its path inside the app, as search results and notifications name them. */
  function openPath(path: string) {
    go(resolvePath(`/@${WORKSPACE_SLUG}${path}`));
  }

  function openTransaction(id: number, fromLabel?: string) {
    const from = fromLabel ? fromLabel :
      route.tab === "reconciliation"
        ? "Reconciliation"
        : route.tab === "transaction"
        ? "Transaction"
        : TITLES[navTab(route.tab)]?.title || "Ledger";
    setTransactionFrom(from);
    go(buildTransactionRoute(id));
  }

  // A transaction added by hand opens on its own page, with Back naming where it was opened from.
  function openJournal(id: number, fromLabel?: string) {
    setTransactionFrom(fromLabel || TITLES[navTab(route.tab)]?.title || "Ledger");
    go(buildJournalRoute(id));
  }

  function leaveTransaction() {
    if (transactionFrom) window.history.back();
    else navigate("ledger");
  }

  function openReconciliation(accountId: number, month: string) {
    go(buildReconcileRoute({ accountId, month }));
  }

  function setPeriod(period: Period) {
    go(buildRoute(route.tab, period, route.statement), tabFilter);
  }

  function hrefFor(tab: string, period = route.period) {
    return buildRoute(tab, period, route.statement).url;
  }

  function linkProps(tab: string) {
    return {
      href: hrefFor(tab),
      onClick: (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(tab);
      },
    };
  }

  const activeTab = route.tab;
  // Kira' View / Edit on Products & Services and Discounts (Edit shows row checkboxes and the bulk bar).
  const [catalogEdit, setCatalogEdit] = useState(false);
  useEffect(() => setCatalogEdit(false), [activeTab]);
  const period = route.period;
  // The pill strip re-centres on the period shown; the Ledger reads the lock date (and who set it) for its pills.
  const periodId = period ? periodKey(period) : "";
  useEffect(() => setStripOffset(0), [periodId]);
  useEffect(() => {
    if (activeTab === "ledger") loadBookLock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);
  const lockDateLabel = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const needsReviewCount = meta?.counts?.needs_review || 0;

  // A quarter or year counts as closed only when every month in it is.
  const periodStatus = (p: Period) => {
    const { start, end } = periodRange(p);
    const months = periods.filter((m) => m.start >= start && m.end <= end);
    const closed = months.length > 0 && months.every((m) => m.closed);
    const openItems = months.reduce((sum, m) => sum + (m.open_items || 0), 0);
    return { closed, openItems };
  };
  const isPeriodClosed = (p: Period) => periodStatus(p).closed;

  const activePeriod: ClosePeriodPill = (() => {
    const p = period || { type: "month" as const, year: 2026, value: 10 };
    const key = periodKey(p);
    const found = periods.find((x) => x.key === key);
    if (found) return found;
    const [bold, rest] = periodLabel(p);
    return {
      key,
      label: [bold, rest].filter(Boolean).join(" "),
      closed: isPeriodClosed(p),
      ended: false,
      open_items: 0,
      unreconciled: 0,
      ...periodRange(p),
    };
  })();

  async function setPeriodsLocked(
    keys: string[],
    locked: boolean,
    label: string,
    includeUnfinished = false
  ) {
    try {
      const next = await (locked ? lockPeriods(keys, includeUnfinished) : reopenPeriods(keys));
      setPeriods(next);
      refreshAll(locked ? `Locked ${label}.` : `Reopened ${label}.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : `Couldn't update ${label}.`, true);
    }
  }

  function sendLedgerCommand(type: LedgerCommand["type"]) {
    setLedgerMenu(null);
    setLedgerCommand((c) => ({ type, nonce: (c?.nonce || 0) + 1 }));
  }

  const ledgerPills: Period[] = period ? pillWindow(period, 5) : [];
  const canStepBack = Boolean(period && !period.allTime && !period.startDay);
  // Kira' Revenue / Expenses / Cost of Revenue pages step into future periods too (All Time has no next).
  const canStepForward =
    canStepBack && period
      ? Boolean(SCENES[activeTab]) || comparePeriods(stepPeriod(period, 1), currentPeriod(period.type)) <= 0
      : false;
  const shortLabel = (p: Period) => {
    const [bold, rest] = periodLabel(p);
    return [p.type === "month" ? bold.slice(0, 3) : bold, rest].filter(Boolean).join(" ");
  };
  const periodTypeLabel = period
    ? { month: "Monthly", quarter: "Quarterly", year: "Yearly" }[period.type]
    : "";

  const isChecklist = activeTab.startsWith("checklist_");
  const isBanks = activeTab === "banks_cards";
  const showTransactionMode =
    canEditBooks &&
    (activeTab === "ledger" || isBanks || ((activeTab === "vendors" || activeTab === "customers") && partiesSection !== "1099"));
  useEffect(() => {
    if (!showTransactionMode && ledgerEdit) setLedgerEdit(false);
  }, [showTransactionMode, ledgerEdit]);
  // Kira' ViewEditButtons register V (View Mode) and E (Edit Mode) while the toggle is shown.
  useEffect(() => {
    if (!showTransactionMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (!el || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      if (e.key.toLowerCase() === "v") setLedgerEdit(false);
      else if (e.key.toLowerCase() === "e") setLedgerEdit(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showTransactionMode]);
  const isReview = activeTab === "reconciliation" && Boolean(route.reconcile);
  const isTransaction = activeTab === "transaction" && Boolean(route.transactionId);
  const isCategories = activeTab === "coa";
  const isCategoryPage = activeTab === "category_page" && Boolean(route.categoryKey);
  // Departments / Locations: Kira' manager over the dashboard, and each one's own page.
  const isDimensions = activeTab === "departments" || activeTab === "locations";
  const isDimensionPage = activeTab === "dimension_page" && Boolean(route.dimensionPage);

  // Kira' Ledger pill strip (ld2 spec): a window of five pills (116px, 96 for years; 8px apart) over a track that
  // slides .18s; the period shown starts in the middle, future periods included; ‹ › slide by one pill without changing
  // the period. Each pill: label | a pencil (open) or lock (on or before the lock date). Clicking goes to the period;
  // hovering 1s shows a card: "Lock Period…" and the last lock date with who set it.
  const STRIP_SIDE = 6;
  const pillW = period?.type === "year" ? 96 : 116;
  const stripPeriods = period ? Array.from({ length: STRIP_SIDE * 2 + 1 }, (_, i) => stepPeriod(period, i - STRIP_SIDE)) : [];
  const stripFirst = Math.min(Math.max(STRIP_SIDE - 2 + stripOffset, 0), stripPeriods.length - 5);
  const openPillCard = (key: string, el: HTMLElement) => {
    window.clearTimeout(pillTimer.current);
    pillTimer.current = window.setTimeout(() => setPillCard({ key, rect: el.getBoundingClientRect() }), 1000);
  };
  const closePillCard = () => {
    window.clearTimeout(pillTimer.current);
    pillTimer.current = window.setTimeout(() => setPillCard(null), 250);
  };
  const renderLedgerPills = () =>
    period ? (
      <div className="lg-strip" style={{ width: pillW * 5 + 8 * 4 }}>
        <div className="lg-strip-track" style={{ transform: `translateX(${-stripFirst * (pillW + 8)}px)` }}>
          {stripPeriods.map((p) => {
            const selected = comparePeriods(p, period) === 0;
            const closed = isPeriodClosed(p);
            const key = periodKey(p);
            return (
              <a
                key={key}
                className={`lg-pill ledger ${selected ? "active" : ""} ${closed ? "closed" : ""}`}
                style={{ width: pillW }}
                href={hrefFor("ledger", p)}
                aria-label={`${shortLabel(p)}${closed ? " (locked)" : ""}`}
                onMouseEnter={(e) => openPillCard(key, e.currentTarget)}
                onMouseLeave={closePillCard}
                onClick={(e) => {
                  e.preventDefault();
                  setPillCard(null);
                  setPeriod(p);
                }}
              >
                <span>{shortLabel(p)}</span>
                <i className="lg-pill-tool">{closed ? <Lock01 width={16} height={16} /> : <Edit03 width={16} height={16} />}</i>
              </a>
            );
          })}
        </div>
      </div>
    ) : null;

  const pillCardEl =
    pillCard &&
    ReactDOM.createPortal(
      <div
        className="lg-lockpop"
        role="dialog"
        aria-label="Lock period"
        style={{ top: pillCard.rect.bottom, left: pillCard.rect.left + pillCard.rect.width / 2 }}
        onMouseEnter={() => window.clearTimeout(pillTimer.current)}
        onMouseLeave={closePillCard}
      >
        <button
          type="button"
          onClick={() => {
            setPillCard(null);
            setLockDialog(true);
          }}
        >
          Lock Period…
        </button>
        {bookLock?.locked_through ? (
          <>
            <span className="lg-lockpop-label">Last Lock Date:</span>
            <span className="lg-lockpop-date">{lockDateLabel(bookLock.locked_through)}</span>
            {bookLock.locked_by && (
              <span className="lg-lockpop-who">
                {/* Kira: the person's 24px round profile avatar, then their name. */}
                <PersonAvatar name={bookLock.locked_by} email={bookLock.locked_by_email || undefined} size={24} />
                {bookLock.locked_by}
              </span>
            )}
          </>
        ) : (
          <span className="lg-lockpop-copy">Lock books to prevent any unwanted changes to your transactions</span>
        )}
      </div>,
      document.body
    );

  const [boldLabel, restLabel] = period ? periodLabel(period) : ["", ""];
  // The dashboard's ‹ 📅 period › picker, with its preset menu (also the Ledger's for ranges: Last 3 Months, YTD, …).
  const dashStepper = period ? (
    <div className="kira-stepper">
      <a
        className={`kira-step prev ${canStepBack ? "" : "disabled"}`}
        aria-label="Previous period"
        aria-disabled={!canStepBack}
        href={hrefFor(activeTab, stepPeriod(period, -1))}
        onClick={(e) => {
          e.preventDefault();
          if (canStepBack) setPeriod(stepPeriod(period, -1));
        }}
      >
        <ChevronLeft size={18} />
      </a>
      <button
        type="button"
        ref={dateMenuRef}
        className="kira-date"
        onClick={() => setDateMenuOpen((v) => !v)}
      >
        <Calendar size={18} strokeWidth={1.7} />
        <span className="kira-date-label">
          <b>{boldLabel}</b>
          {restLabel ? ` ${restLabel}` : ""}
        </span>
      </button>
      <a
        className={`kira-step next ${canStepForward ? "" : "disabled"}`}
        aria-label="Next period"
        aria-disabled={!canStepForward}
        href={hrefFor(activeTab, stepPeriod(period, 1))}
        onClick={(e) => {
          e.preventDefault();
          if (canStepForward) setPeriod(stepPeriod(period, 1));
        }}
      >
        <ChevronRight size={18} />
      </a>
  
      {dateMenuOpen && (
        <DateRangePopover
          period={period}
          anchorRef={dateMenuRef}
          allowRange={activeTab !== "reconciliations" && !activeTab.startsWith("checklist")}
          onSelect={(next) => setPeriod(next)}
          onClose={() => setDateMenuOpen(false)}
        />
      )}
    </div>
  ) : null;
  // A range (Last 3/12 Months, Year to Date, Last 10 Years, All Time, a custom span) has no pills in Kira' Ledger.
  const isRange = Boolean(period && ((period.count || 1) > 1 || period.allTime || period.ytd || period.startDay));

  const renderTimelinePills = (targetTab: string) =>
    ledgerPills.map((p) => {
      const selected = period ? comparePeriods(p, period) === 0 : false;
      const { closed, openItems } = periodStatus(p);
      const itemWord = openItems === 1 ? "item" : "items";
      return (
        <div key={periodKey(p)} className="lg-pill-wrap">
          <a
            className={`lg-pill ${selected ? "active" : ""}`}
            href={hrefFor(targetTab, p)}
            onClick={(e) => {
              e.preventDefault();
              setPeriod(p);
            }}
          >
            <span>{shortLabel(p)}</span>
            <i
              title={
                closed
                  ? "Books locked"
                  : openItems > 0
                    ? `${openItems} open close ${itemWord}`
                    : "No open close items"
              }
            >
              {closed ? (
                <ShieldCheck size={13} strokeWidth={2} />
              ) : openItems > 0 ? (
                <span className="lg-pill-count">{openItems > 99 ? "99+" : openItems}</span>
              ) : (
                <Check size={13} strokeWidth={2.2} />
              )}
            </i>
          </a>
          <div className="lg-pill-pop" role="tooltip">
            {closed ? (
              <div className="lg-pill-pop-copy">Books locked</div>
            ) : (
              <>
                <div className="lg-pill-pop-copy">
                  {openItems > 0 ? (
                    <>
                      <strong>{openItems}</strong> open close {itemWord}
                    </>
                  ) : (
                    "No open close items for this period."
                  )}
                </div>
                <button
                  type="button"
                  className="lg-pill-pop-btn"
                  onClick={() => go(buildRoute("checklist_Book", p))}
                >
                  {openItems > 0 ? "View Items" : "Open Checklist"}
                </button>
              </>
            )}
          </div>
        </div>
      );
    });

  const ledgerActions = (
    <div className="lg-actions">
      <div className="lg-more">
        <div className="lg-split">
          <button
            type="button"
            className="left"
            onClick={() => {
              setLedgerMenu(null);
              navigate("transaction_new");
            }}
          >
            <Plus size={20} strokeWidth={1.7} /> Add Transaction
          </button>
          <button
            type="button"
            className="right"
            title="Import options"
            aria-label="More add transaction options"
            aria-expanded={ledgerMenu === "add"}
            onClick={() => setLedgerMenu((m) => (m === "add" ? null : "add"))}
          >
            <ChevronDown size={20} strokeWidth={1.7} />
          </button>
        </div>
        {ledgerMenu === "add" && (
          <div className="lg-dmenu" role="menu" style={{ width: 231 }}>
            <button type="button" role="menuitem" onClick={() => (setLedgerMenu(null), setLedgerDialog("bank"))}>
              <DSvgBank size={20} />
              Import Bank Transactions…
            </button>
            <button type="button" role="menuitem" onClick={() => (setLedgerMenu(null), setLedgerDialog("journal"))}>
              <DSvgBookEdit size={20} />
              Import Journal Entries…
            </button>
          </div>
        )}
      </div>
      <div className="lg-more">
        <button
          type="button"
          className="kira-circle-btn"
          title="More actions"
          aria-label="More ledger actions"
          aria-expanded={ledgerMenu === "more"}
          onClick={() => setLedgerMenu((m) => (m === "more" ? null : "more"))}
        >
          <MoreVertical size={20} strokeWidth={1.7} />
        </button>
        {ledgerMenu === "more" && (
          <div className="lg-dmenu" role="menu" style={{ width: 253 }}>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setLedgerMenu(null);
                const { start, end } = ledgerRange();
                window.location.href = `/api/ledger/export.csv?${new URLSearchParams({ start, end })}`;
              }}
            >
              <DSvgDownload01 size={20} />
              Download CSV
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setLedgerMenu(null);
                const { start, end } = ledgerRange();
                try {
                  await exportLedgerToVault(start, end);
                  showToast("Export complete", false, { label: "View in Vault", run: () => navigate("vault") });
                } catch (e: any) {
                  showToast(e.message || "The export didn't finish.", true);
                }
              }}
            >
              <DSvgFileLock03 size={20} />
              Export CSV to Vault
            </button>
            <button type="button" role="menuitem" onClick={() => (setLedgerMenu(null), setLedgerDialog("package"))}>
              <DSvgFileDownload02 size={20} />
              Download Financial Package…
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // The Ledger's period as dates (no period: everything up to today).
  const ledgerRange = () => (period ? periodRange(period) : { start: "1970-01-01", end: meta?.today || new Date().toISOString().slice(0, 10) });
  const ledgerDialogs = (
    <>
      {ledgerDialog === "bank" && (
        <ImportBankTransactionsDialog
          accounts={accounts}
          onClose={() => setLedgerDialog(null)}
          onError={(m) => showToast(m, true)}
          onImported={(message) => {
            setLedgerDialog(null);
            refreshAll(message);
            sendLedgerCommand("reload");
          }}
        />
      )}
      {ledgerDialog === "journal" && (
        <ImportJournalEntryDialog
          onClose={() => setLedgerDialog(null)}
          onError={(m) => showToast(m, true)}
          onImported={(message) => {
            setLedgerDialog(null);
            refreshAll(message);
            sendLedgerCommand("reload");
          }}
        />
      )}
      {ledgerDialog === "package" && (
        <FinancialPackageDialog
          today={meta?.today || new Date().toISOString().slice(0, 10)}
          {...ledgerRange()}
          periodLabel={period ? shortLabel(period) : "All Time"}
          onClose={() => setLedgerDialog(null)}
        />
      )}
    </>
  );

  const scene = SCENES[activeTab];
  const { title, Icon: TitleIcon } = TITLES[navTab(activeTab)] || TITLES.home;
  const focused = activeTab === "coa";

  const SideLink = ({ item, sub }: { item: NavItem; sub?: boolean }) => {
    const isPayrollSub = item.payrollSub !== undefined;
    const payrollSec = route.payroll || "";
    const isActive = isPayrollSub
      ? activeTab === "payroll" &&
        (item.payrollSub === ""
          ? !payrollSec.startsWith("employees") && !payrollSec.startsWith("leave")
          : payrollSec.startsWith(item.payrollSub!))
      : navTab(activeTab) === item.tab;
    const target = isPayrollSub ? buildPayrollRoute(item.payrollSub!) : null;
    const anchorProps = target
      ? {
          href: target.url,
          onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            go(target);
          },
        }
      : linkProps(item.tab);
    return (
      <a
        {...anchorProps}
        className={`${sub ? "kira-subrow" : "kira-row"} ${isActive ? "active" : ""}`}
      >
        <item.Icon />
        <span className="kira-row-label">{item.label}</span>
        {item.tab === "checklist" && needsReviewCount > 0 && (
          <span className="kira-badge">{needsReviewCount}</span>
        )}
      </a>
    );
  };

  const SideGroup = ({ group }: { group: NavGroup }) => {
    const open = openGroup === group.key;
    return (
      <div className={`kira-group ${open ? "open" : ""}`}>
        <button
          type="button"
          className="kira-row"
          onClick={() => setOpenGroup(open ? null : group.key)}
        >
          <group.Icon />
          <span className="kira-row-label">{group.label}</span>
          {open ? (
            <ChevronUp size={16} className="kira-row-caret" />
          ) : (
            <ChevronDown size={16} className="kira-row-caret" />
          )}
        </button>
        {open && (
          <div className="kira-group-children">
            {group.children.filter((c) => c.tab !== "schedules" || Boolean(legalEntity?.firm)).map((c) => (
              <SideLink key={`${c.tab}:${c.payrollSub ?? ""}`} item={c} sub />
            ))}
          </div>
        )}
      </div>
    );
  };

  const overlays = (
    <>
    {ledgerDialogs}
    <LockedPeriodPrompt onToast={(m, err) => showToast(m, err)} />
    {lockDialog && (
      <LockPeriodDialog
        onClose={() => setLockDialog(false)}
        onError={(m) => showToast(m, true)}
        onSaved={(m) => {
          setLockDialog(false);
          refreshAll(m);
          loadBookLock();
        }}
      />
    )}
    {/* Kira' notification cards: someone commented, mentioned you or assigned you a follow-up. */}
    <NotificationStack
      onOpen={(target) => {
        if (target.startsWith(`/@${WORKSPACE_SLUG}/`) || !target.startsWith("/@")) go(resolvePath(target.split("?")[0], target.includes("?") ? `?${target.split("?")[1]}` : ""));
        else window.location.href = target;
      }}
    />
    {toast && (
      <div
        key={toast.seq}
        role="status"
        className="kira-snackbar"
        data-kind={toast.isError ? "warning" : "success"}
      >
        <span className="kira-snackbar-badge" data-kind={toast.isError ? "warning" : "success"}>
          {toast.isError ? (
            <AlertTriangle size={16} strokeWidth={2} />
          ) : (
            <CheckCircle2 size={16} strokeWidth={2} />
          )}
        </span>
        <span className="kira-snackbar-msg">{toast.message}</span>
        {toast.action && (
          <button
            type="button"
            className="kira-snackbar-dismiss"
            onClick={() => {
              const run = toast.action!.run;
              dismissToast();
              run();
            }}
          >
            {toast.action.label}
          </button>
        )}
        <button type="button" className="kira-snackbar-dismiss" onClick={dismissToast}>
          Dismiss
        </button>
      </div>
    )}
    {shortcutsOpen && (
      <div
        className="cm-modal-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setShortcutsOpen(false);
        }}
      >
        <div className="cm-modal" role="dialog" aria-modal="true" aria-labelledby="ksh-title">
          <div className="cm-modal-head">
            <Keyboard size={20} strokeWidth={1.8} />
            <h2 id="ksh-title">Keyboard Shortcuts</h2>
            <button
              type="button"
              className="ksh-help-btn"
              onClick={() => {
                setShortcutsOpen(false);
                setAskOpen(true);
              }}
            >
              <MessageCircleQuestion size={15} /> Help
            </button>
            <button
              type="button"
              className="cm-btn-icon"
              aria-label="Close"
              onClick={() => setShortcutsOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="cm-modal-body" style={{ marginTop: 0, paddingTop: 18 }}>
            <div className="ksh-list">
              {[
                ["⌘ / Ctrl + K", "Open Ask Kira assistant"],
                ["Shift + / (?)", "Show Keyboard Shortcuts"],
                ["Alt + T / I / E", "New Transaction / Invoice / Reconciliation"],
                ["M", "Toggle Maximize / Minimize"],
                ["V / E", "Switch View / Edit mode in detail views"],
                ["F", "Focus transaction search in Ledger"],
                ["N", "Add new transaction in Ledger"],
                ["Esc", "Clear active search or close modal / view"],
              ].map(([keys, desc]) => (
                <div key={keys} className="ksh-row">
                  <span>{desc}</span>
                  <kbd className="ksh-kbd">{keys}</kbd>
                </div>
              ))}
            </div>
          </div>
          <div className="cm-modal-foot">
            <button type="button" className="cm-btn-ghost" onClick={() => setShortcutsOpen(false)}>
              Done
            </button>
          </div>
        </div>
      </div>
    )}

    <DrilldownDrawer
      accountId={drilldown.accountId}
      label={drilldown.label}
      start={drilldown.start}
      end={drilldown.end}
      onClose={() => setDrilldown({ accountId: null })}
      onInspectTxn={(id) => {
        setDrilldown({ accountId: null });
        openTransaction(id);
      }}
    />

    <AskKiraDrawer
      open={askOpen}
      onOpen={(q) => {
        setAskInitialQ(q);
        setAskOpen(true);
      }}
      onClose={() => setAskOpen(false)}
      initialQuestion={askInitialQ}
      checklistCount={needsReviewCount}
      onNavigate={navigate}
      onOpenPath={openPath}
      userName={user.name}
      docked={focused || isReview || isTransaction || isCategories || isCategoryPage || isDimensions || isDimensionPage || activeTab === "agent_instruction" || activeTab === "invoice_detail" || activeTab === "catalog_item" || activeTab === "catalog_discount" || activeTab === "bill" || activeTab === "connections"}
    />

    <AlertModal
      open={confirmSignOut}
      title="Are you sure you want to sign out?"
      cancelLabel="Cancel"
      confirmLabel="Sign Out"
      confirmVariant="primary"
      loading={signingOut}
      onCancel={() => setConfirmSignOut(false)}
      onConfirm={async () => {
        setSigningOut(true);
        try {
          await onSignOut();
        } finally {
          setSigningOut(false);
          setConfirmSignOut(false);
        }
      }}
    >
      <p style={{ margin: 0, fontSize: 14, color: "#5b6d99", lineHeight: "20px" }}>
        You'll need to sign back in as <strong>{user.email}</strong> to access this workspace.
      </p>
    </AlertModal>
    </>
  );

  if (!booted) return <BootScreen />;

  // The dashboard's Edit page is a page of its own.
  if (route.tab === "home_edit" && route.period) {
    return (
      <>
        <DashboardEditView
          period={route.period}
          data={dash}
          isAdmin={user.role === "admin"}
          onBack={() => go(buildRoute("home", route.period, route.statement))}
          onError={(message) => showToast(message, true)}
        />
        {overlays}
      </>
    );
  }

  // A review check's Agent Instructions have a page of their own, as on Kira (/agent-instruction/<group>/<check>).
  if (route.tab === "agent_instruction") {
    return (
      <>
        <AgentInstructionsPage
          check={route.check || "uncategorized"}
          companyName={meta?.company?.name || "Acme Robotics, Inc."}
          accounts={accounts}
          from={lastPage.current.from}
          onChecklist={() => navigate(lastPage.current.tab)}
          onDashboard={() => navigate("home")}
          onOpen={(check, group) => go(buildAgentInstructionRoute(check, group))}
          onChanged={(message) => showToast(message)}
          onError={(message) => showToast(message, true)}
        />
        {overlays}
      </>
    );
  }

  // Connections, a page of its own as on Kira.
  if (route.tab === "connections") {
    return (
      <>
        <ConnectionsPage
          section={(route.connectionsSection || "") as ConnectionsSection}
          isAdmin={user.role === "admin"}
          backLabel={connectionsReturn?.label || backLabel}
          onHome={() => {
            setConnectionsReturn(null);
            goHome();
          }}
          onBack={() => {
            const back = connectionsReturn;
            setConnectionsReturn(null);
            if (back) go(back.route);
            else goBack();
          }}
          onSection={(s) => go(buildConnectionsRoute(s))}
          onChanged={(message) => refreshAll(message)}
          onError={(message) => showToast(message, true)}
        />
        {overlays}
      </>
    );
  }

  // A product / service or a discount, on a page of its own as on Kira.
  if ((route.tab === "catalog_item" || route.tab === "catalog_discount") && route.catalogRoute) {
    const { kind, target } = route.catalogRoute;
    const Page = kind === "item" ? CatalogItemPage : DiscountPage;
    return (
      <>
        <Page
          key={`${kind}-${target}`}
          target={target}
          accounts={accounts}
          userName={user.name}
          onBack={() => navigate(kind === "item" ? "products_services" : "discounts")}
          onHome={goHome}
          onOpen={(id) => go(buildCatalogRoute(kind, id))}
          onChanged={(message) => showToast(message)}
          onError={(message) => showToast(message, true)}
        />
        {overlays}
      </>
    );
  }

  // An invoice's page (/transactions/invoice/<id>) or Create Invoice (/invoice/draft/create).
  if (route.tab === "invoice_detail" && route.invoiceRoute !== undefined) {
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <InvoicePage
            target={route.invoiceRoute}
            companyName={meta?.company?.name || "Acme Robotics, Inc."}
            accounts={accounts}
            today={meta?.today || new Date().toISOString().slice(0, 10)}
            onBack={() => navigate("invoices")}
            onOpenInvoice={(id) => {
              // Saving Create Invoice swaps the unsaved draft's address for the invoice's own (Back skips the empty form).
              if (route.invoiceRoute === "new") {
                const next = buildInvoiceRoute(id);
                window.history.replaceState(null, "", next.url);
                setRoute(next);
              } else {
                go(buildInvoiceRoute(id));
              }
            }}
            onOpenCustomer={(partyId) => navigate("customers", { partyId })}
            onChanged={(message) => refreshAll(message)}
            onError={(message) => showToast(message, true)}
            onHome={goHome}
            onOpenConnections={() => {
              setConnectionsReturn({ label: "Back to Invoice", route });
              go(buildConnectionsRoute("banks-and-cards"));
            }}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // A report package has a page of its own, as on Kira (/report/<id>).
  if (route.tab === "report_package" && route.reportId) {
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <ReportPackageView
            id={route.reportId}
            panel={route.reportPanel}
            onPanel={(panel) => go(buildReportRoute(route.reportId!, panel))}
            onBack={() => navigate("custom_reports")}
            onInviteClients={legalEntity?.affiliated && legalEntity.can_invite_client ? () => setInvitingClient(true) : undefined}
            onError={(message) => showToast(message, true)}
          />
        </React.Suspense>
        {invitingClient && legalEntity?.firm && (
          <React.Suspense fallback={null}>
            <SidebarInviteClient
              firm={{ slug: legalEntity.firm, name: firmOrg?.name || legalEntity.firm, icon: firmOrg?.icon }}
              client={legalEntity.slug}
              sender={(user.name || "").trim().split(/\s+/)[0] || ""}
              onClose={() => setInvitingClient(false)}
            />
          </React.Suspense>
        )}
        {overlays}
      </>
    );
  }

  // A schedule has a page of its own, as on Kira (/schedules/<id>, and /schedules/new?… for a draft).
  if (route.tab === "schedule" && route.scheduleRoute && !schedulesOff) {
    const back = () => navigate("schedules");
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <SchedulePage
            key={String(route.scheduleRoute.target)}
            target={route.scheduleRoute.target}
            draft={route.scheduleRoute.draft}
            accounts={accounts}
            backLabel="Back to Schedules"
            onBack={back}
            onHome={() => navigate("home")}
            onSaved={(id, message) => {
              showToast(message);
              refreshAll();
              go(buildScheduleRoute(id));
            }}
            onDeleted={(message) => {
              refreshAll(message);
              back();
            }}
            onOpenTransaction={(id) => go(buildTransactionRoute(id))}
            onError={(message) => showToast(message, true)}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // A bill has a page of its own, as on Kira (/transactions/bill/<id>; Create Bill is /bill/draft).
  if (route.tab === "bill" && (route.billId || route.billDraft)) {
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <BillPage
            billId={route.billId ?? "draft"}
            onCreated={(id) => {
              const next = buildBillRoute(id);
              window.history.replaceState(null, "", next.url);
              setRoute(next);
            }}
            accounts={accounts}
            billApprover={billApprover}
            onBack={() => navigate("bills")}
            onChanged={(message) => refreshAll(message)}
            onError={(message) => showToast(message, true)}
            onOpenBill={(id) => go(buildBillRoute(id))}
            onOpenVendor={(partyId) => navigate("vendors", { partyId })}
            onOpenConnections={() => {
              setConnectionsReturn({ label: "Back to Bill", route });
              go(buildConnectionsRoute("banks-and-cards"));
            }}
            currentUserId={user.id}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // AR / AP Aging have a page of their own, as on Kira (/chart/ARAging, /chart/APAging).
  if (route.tab === "chart" && (route.chart === "ARAging" || route.chart === "APAging") && route.period) {
    const metric = route.chart;
    return (
      <>
        <AgingPage
          kind={metric === "APAging" ? "ap" : "ar"}
          period={route.period}
          backLabel={backLabel}
          onHome={goHome}
          onBack={goBack}
          onChangePeriod={(p) => go(buildChartRoute(metric, p))}
          onAddTransaction={() => go(buildNewTransactionRoute(route.period))}
        />
        {overlays}
      </>
    );
  }

  // A dashboard figure's chart page is one more.
  if (route.tab === "chart" && route.chart && route.period) {
    const metric = route.chart as Metric;
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <ChartPage
            metric={metric}
            period={route.period}
            accounts={accounts}
            onChanged={(message) => showToast(message)}
            onError={(message) => showToast(message, true)}
            backLabel={backLabel}
            onHome={goHome}
            onBack={goBack}
            onChangePeriod={(p) => go(buildChartRoute(metric, p))}
            onAddTransaction={() => go(buildNewTransactionRoute(route.period))}
            onOpenTransaction={(id) => openTransaction(id, "Dashboard")}
            onOpenEntry={(id) => openJournal(id, "Dashboard")}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // So is creating a service account.
  if (route.tab === "developer_new") {
    return (
      <>
        <ServiceAccountForm
          entityName={meta?.company?.name || ""}
          isAdmin={user.role === "admin"}
          onBack={() => navigate("developer")}
          onError={(message) => showToast(message, true)}
        />
        {overlays}
      </>
    );
  }

  // Settings is a page of its own, too.
  if (route.tab === "settings") {
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <SettingsView
            sub={route.settings || ""}
            accounts={accounts}
            isAdmin={user.role === "admin"}
            onNavigate={(sub) => go(buildSettingsRoute(sub))}
            onOrganization={() => navigate("team")}
            onOpenConnections={() => {
              setConnectionsReturn({ label: "Back to Settings", route });
              go(buildConnectionsRoute("banks-and-cards"));
            }}
            backLabel={backLabel}
            onHome={goHome}
            onBack={goBack}
            onSaved={(saved, message) => {
              setNegativeNumbers(negativeFormat(saved));
              setBillApprover(saved.bill_approver ?? null);
              refreshAll(message);
            }}
            onError={(message) => showToast(message, true)}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // Categories is a page of its own, with no sidebar.
  if (isCategories) {
    return (
      <>
        <CategoriesView
          accounts={accounts}
          sub={route.category || ""}
          search={route.url.split("?")[1] || ""}
          onRoute={(sub, search, replace) => {
            const next = buildCategoryRoute(sub, search);
            if (replace) {
              window.history.replaceState(null, "", next.url);
              setRoute(next);
            } else go(next);
          }}
          backLabel={backLabel}
          onHome={goHome}
          onBack={goBack}
          onChanged={(msg) => refreshAll(msg)}
          onError={(msg) => showToast(msg, true)}
          onOpenPage={(key) => {
            categoryReturn.current = route.url;
            go(buildCategoryPageRoute(key));
          }}
          overlayOpen={askOpen}
          onCloseOverlay={() => setAskOpen(false)}
        />
        {overlays}
      </>
    );
  }

  // Departments / Locations, a page of its own like Categories (Kira' /dimension/Department|Location).
  if (isDimensions) {
    const kind = activeTab === "departments" ? "department" : "location";
    return (
      <>
        <DimensionsView
          key={kind}
          kind={kind}
          sub={route.dimension || ""}
          search={route.url.split("?")[1] || ""}
          onRoute={(sub, search, replace) => {
            const next = buildDimensionRoute(kind, sub, search);
            if (replace) {
              window.history.replaceState(null, "", next.url);
              setRoute(next);
            } else go(next);
          }}
          backLabel={backLabel}
          onHome={goHome}
          onBack={goBack}
          onChanged={(msg) => refreshAll(msg)}
          onError={(msg) => showToast(msg, true)}
          onOpenPage={(id) => {
            dimensionReturn.current = route.url;
            go(buildDimensionPageRoute(kind, id));
          }}
          overlayOpen={askOpen}
          onCloseOverlay={() => setAskOpen(false)}
        />
        {overlays}
      </>
    );
  }

  // A department's or location's own page, laid out like a category's.
  if (isDimensionPage && route.dimensionPage) {
    const { kind, id } = route.dimensionPage;
    const view = route.categoryView || { tab: "transactions" as const, vendorView: "waterfall" as const, range: "" };
    const back = dimensionReturn.current;
    const filters = back && back.includes("?") ? back.split("?")[1] : "";
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <CategoryPage
            key={`${kind}:${id}`}
            categoryKey={`${kind}:${id}`}
            dimension={{ kind, id }}
            period={route.period || currentPeriod("month")}
            view={view}
            accounts={accounts}
            fromManager={Boolean(back)}
            onNavigate={(p, change) => go(buildDimensionPageRoute(kind, id, p, { ...view, ...change }))}
            onBackToCategories={() => go(buildDimensionRoute(kind, id, filters))}
            onCategories={() => go(buildDimensionRoute(kind, "", filters))}
            backTrail={visited.current
              .filter((t) => t !== "departments" && t !== "locations" && t !== "dimension_page" && TITLES[t])
              .slice(0, 3)
              .map((t) => ({ label: TITLES[t].title, Icon: TITLES[t].Icon, onGo: () => navigate(t) }))}
            backLabel={backLabel}
            onHome={goHome}
            onDashboard={goBack}
            onEdit={() => go(buildDimensionRoute(kind, `${id}/edit`))}
            onInvite={() => navigate("team")}
            onAddTransaction={() => {
              newTransactionFrom.current = route.url;
              go(buildNewTransactionRoute(route.period));
            }}
            onOpenTransaction={(tid, from) => openTransaction(tid, from)}
            onOpenJournal={(jid, from) => openJournal(jid, from)}
            onOpenCategory={(k) => go(buildCategoryPageRoute(k, route.period))}
            onOpenDimension={(other) => go(buildDimensionPageRoute(kind, other, route.period, { ...view, tab: view.tab }))}
            onChanged={(msg) => refreshAll(msg)}
            onError={(msg) => showToast(msg, true)}
            onMissing={() => go(buildDimensionRoute(kind))}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // A category's own page, also full-screen.
  if (isCategoryPage && route.categoryKey) {
    const key = route.categoryKey;
    const view = route.categoryView || { tab: "transactions" as const, vendorView: "waterfall" as const, range: "" };
    const back = categoryReturn.current;
    const filters = back && back.includes("?") ? back.split("?")[1] : "";
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <CategoryPage
            key={key}
            categoryKey={key}
            period={route.period || currentPeriod("month")}
            view={view}
            accounts={accounts}
            fromManager={Boolean(back)}
            onNavigate={(p, change) => go(buildCategoryPageRoute(key, p, { ...view, ...change }))}
            onBackToCategories={() => go(buildCategoryRoute(key, filters))}
            onCategories={() => go(buildCategoryRoute("", filters))}
            backTrail={visited.current
              .filter((t) => t !== "coa" && t !== "category_page" && TITLES[t])
              .slice(0, 3)
              .map((t) => ({ label: TITLES[t].title, Icon: TITLES[t].Icon, onGo: () => navigate(t) }))}
            backLabel={backLabel}
            onHome={goHome}
            onDashboard={goBack}
            onEdit={() => go(buildCategoryRoute(`${key}/edit`))}
            onInvite={() => navigate("team")}
            onAddTransaction={() => {
              newTransactionFrom.current = route.url;
              go(buildNewTransactionRoute(route.period));
            }}
            onOpenTransaction={(id, from) => openTransaction(id, from)}
            onOpenJournal={(id, from) => openJournal(id, from)}
            onOpenCategory={(k) => go(buildCategoryPageRoute(k, route.period, { ...view, tab: view.tab }))}
            onChanged={(msg) => refreshAll(msg)}
            onError={(msg) => showToast(msg, true)}
            onMissing={() => go(buildCategoryRoute())}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  // Kira' customer / vendor page (opened from a Revenue / Expenses / Cost of Revenue row), full-screen.
  if (activeTab === "party_page" && route.partyId && route.partyKind) {
    const kind = route.partyKind;
    const pid = route.partyId;
    return (
      <>
        <React.Suspense fallback={<BootScreen />}>
          <PartyPage
            key={`${kind}-${pid}`}
            kind={kind}
            partyId={pid}
            period={route.period || currentPeriod("month")}
            backLabel={backLabel}
            onBack={goBack}
            onHome={goHome}
            onPeriod={(p) => go(buildPartyPageRoute(kind, pid, p))}
            onOpenTransaction={(id) => openTransaction(id)}
            onAddTransaction={() => {
              newTransactionFrom.current = route.url;
              go(buildNewTransactionRoute(route.period));
            }}
            onAddDocument={() => navigate(kind === "customer" ? "invoices" : "bills")}
            onEditParty={() => navigate(kind === "customer" ? "customers" : "vendors", { partyId: pid })}
            onInvite={() => navigate("team")}
            accounts={accounts}
            canEdit={canEditBooks}
            onChanged={(msg) => refreshAll(msg)}
            onError={(msg) => showToast(msg, true)}
          />
        </React.Suspense>
        {overlays}
      </>
    );
  }

  if (activeTab === "journal_entry" && route.journalId) {
    const leave = () => {
      if (transactionFrom) window.history.back();
      else navigate("ledger");
    };
    return (
      <>
        <NewTransactionPage
          key={route.journalId}
          entryId={route.journalId}
          accounts={accounts}
          userName={user.name}
          canApprove={user.role === "admin"}
          backLabel={`Back to ${transactionFrom || "Ledger"}`}
          onCancel={leave}
          onHome={goHome}
          onCreateSchedule={(draft) => go(buildScheduleRoute("new", draft))}
          onSaved={(msg) => {
            leave();
            refreshAll(msg);
          }}
          onOpenEntry={(id, msg) => {
            const next = buildJournalRoute(id);
            window.history.replaceState(null, "", next.url);
            setRoute(next);
            refreshAll(msg);
          }}
          onError={(msg) => showToast(msg, true)}
        />
        {overlays}
      </>
    );
  }

  // Adding a transaction by hand is a page of its own too.
  if (activeTab === "transaction_new") {
    const leave = () => {
      if (newTransactionFrom.current) window.history.back();
      else navigate("ledger");
    };
    return (
      <>
        <NewTransactionPage
          accounts={accounts}
          userName={user.name}
          onCancel={leave}
          onSaved={(msg) => {
            leave();
            refreshAll(msg);
          }}
          onError={(msg) => showToast(msg, true)}
        />
        {overlays}
      </>
    );
  }

  return (
    <div className={`kira-shell ${focused ? "focused" : ""} ${railHidden ? "rail-hidden" : "has-rail"} ${scene ? "fixed-col" : ""}`}>
      {/* The sidebar, with the Kira logo, stays on every page unless it's hidden on purpose. */}
      {!railHidden && (
        <aside className="kira-sidebar">
          <div className="kira-workspace">
            <button
              type="button"
              className="kira-row"
              aria-expanded={userPanel}
              data-entity-menu-button
              onClick={() => setUserPanel((v) => !v)}
            >
              <span className="kira-avatar">
                {(meta?.company?.name || "A").charAt(0)}
              </span>
              <span className="kira-row-label kira-workspace-name">
                {meta?.company?.name || "Acme Robotics, Inc."}
              </span>
              <ChevronDown size={16} className="kira-row-caret" />
            </button>
          </div>
          {userPanel && (
            <LegalEntityMenu
              legalEntity={legalEntity}
              legalEntities={legalEntities}
              organizations={organizations}
              user={user}
              onClose={() => setUserPanel(false)}
              onSignOut={() => {
                setUserPanel(false);
                setConfirmSignOut(true);
              }}
            />
          )}

          <nav className="kira-nav" ref={navRef} onScroll={checkNavMore}>
            <SideLink item={{ tab: "checklist", label: "Checklist", Icon: Nav.NavChecklist }} />
            <div className="kira-divider" />
            <SideGroup group={GROUPS.home} />
            <SideGroup group={GROUPS.financials} />
            {SHOW_EXTRA_NAV && (
              <>
                <SideLink item={{ tab: "budgets", label: "Budgets", Icon: Nav.NavStatements }} />
              </>
            )}
            <div className="kira-divider" />
            <SideLink item={{ tab: "banks_cards", label: "Banks & Cards", Icon: Nav.NavBanks }} />
            <SideLink item={{ tab: "vendors", label: "Vendors", Icon: Nav.NavVendors }} />
            <SideLink item={{ tab: "customers", label: "Customers", Icon: Nav.NavCustomers }} />
            <div className="kira-divider" />
            <SideGroup group={GROUPS.bills_invoices} />
            <SideGroup group={GROUPS.hr_payroll} />
            <SideGroup group={GROUPS.accounting} />
            <SideLink item={{ tab: "vault", label: "Vault", Icon: Nav.NavVault }} />
            {SHOW_EXTRA_NAV && (
              <SideLink item={{ tab: "connections", label: "Connections", Icon: Nav.NavConnections }} />
            )}
          </nav>

          {invitingClient && legalEntity?.firm && (
            <React.Suspense fallback={null}>
              <SidebarInviteClient
                firm={{ slug: legalEntity.firm, name: firmOrg?.name || legalEntity.firm, icon: firmOrg?.icon }}
                client={legalEntity.slug}
                sender={(user.name || "").trim().split(/\s+/)[0] || ""}
                onClose={() => setInvitingClient(false)}
              />
            </React.Suspense>
          )}
          <div className={`kira-footer ${navHasMore ? "show-shadow" : ""}`}>
            {/* Kira' sidebar (needs the Invitations permission): a firm colleague in a client's books gets Invite Client
                (the Invite Client dialog, with View All Clients); the business's own team gets Add Team Member, which
                opens Manage Team's add form. */}
            {legalEntity?.affiliated ? (
              legalEntity.can_invite_client &&
              legalEntity.firm && (
                <button type="button" className="kira-row" onClick={() => setInvitingClient(true)}>
                  <Nav.NavTeam />
                  <span className="kira-row-label">Invite Client</span>
                </button>
              )
            ) : (
              ownOrg?.role === "admin" && (
                <a
                  href={`/organization/@${ownOrg.slug}/team?openAddMember=true`}
                  className="kira-row"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    window.location.assign(`/organization/@${ownOrg.slug}/team?openAddMember=true`);
                  }}
                >
                  <Nav.NavTeam />
                  <span className="kira-row-label">Add Team Member</span>
                </a>
              )
            )}
            <a
              href={buildSettingsRoute().url}
              className="kira-row"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                go(buildSettingsRoute());
              }}
            >
              <Nav.NavSettings />
              <span className="kira-row-label">Settings</span>
            </a>
            <a {...linkProps("developer")} className="kira-row">
              <Nav.NavDeveloper />
              <span className="kira-row-label">Developer</span>
            </a>
            <button type="button" className="kira-row" onClick={() => setAskOpen(true)}>
              <Nav.NavHelp />
              <span className="kira-row-label">Help Center</span>
              <span className="kira-keys">
                <kbd>Shift</kbd>+<kbd>/</kbd>
              </span>
            </button>
          </div>

          <a
            href={buildRoute("home", currentPeriod("quarter")).url}
            className="kira-brand"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              go(buildRoute("home", currentPeriod("quarter")));
            }}
          >
            <KiraMark size={20} color="#32497f" />
            <span className="kira-row-label">Kira</span>
          </a>
        </aside>
      )}

      {focused && (
        <div className="kira-focus-bar">
          <a {...linkProps("home")} className="kira-back">
            <ArrowLeft size={16} /> Back to Dashboard
          </a>
        </div>
      )}

      {isChecklist && (
        <div className="ck-page">
          <div className="ck-back-bar">
            <span className={pairClass(backLabel, goHome)}>
            <a
              {...linkProps("home")}
              className="kira-back"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                goBack();
              }}
            >
              <ArrowLeft size={16} /> {backLabel}
            </a>
            <HomeButton backLabel={backLabel} onHome={goHome} />
            </span>
          </div>
          <React.Suspense fallback={null}>
            <ChecklistView
              tab={activeTab}
              period={period}
              periods={periods}
              accounts={accounts}
              ownerName={user.name}
              currentUserId={user.id}
              isAdmin={user.role === "admin"}
              onOpenReconciliation={openReconciliation}
              onGo={(tab, p) => go(buildRoute(tab, p ?? period, route.statement))}
              onSetLocked={setPeriodsLocked}
              onInspectTxn={(id) => openTransaction(id)}
              onChanged={(msg) => refreshAll(msg)}
              onError={(msg) => showToast(msg, true)}
              onOpenCheck={(check, group) => go(buildAgentInstructionRoute(check, group))}
              onOpenCategory={(id) => go(buildCategoryPageRoute(String(id), period))}
              onOpenParty={(id) => navigate("vendors", { partyId: id })}
            />
          </React.Suspense>
        </div>
      )}

      {isReview && route.reconcile && (
        <React.Suspense fallback={<BootScreen />}>
          <ReconciliationReviewView
            target={route.reconcile}
            accounts={accounts}
            refreshKey={dash}
            readyAccount={reconReadyAccount}
            onIgnoreReady={() => setReconReadyAccount(null)}
            onError={(msg) => showToast(msg, true)}
            onBack={() => go(buildRoute("reconciliations", monthPeriod(route.reconcile!.month), route.statement))}
            onHome={goHome}
            onOpen={(t) => openReconciliation(t.accountId, t.month)}
            onFinalized={(accountId, name) => {
              setReconReadyAccount(accountId);
              go(buildRoute("reconciliations", monthPeriod(route.reconcile!.month), route.statement));
              refreshAll(`${name} reconciled`);
            }}
            onInspectTxn={(id) => openTransaction(id)}
            onChanged={(msg) => refreshAll(msg)}
          />
        </React.Suspense>
      )}

      {isTransaction && route.transactionId && (
        <React.Suspense fallback={<BootScreen />}>
          <TransactionPage
            txnId={route.transactionId}
            accounts={accounts}
            canApprove={user.role === "admin"}
            backLabel={`Back to ${transactionFrom || "Ledger"}`}
            readyAccount={reconReadyAccount}
            onIgnoreReady={() => setReconReadyAccount(null)}
            onOpenReconciliation={(t) => openReconciliation(t.accountId, t.month)}
            onBack={leaveTransaction}
            onHome={goHome}
            onOpenTransaction={(id) => openTransaction(id)}
            onCreateSchedule={(draft) => go(buildScheduleRoute("new", draft))}
            onChanged={(msg) => refreshAll(msg)}
            onError={(msg) => showToast(msg, true)}
          />
        </React.Suspense>
      )}

      {!isChecklist && !isReview && !isTransaction && (
      <div className="kira-pane">
        <header className="kira-header">
          <div className="kira-title">
            <TitleIcon size={24} strokeWidth={1.7} />
            <span>{title}</span>
            <span id="kira-header-title-extra" className="pt-header-extra" />
          </div>

          {activeTab === "reports" && (
            <div className="kira-header-tabs">
              {STATEMENTS.map((s) => (
                <a
                  key={s.id}
                  href={buildRoute("reports", period, s.id).url}
                  className={activeTab === "reports" && route.statement === s.id ? "active" : ""}
                  onClick={(e) => {
                    e.preventDefault();
                    go(buildRoute("reports", period, s.id as StatementId));
                  }}
                >
                  {s.label}
                </a>
              ))}
            </div>
          )}

          {(scene || activeTab === "home_cogs") && (
            <div className="kira-header-tabs">
              {SCENE_TABS[scene?.base || "home_cogs"].map((t) => (
                <a
                  key={t.tab}
                  {...linkProps(t.tab)}
                  className={activeTab === t.tab ? "active" : ""}
                >
                  {t.label}
                </a>
              ))}
            </div>
          )}

          {(activeTab === "products_services" || activeTab === "discounts") && (
            <div className="kira-header-tabs" role="radiogroup" aria-label="Catalog mode">
              <button type="button" className={catalogEdit ? "" : "active"} onClick={() => setCatalogEdit(false)}>
                <Eye size={18} strokeWidth={1.7} /> View
              </button>
              <button type="button" className={catalogEdit ? "active" : ""} onClick={() => setCatalogEdit(true)}>
                <Pencil size={16} strokeWidth={1.7} /> Edit
              </button>
            </div>
          )}

          {showTransactionMode && (
            <div className="kira-header-tabs" role="radiogroup" aria-label="Transaction mode">
              <button
                type="button"
                className={ledgerEdit ? "" : "active"}
                onClick={() => setLedgerEdit(false)}
              >
                <Eye size={18} strokeWidth={1.7} /> View
              </button>
              <button
                type="button"
                className={ledgerEdit ? "active" : ""}
                onClick={() => setLedgerEdit(true)}
              >
                <Pencil size={16} strokeWidth={1.7} /> Edit
              </button>
            </div>
          )}

          <div className="kira-header-right">
            <div id="kira-header-actions" className="lg-band-actions" />
            {!focused && (
              <button
                type="button"
                className="kira-circle-btn"
                title={railHidden ? "Minimize" : "Maximize"}
                data-tooltip={railHidden ? "Minimize" : "Maximize"}
                aria-label={railHidden ? "Minimize" : "Maximize"}
                onClick={() => setRailHidden((v) => !v)}
              >
                {railHidden ? <Minimize2 size={20} strokeWidth={1.7} /> : <Maximize2 size={20} strokeWidth={1.7} />}
              </button>
            )}
          </div>
        </header>

        <div className="kira-scroll">
          {period && activeTab === "ledger" && (
            <div className="kira-period-band lg-band">
              {isRange ? (
                dashStepper
              ) : (
              <div className="lg-type">
                <button type="button" ref={ledgerTypeRef} className="kira-pill-btn" onClick={() => setLedgerPresetOpen((v) => !v)}>
                  {periodTypeLabel} <ChevronDown size={18} strokeWidth={1.7} />
                </button>
                {ledgerPresetOpen && (
                  <DateRangePopover
                    period={period}
                    anchorRef={ledgerTypeRef}
                    allowRange
                    onSelect={(next) => setPeriod(next)}
                    onClose={() => setLedgerPresetOpen(false)}
                  />
                )}
              </div>
              )}

              {!isRange && (
              <div className="lg-pills">
                <button type="button" className="lg-arrow" aria-label="Show earlier periods" disabled={stripFirst <= 0} onClick={() => setStripOffset((o) => o - 1)}>
                  <ChevronLeft size={20} />
                </button>
                {renderLedgerPills()}
                <button type="button" className="lg-arrow" aria-label="Show later periods" disabled={stripFirst >= stripPeriods.length - 5} onClick={() => setStripOffset((o) => o + 1)}>
                  <ChevronRight size={20} />
                </button>
              </div>
              )}
              {pillCardEl}

              {ledgerActions}
            </div>
          )}

          {period && activeTab !== "ledger" && (
            <div className="kira-period-band">
              {dashStepper}

              {(activeTab === "reconciliations" || activeTab === "checklist" || isChecklist) && (
                <div className="lg-pills period-bar" aria-label="Period close timeline">
                  <button
                    type="button"
                    className="lg-arrow"
                    aria-label="Previous period"
                    onClick={() => setPeriod(stepPeriod(period, -1))}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  {renderTimelinePills(activeTab)}
                  <button
                    type="button"
                    className="lg-arrow"
                    aria-label="Next period"
                    disabled={!canStepForward}
                    onClick={() => setPeriod(stepPeriod(period, 1))}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}

              {activeTab === "custom_reports" && <div ref={setBandSlot} className="lg-band-actions" />}

              {activeTab === "schedules" && (
                <div className="lg-band-actions">
                  {/* Kira' split button: New Schedule, and a caret with Import Schedules… */}
                  <div className="sc-split">
                    <button type="button" className="kira-pill-btn sc-split-main" onClick={() => setScheduleNewSignal((n) => n + 1)}>
                      <Plus size={20} strokeWidth={1.7} /> New Schedule
                    </button>
                    <button
                      type="button"
                      className="kira-pill-btn sc-split-caret"
                      aria-label="More schedule actions"
                      aria-expanded={scheduleMenu}
                      onClick={() => setScheduleMenu((v) => !v)}
                    >
                      <ChevronDown size={18} strokeWidth={1.8} />
                    </button>
                    {scheduleMenu && (
                      <div className="sc-split-menu" role="menu" onMouseLeave={() => setScheduleMenu(false)}>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setScheduleMenu(false);
                            setScheduleImportSignal((n) => n + 1);
                          }}
                        >
                          Import Schedules…
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === "home" && user.role === "admin" && (
                <button type="button" className="kira-pill-btn" onClick={() => go(buildDashboardEditRoute(period))}>
                  <BarChartSquarePlus width={20} height={20} /> Edit
                </button>
              )}

              {isBanks && ledgerActions}

              {activeTab === "reconciliations" && (
                <div className="lg-band-actions">
                  <button
                    type="button"
                    className="kira-pill-btn"
                    onClick={() => setReconStartSignal((n) => n + 1)}
                  >
                    <Plus size={20} strokeWidth={1.7} /> Start Reconciliation
                  </button>
                  <button
                    type="button"
                    className="kira-circle-btn"
                    title={reconSortByName ? "Sort by category number" : "Sort by category name"}
                    onClick={() => setReconSortByName((v) => !v)}
                  >
                    <ArrowDownUp size={18} strokeWidth={1.7} />
                  </button>
                  <div className="lg-more">
                    <button
                      type="button"
                      className="kira-circle-btn"
                      title="More actions"
                      onClick={() => setReconMenu((v) => !v)}
                    >
                      <MoreVertical size={20} strokeWidth={1.7} />
                    </button>
                    {reconMenu && (
                      <div className="kira-date-menu lg-band-menu right">
                        <button
                          type="button"
                          onClick={() => {
                            setReconMenu(false);
                            setReconHelpSignal((n) => n + 1);
                          }}
                        >
                          How Reconciliations Work
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === "reports" && (
                <button
                  type="button"
                  className="kira-pill-btn"
                  onClick={() => setDownloadSignal((n) => n + 1)}
                >
                  <Download size={18} strokeWidth={1.7} /> Download Statements
                </button>
              )}
            </div>
          )}


          {activeTab === "developer" && <DeveloperBand isAdmin={user.role === "admin"} onCreate={() => go(buildServiceAccountRoute())} />}
          {(activeTab === "vendors" ||
            activeTab === "customers" ||
            activeTab === "products_services" ||
            activeTab === "discounts") && <div id="kira-band-portal" />}

          {(period ||
            activeTab === "developer" ||
            activeTab === "vendors" ||
            activeTab === "customers" ||
            activeTab === "products_services" ||
            activeTab === "discounts") && <div className="kira-sheet-cap" />}

          <main
            className={`kira-sheet ${
              activeTab === "ledger" ||
              isBanks ||
              activeTab === "vendors" ||
              activeTab === "customers" ||
              activeTab === "products_services" ||
              activeTab === "discounts" ||
              activeTab === "schedules"
                ? "split"
                : ""
            } ${isBanks ? "banks" : ""} ${activeTab === "schedules" ? "schedules" : ""}`}
          >
            <div
              key={
                scene
                  ? `scene:${scene.scene}`
                  : activeTab === "ledger" || isBanks
                  ? "ledger"
                  : activeTab === "departments" || activeTab === "locations"
                  ? "dimensions"
                  : activeTab === "vendors" || activeTab === "customers"
                  ? "parties"
                  : activeTab
              }
              className="kira-page-stage"
            >
            <React.Suspense fallback={null}>
            {scene && period && (
              <HomeSceneView
                scene={scene.scene}
                section={scene.section}
                period={period}
                onDrilldown={(accountId, label, start, end) =>
                  setDrilldown({ accountId, label, start, end })
                }
                onOpenParty={(kind, partyId) => navigate(kind, { partyId })}
                onOpenCategoryPage={(id, p) => go(buildCategoryPageRoute(String(id), p))}
                onOpenPartyPage={(k, id, p) => go(buildPartyPageRoute(k, id, p))}
                onInspectTxn={(id) => openTransaction(id)}
              />
            )}

            {activeTab === "home" && (
              <DashboardView
                data={dash}
                accounts={accounts}
                subScene="dashboard"
                onNavigate={navigate}
                onDrilldown={(accountId, label) => setDrilldown({ accountId, label })}
                onInspectTxn={(id) => openTransaction(id)}
                onAskKira={(q) => {
                  setAskInitialQ(q);
                  setAskOpen(true);
                }}
                onChanged={(msg) => refreshAll(msg)}
                customizing={customizing}
                period={period}
                onOpenEntity={(kind, id, role, p) =>
                  kind === "category" ? go(buildCategoryPageRoute(id, p)) : navigate(role === "Customer" ? "customers" : "vendors", { partyId: Number(id) })
                }
                onOpenChart={(metric, p, search) => {
                  const route = buildChartRoute(metric, p || period);
                  go(search ? { ...route, url: route.url + search } : route);
                }}
                canEditLayout={user.role === "admin"}
                onEditLayout={() => go(buildDashboardEditRoute(period))}
              />
            )}

            {(activeTab === "ledger" || isBanks) && period && (
              <LedgerView
                onOpenJournal={(id) => openJournal(id)}
                onAddTransaction={() => navigate("transaction_new")}
                key={activeTab}
                variant={isBanks ? "banks" : "ledger"}
                onConnect={() => navigate("connections")}
                onManageLocks={() => navigate("checklist_ClosedPeriodRequests")}
                periods={periods}
                accounts={accounts}
                period={period}
                activePeriod={activePeriod}
                editMode={ledgerEdit}
                command={ledgerCommand}
                openNew={Boolean(tabFilter?.openNewModal)}
                onChangePeriod={setPeriod}
                onInspectTxn={(id) => openTransaction(id)}
                onChanged={(msg) => refreshAll(msg)}
                onOpenCategory={(id) => go(buildCategoryPageRoute(String(id), period))}
                onExported={() => showToast("Export complete", false, { label: "View in Vault", run: () => navigate("vault") })}
              />
            )}

            {activeTab === "payroll" && route.payrollRunId && (
              <React.Suspense fallback={null}>
                <PayrollRunPage
                  runId={route.payrollRunId}
                  onBack={() => go(buildPayrollRoute(""))}
                  onHome={() => navigate("home")}
                  onOpenEmployee={(empId) => go(buildPayrollRoute(`employees/${empId}`))}
                  onToast={(msg, isErr) => showToast(msg, Boolean(isErr))}
                />
              </React.Suspense>
            )}

            {activeTab === "payroll" && !route.payrollRunId && (
              <React.Suspense fallback={null}>
                <PayrollView
                  section={route.payroll || ""}
                  onNavigateSection={(sub) => go(buildPayrollRoute(sub))}
                  onOpenRun={(runId) => go(buildPayrollRunRoute(runId))}
                  onToast={(msg, isErr) => showToast(msg, Boolean(isErr))}
                />
              </React.Suspense>
            )}

            {activeTab === "custom_reports" && period && (
              <React.Suspense fallback={null}>
                <CustomReportsView
                  period={period}
                  bandSlot={bandSlot}
                  onOpen={(id, edit) => go(buildReportRoute(id, edit ? "" : undefined))}
                  onScheduled={() => go(buildSettingsRoute("accounting"))}
                />
              </React.Suspense>
            )}

            {(activeTab === "reports" || activeTab === "budgets") && (
              <ReportsView
                initialMode={activeTab === "budgets" ? "budgets" : "statements"}
                statement={activeTab === "reports" ? route.statement : undefined}
                period={period}
                companyName={meta?.company?.name}
                downloadSignal={downloadSignal}
                onDrilldown={(accountId, label, start, end) =>
                  setDrilldown({ accountId, label, start, end })
                }
                onAskKira={(q) => {
                  setAskInitialQ(q);
                  setAskOpen(true);
                }}
              />
            )}

            {(activeTab === "vendors" || activeTab === "customers") && (
              <PartiesView
                initialKind={activeTab === "vendors" ? "vendor" : "customer"}
                initialPartyId={tabFilter?.partyId}
                initialCreate={Boolean(route.partyCreate)}
                editMode={ledgerEdit && canEditBooks}
                canEdit={canEditBooks}
                accounts={accounts}
                onSectionChange={setPartiesSection}
                period={period || currentPeriod("month")}
                periods={periods}
                onOpenPartyPage={(k, id, p) => go(buildPartyPageRoute(k, id, p))}
                onInspectTxn={(id) => openTransaction(id)}
              />
            )}

            {activeTab === "reconciliations" && period && (
              <ReconciliationsView
                period={period}
                startSignal={reconStartSignal}
                helpSignal={reconHelpSignal}
                sortByName={reconSortByName}
                readyAccount={reconReadyAccount}
                onIgnoreReady={() => setReconReadyAccount(null)}
                onError={(msg) => showToast(msg, true)}
                onOpen={(t) => openReconciliation(t.accountId, t.month)}
                onChanged={(msg) => refreshAll(msg)}
              />
            )}

            {activeTab === "vault" && (
              <VaultView
                accounts={accounts}
                onOpenReconciliation={(t) => openReconciliation(t.accountId, t.month)}
                onChanged={(msg) => refreshAll(msg)}
                onError={(msg) => showToast(msg, true)}
              />
            )}

            {activeTab === "team" && (
              <TeamView user={user} onChanged={(msg) => refreshAll(msg)} />
            )}

            {activeTab === "developer" && (
              <DeveloperView
                isAdmin={user.role === "admin"}
                onCreate={() => go(buildServiceAccountRoute())}
                onChanged={(msg) => showToast(msg)}
                onError={(msg) => showToast(msg, true)}
              />
            )}

            {activeTab === "schedules" && period && !schedulesOff && (
              <React.Suspense fallback={null}>
                <SchedulesView
                  // The period's last month (Q2 → June) and its length, so the cards total the whole period as on Kira.
                  month={`${period.year}-${String(period.type === "month" ? period.value : period.type === "quarter" ? period.value * 3 : 12).padStart(2, "0")}`}
                  span={period.type}
                  onPickPeriod={(m) => {
                    const [y, mo] = m.split("-").map(Number);
                    const value = period.type === "month" ? mo : period.type === "quarter" ? Math.ceil(mo / 3) : y;
                    go(buildRoute("schedules", { type: period.type, year: y, value }));
                  }}
                  newSignal={scheduleNewSignal}
                  importSignal={scheduleImportSignal}
                  onImported={(msg) => showToast(msg)}
                  onOpenSchedule={(id) => go(buildScheduleRoute(id))}
                  onDraft={(draft) => go(buildScheduleRoute("new", draft))}
                  onOpenCategory={(id) => go(buildCategoryPageRoute(String(id), period))}
                  onError={(msg) => showToast(msg, true)}
                />
              </React.Suspense>
            )}

            {(activeTab === "invoices" ||
              activeTab === "bills" ||
              activeTab === "coa" ||
              activeTab === "journal" ||
              activeTab === "rules" ||
              activeTab === "connections") && (
              <OperationsView
                accounts={accounts}
                today={meta?.today}
                initialSubTab={
                  activeTab as React.ComponentProps<typeof OperationsView>["initialSubTab"]
                }
                onDrilldown={(accountId, label) => setDrilldown({ accountId, label })}
                onChanged={(msg) => refreshAll(msg)}
                onOpenBill={(id) => go(buildBillRoute(id))}
                onCreateBill={() => go(buildBillDraftRoute())}
                onOpenInvoice={(target) => go(buildInvoiceRoute(target))}
              />
            )}

            {activeTab === "audit_log" && <AuditLogView />}
            {activeTab === "products_services" && (
              <ProductsServicesView
                editMode={catalogEdit}
                onOpenItem={(t) => go(buildCatalogRoute("item", t))}
                onError={(m) => showToast(m, true)}
                onChanged={(m) => showToast(m)}
              />
            )}
            {activeTab === "discounts" && (
              <DiscountsView
                editMode={catalogEdit}
                onOpenDiscount={(t) => go(buildCatalogRoute("discount", t))}
                onError={(m) => showToast(m, true)}
                onChanged={(m) => showToast(m)}
              />
            )}
            </React.Suspense>
            </div>
          </main>
        </div>
      </div>
      )}

      {overlays}
    </div>
  );
}
