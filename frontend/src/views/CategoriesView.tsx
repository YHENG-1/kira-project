import { Change, monthName, TrendChart, useTrend } from "../components/TrendChart";
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bank,
  BankNote01,
  BarChart10,
  Briefcase01,
  Building07,
  Car01,
  Certificate01,
  ChevronDown,
  ChevronRight,
  Clock,
  CoinsHand,
  CoinsStacked01,
  CreditCard01,
  Cube01,
  CurrencyDollarCircle,
  GitBranch01,
  DotsVertical,
  Download01,
  File06,
  FileLock03,
  FilterFunnel01,
  Gift01,
  Globe01,
  GraduationHat01,
  Heart,
  InfoCircle,
  Lightbulb02,
  Link01,
  Monitor01,
  Package,
  Pencil01,
  Percent03,
  PieChart01,
  Plane,
  Plus,
  Receipt,
  Scales02,
  SearchMd,
  SearchSm,
  Server01,
  Shield01,
  ShoppingBag02,
  Tag01,
  Tag02,
  Tag03,
  Tool01,
  Users01,
  Wallet02,
  Wallet04,
  XClose,
  Zap,
  ReceiptCheck,
  PieChart02,
  ShoppingBag01,
  Certificate02,
  BankNote02,
  Wallet03,
  AlertTriangle,
  FilePlus02,
  Minus,
  RefreshCcw01,
  SlashCircle01,
  Upload01,
} from "@untitled-ui/icons-react";
import { KiraCheckbox } from "../components/KiraUI";
// Icons Kira' category manager also uses (all in the free Untitled UI set), and close stand-ins for its own.
import {
  Archive,
  Award03,
  BankNote03,
  Briefcase02,
  Brush01,
  Bus,
  Calculator,
  Calendar,
  CalendarHeart01,
  Camera01,
  CameraLens,
  Cloud01,
  CodeSnippet02,
  CoinsStacked03,
  CreditCard02,
  CreditCardCheck,
  CurrencyDollar,
  Dataflow04,
  Diamond01,
  Gift02,
  Glasses02,
  Globe02,
  HeartHand,
  Home03,
  Hourglass01,
  Lightbulb05,
  Microscope,
  MusicNote01,
  PackageCheck,
  Paperclip,
  Percent02,
  Phone,
  Printer,
  RefreshCw04,
  Sale03,
  Scissors02,
  ShieldTick,
  Stars01,
  Stand,
  SwitchHorizontal01,
  SwitchVertical01,
  Translate01,
  TrendDown01,
  TrendUp01,
  UploadCloud01,
  Users02,
  Wallet05,
  PieChart03,
  HelpCircle,
  Laptop01,
  User01,
  Announcement02,
  CoinsSwap01,
  CreditCardDown,
  Mail01,
  Tv03,
} from "@untitled-ui/icons-react";
import { api, fmtCurrency } from "../api";
import {
  activateCategorySuggestion,
  categoriesMonthly,
  createCategory,
  listCategories,
  listCategoryGroups,
  listCategorySubtypes,
  listCategorySuggestions,
  updateCategory,
  updateCategoryGroup,
} from "../graphql/categories";
import {
  categoryManagerMolecule,
  CategoryState,
  CategoryStatusFilter,
  useAtomStore,
  useDetailsView,
  useMolecule,
} from "../core";
import {
  KIRA_ICON_CHOICES,
  KIRA_ICON_SEARCH_TERMS,
  KIRA_PICKER_ICONS,
  SvgAnnouncement04,
  SvgAward03,
  SvgBagDollar01,
  SvgBank,
  SvgBuilding07,
  SvgCalendarDollar01,
  SvgCertificate01,
  SvgClockDollar,
  SvgCoinsHand,
  SvgCoinsHand02,
  SvgCoinsHeart01,
  SvgCoinsPlus01,
  SvgCoinsStacked03,
  SvgCouch,
  SvgCreditCard02,
  SvgCreditCardCheck,
  SvgCreditCardScissors,
  SvgCurrentAssets,
  SvgCurrentLiabilities,
  SvgDataflow04,
  SvgDollarHand,
  SvgDollarTransaction,
  SvgElectrical01,
  SvgEnvelopeDollar01,
  SvgFile02,
  SvgFilterFunnel02,
  SvgFilterFunnel02Solid,
  SvgGeneral,
  SvgGround,
  SvgHandShakeDollar01,
  SvgIou,
  SvgLaptopCloud01,
  SvgLightbulb05,
  SvgMoneyBag,
  SvgMoneyBagAlert,
  SvgOther,
  SvgOtherIncome,
  SvgPackageCheck,
  SvgPaperclip,
  SvgPercent02,
  SvgPieChart05,
  SvgPlane,
  SvgPreferredStock,
  SvgProductCosts,
  SvgQuestionTransaction,
  SvgRefreshCw04,
  SvgRevenue,
  SvgSale03,
  SvgScissors02,
  SvgSwitchHorizontal01,
  SvgSwitchVertical01,
  SvgTagDollar,
  SvgTags,
  SvgTransaction,
  SvgTrendDown01,
  SvgTrendUp01,
  SvgUploadCloud01,
  SvgUserCoins01,
  SvgUserDollar,
  SvgWallet02,
} from "../components/CategoryIcons";
import { KiraMark } from "../components/KiraMark";
import "../categories.css";
import { uploadToVault } from "../graphql/statements";

export type Svg = (props: React.SVGProps<SVGSVGElement>) => React.JSX.Element;

/** What can be changed about one of the eight top-level groups. */
export interface GroupSettings {
  key: GroupKey;
  name: string;
  code: string;
  icon: string;
  description: string;
}

/** Every category comes from Kira itself; it's the only connection a category can have. */
export const CONNECTION_NAME = "Kira";

export interface CategoryAccount {
  id: number;
  code: string;
  name: string;
  type: string;
  subtype: string;
  description: string;
  is_system?: boolean;
  parent_id?: number | null;
  active?: boolean;
  icon?: string;
  /** The detailed subtype inside its group, from /api/category-subtypes. */
  detail?: string;
  balance?: number;
  line_count?: number;
  feed_count?: number;
}

export type GroupKey =
  | "asset"
  | "liability"
  | "equity"
  | "revenue"
  | "cogs"
  | "opex"
  | "other_income"
  | "other_expense";

type Status = "active" | "deactivated" | "inactive";

export interface GroupInfo {
  key: GroupKey;
  name: string;
  tile: string;
  type: string;
  subtypes: string[];
  color: string;
  /** On the Filter by Type tiles and filter chips. */
  Icon: Svg;
  /** On the group's own row, its details and its categories' default. */
  RowIcon: Svg;
  blurb: string;
}

/** The eight kinds of category, in the order the list shows them. */
export const GROUPS: GroupInfo[] = [
  // Icons match Kira' Category Manager tile and row icons 1:1.
  { key: "asset", name: "Assets", tile: "Asset", type: "asset", subtypes: ["bank", "ar", "current", "fixed", "other"], color: "#2C9D80", Icon: SvgCurrentAssets, RowIcon: SvgWallet02, blurb: "What the company owns: cash, money owed to it, and equipment." },
  { key: "liability", name: "Liabilities", tile: "Liability", type: "liability", subtypes: ["credit_card", "ap", "current", "long_term"], color: "#F9A455", Icon: SvgCurrentLiabilities, RowIcon: SvgIou, blurb: "What the company owes: card balances, unpaid bills, and loans." },
  { key: "equity", name: "Equity", tile: "Equity", type: "equity", subtypes: ["stock", "retained", "other"], color: "#7B82D0", Icon: SvgPreferredStock, RowIcon: SvgCertificate01, blurb: "Money put in by owners and investors, plus the profit kept." },
  { key: "revenue", name: "Revenue", tile: "Revenue", type: "revenue", subtypes: ["operating"], color: "#33BDD0", Icon: SvgRevenue, RowIcon: SvgTagDollar, blurb: "Income from what the company sells." },
  { key: "cogs", name: "Cost of Revenue", tile: "Cost of Revenue", type: "expense", subtypes: ["cogs"], color: "#9D498F", Icon: SvgProductCosts, RowIcon: SvgBagDollar01, blurb: "Costs that grow with each sale, like hosting and payment fees." },
  { key: "opex", name: "Operating Expenses", tile: "Operating Expenses", type: "expense", subtypes: ["opex"], color: "#FA8072", Icon: SvgGeneral, RowIcon: SvgDollarTransaction, blurb: "The everyday costs of running the company." },
  { key: "other_income", name: "Other Income", tile: "Other Income", type: "revenue", subtypes: ["other"], color: "#1E91A1", Icon: SvgOtherIncome, RowIcon: SvgPieChart05, blurb: "Income from outside the main business, such as interest." },
  { key: "other_expense", name: "Other Expenses", tile: "Other Expenses", type: "expense", subtypes: ["other"], color: "#DA576E", Icon: SvgGround, RowIcon: SvgDollarTransaction, blurb: "Costs outside the main business, such as one-off losses." },
];
export const GROUP: Record<GroupKey, GroupInfo> = Object.fromEntries(GROUPS.map((g) => [g.key, g])) as Record<GroupKey, GroupInfo>;
/** The Filter by Type grid reads across in this order. */
const TILE_ORDER: GroupKey[] = ["asset", "revenue", "other_income", "liability", "opex", "other_expense", "equity", "cogs"];
export const BLUE = "#2490CE";

/** The eight groups with their saved number, icon and description, falling back to Kira's defaults. */
export function useGroupSettings(refreshKey: unknown): [Record<GroupKey, GroupSettings>, () => void] {
  const fallback = useMemo(
    () =>
      Object.fromEntries(
        GROUPS.map((g) => [g.key, { key: g.key, name: g.name, code: "", icon: "", description: g.blurb }])
      ) as Record<GroupKey, GroupSettings>,
    []
  );
  const [saved, setSaved] = useState<Record<GroupKey, GroupSettings> | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let live = true;
    listCategoryGroups()
      .then((rows: GroupSettings[]) => {
        if (live) setSaved({ ...fallback, ...Object.fromEntries(rows.map((r) => [r.key, r])) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [refreshKey, nonce, fallback]);
  return [saved || fallback, () => setNonce((n) => n + 1)];
}

export function groupGlyph(key: GroupKey, settings?: GroupSettings): Svg {
  return (settings?.icon && ICONS[settings.icon]) || GROUP[key].RowIcon;
}

const SUBTYPE_LABELS: Record<string, string> = {
  "asset:bank": "Bank Accounts",
  "asset:ar": "Accounts Receivable",
  "asset:current": "Other Current Assets",
  "asset:fixed": "Fixed Assets",
  "asset:other": "Other Assets",
  "liability:credit_card": "Credit Cards",
  "liability:ap": "Accounts Payable",
  "liability:current": "Other Current Liabilities",
  "liability:long_term": "Long-Term Liabilities",
  "equity:stock": "Stock",
  "equity:retained": "Retained Earnings",
  "equity:other": "Other Equity",
  "revenue:operating": "Operating Revenue",
  "revenue:other": "Other Income",
  "revenue:suspense": "Uncategorized Income",
  "expense:cogs": "Cost of Revenue",
  "expense:opex": "Operating Expenses",
  "expense:other": "Other Expenses",
  "expense:suspense": "Uncategorized Expenses",
};
export const SUBTYPE_ICONS: Record<string, Svg> = {
  bank: SvgBank,
  ar: SvgCoinsHand,
  current: SvgCoinsStacked03,
  fixed: SvgCouch,
  other: SvgWallet02,
  credit_card: SvgCreditCard02,
  ap: SvgCoinsHand02,
  long_term: SvgMoneyBag,
  stock: SvgCertificate01,
  retained: SvgEnvelopeDollar01,
  operating: SvgTagDollar,
  cogs: SvgBagDollar01,
  opex: SvgDollarTransaction,
  suspense: SvgQuestionTransaction,
};
/** A detailed subtype: one of the finer kinds of category offered in a group. */
export interface SubtypeDetail {
  key: string;
  label: string;
  group: GroupKey;
  type: string;
  subtype: string;
}
let subtypeCatalog: SubtypeDetail[] | null = null;
/** The detailed subtypes, loaded once and shared. */
export function useSubtypeCatalog(): SubtypeDetail[] {
  const [rows, setRows] = useState<SubtypeDetail[]>(subtypeCatalog || []);
  useEffect(() => {
    if (subtypeCatalog) return;
    listCategorySubtypes()
      .then((r: SubtypeDetail[]) => {
        subtypeCatalog = r;
        setRows(r);
      })
      .catch(() => undefined);
  }, []);
  return rows;
}
// An icon for each of the 61 detailed subtypes, matching Kira' Category Manager 1:1.
const DETAIL_ICONS: Record<string, Svg> = {
  accounts_receivable: SvgCoinsHand, accrued_revenue: SvgCoinsHand, asset_clearing: SvgSwitchHorizontal01, bank_accounts: SvgBank,
  fixed_assets: SvgCouch, goodwill: SvgCoinsHeart01, intangible_assets: SvgLightbulb05, inventory: SvgPackageCheck, investments: SvgTrendUp01,
  other_current_assets: SvgCoinsStacked03, other_long_term_assets: SvgWallet02, prepaid_expenses: SvgCalendarDollar01, shareholder_loans: SvgDollarHand,
  uncategorized_assets: SvgQuestionTransaction,
  accounts_payable: SvgCoinsHand02, accrued_expenses: SvgCalendarDollar01, convertible_notes: SvgCertificate01, credit_cards: SvgCreditCard02,
  deferred_revenue: SvgClockDollar, liability_clearing: SvgSwitchHorizontal01, long_term_debt: SvgMoneyBag,
  other_current_liabilities: SvgIou, other_long_term_liabilities: SvgIou, short_term_debt: SvgMoneyBag,
  additional_paid_in_capital: SvgCoinsPlus01, common_stock: SvgCertificate01, other_comprehensive_income: SvgSwitchVertical01,
  owners_equity: SvgUserCoins01, preferred_stock: SvgCertificate01, retained_earnings: SvgEnvelopeDollar01, safes: SvgCertificate01,
  treasury_stock: SvgCertificate01, uncategorized_equity: SvgQuestionTransaction,
  partner_revenue: SvgHandShakeDollar01, refunds_discounts: SvgSale03, sales_revenue: SvgTagDollar, subscription_revenue: SvgRefreshCw04,
  transaction_revenue: SvgTransaction, uncategorized_income: SvgQuestionTransaction,
  cost_of_goods: SvgBagDollar01, cost_of_labor: SvgUserDollar, hosting_fees: SvgUploadCloud01, other_cost_of_revenue: SvgBagDollar01,
  payment_processing_fees: SvgCreditCardScissors,
  bad_debt_expense: SvgMoneyBagAlert, business_applications_software: SvgLaptopCloud01, facilities: SvgBuilding07, general_operations: SvgDataflow04,
  payroll_expenses: SvgUserDollar, professional_fees: SvgAward03, sales_marketing: SvgAnnouncement04, supplies_materials: SvgPaperclip,
  travel_entertainment: SvgPlane, uncategorized_expenses: SvgQuestionTransaction,
  credit_card_rewards: SvgCreditCardCheck, interest_dividends: SvgPercent02, other_misc_income: SvgPieChart05,
  depreciation_amortization: SvgTrendDown01, interest_expense: SvgPercent02, other_misc_expenses: SvgDollarTransaction, taxes: SvgScissors02,
};
export function detailIcon(key: string | undefined, subtype: string): Svg {
  return (key && DETAIL_ICONS[key]) || SUBTYPE_ICONS[subtype] || Tag02;
}
export function detailLabel(catalog: SubtypeDetail[], key: string | undefined, type: string, subtype: string): string {
  return catalog.find((d) => d.key === key)?.label || subtypeLabel(type, subtype);
}
/** Picker options for the detailed subtypes of one group. */
export function detailOptions(catalog: SubtypeDetail[], group: GroupKey): PickOption[] {
  return catalog
    .filter((d) => d.group === group)
    .map((d) => {
      const Icon = detailIcon(d.key, d.subtype);
      return { value: d.key, label: d.label, icon: <Icon width={20} height={20} className="cm-pick-glyph" /> };
    });
}

export const subtypeLabel = (type: string, subtype: string) =>
  SUBTYPE_LABELS[`${type}:${subtype}`] || subtype.replace(/_/g, " ");

/** Icons a category can wear, stored by name. Includes legacy keys and all 104 Kira icons. */
export const ICONS: Record<string, Svg> = {
  Wallet02, CoinsStacked01, Bank, CreditCard01, BankNote01, Receipt, ShoppingBag02, Tag01,
  CurrencyDollarCircle, PieChart01, Certificate01, CoinsHand, Building07, Briefcase01, Users01, Plane,
  Car01, Globe01, Server01, Monitor01, Shield01, Lightbulb02, Package, Tool01,
  Percent03, Zap, Heart, Gift01, GraduationHat01, Cube01, Scales02, BarChart10,
  Archive, Award03, BankNote03, Briefcase02, Brush01, Bus, Calculator, Calendar, CalendarHeart01, Camera01, CameraLens, Cloud01, CodeSnippet02, CoinsStacked03, CreditCard02, CreditCardCheck, CurrencyDollar, Dataflow04, Diamond01, Gift02, Glasses02, Globe02, HeartHand, Home03, Hourglass01, Lightbulb05, Microscope, MusicNote01, PackageCheck, Paperclip, Percent02, Phone, Printer, RefreshCw04, Sale03, Scissors02, ShieldTick, Stars01, Stand, SwitchHorizontal01, SwitchVertical01, Translate01, TrendDown01, TrendUp01, UploadCloud01, Users02, Wallet05, PieChart03, HelpCircle, Laptop01, User01, Announcement02, CoinsSwap01, CreditCardDown, Mail01, Tv03, ShoppingBag01, BankNote02, Clock, AlertTriangle,
  ...KIRA_PICKER_ICONS,
  Other: SvgOther,
};
/**
 * What the icon picker offers: all 104 icons from Kira' Category Manager in Kira' exact order.
 */
export const ICON_CHOICES: string[] = KIRA_ICON_CHOICES;
const iconWords = (name: string) => name.replace(/\d+/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const iconSearchHaystack = (name: string) => `${iconWords(name)} ${KIRA_ICON_SEARCH_TERMS[name] || ""}`.toLowerCase();

const STATUS_OPTIONS: { key: Status; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "deactivated", label: "Deactivated" },
  { key: "inactive", label: "Inactive" },
];
const CONNECTION_OPTIONS = [{ key: "kira", label: CONNECTION_NAME }];
const ESSENTIAL_SUBTYPES = new Set(["bank", "credit_card", "ar", "ap", "suspense", "retained"]);

export function groupOf(a: { type: string; subtype: string }): GroupKey {
  if (a.type === "asset" || a.type === "liability" || a.type === "equity") return a.type;
  if (a.type === "revenue") return a.subtype === "other" ? "other_income" : "revenue";
  if (a.subtype === "cogs") return "cogs";
  if (a.subtype === "other") return "other_expense";
  return "opex";
}

export function glyphFor(a: CategoryAccount): Svg {
  if (a.icon && ICONS[a.icon]) return ICONS[a.icon];
  if (a.subtype === "bank") return SvgBank;
  if (a.subtype === "credit_card") return SvgCreditCard02;
  return GROUP[groupOf(a)].RowIcon;
}

/** A ready-made category that isn't switched on yet; the manager lists it as Inactive. */
export interface Suggestion {
  key: string;
  code: string;
  name: string;
  type: string;
  subtype: string;
  description: string;
  detail?: string;
}

interface TreeNode {
  key: string;
  group: GroupKey;
  acct?: CategoryAccount;
  suggestion?: Suggestion;
  parent?: TreeNode;
  children: TreeNode[];
}

/** Active: switched on. Deactivated: switched off. Inactive: ready-made but never switched on. */
function statusOf(n: TreeNode): Status {
  if (n.suggestion) return "inactive";
  if (n.acct && n.acct.active === false) return "deactivated";
  return "active";
}
/** Headers and icons of anything that isn't active. */
export const GREY = "#98A4BF";

/** Shared by New and Edit: the first free number after a parent, or after its kind's last one. */
export function suggestCode(accounts: CategoryAccount[], type: string, subtype: string, after = ""): string {
  const codes = new Set(accounts.map((a) => a.code));
  let start = after;
  if (!/^\d+$/.test(start)) {
    const same = accounts.filter((a) => a.type === type && a.subtype === subtype && /^\d+$/.test(a.code));
    const bases: Record<string, string> = { "revenue:other": "4900", "expense:cogs": "5000", "expense:other": "7000" };
    const typeBase: Record<string, string> = { asset: "1000", liability: "2000", equity: "3000", revenue: "4000", expense: "6000" };
    start = same.length
      ? String(Math.max(...same.map((a) => Number(a.code))))
      : bases[`${type}:${subtype}`] || typeBase[type] || "9000";
  }
  let n = Number(start) + 1;
  while (codes.has(String(n))) n += 1;
  return String(n);
}

// ---------------------------------------------------------------- CSV
export function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

// ---------------------------------------------------------------- Small pieces
export function TypeIcon({ color, Icon, size = 32, glyph = 20 }: { color: string; Icon: Svg; size?: number; glyph?: number }) {
  return (
    <span className="cm-icon" style={{ background: color, width: size, height: size, minWidth: size }}>
      <Icon width={glyph} height={glyph} />
    </span>
  );
}

export function useOutside(open: boolean, refs: React.RefObject<HTMLElement>[], close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!refs.some((r) => r.current?.contains(e.target as Node))) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

export interface PickOption {
  value: string;
  label: string;
  sub?: string;
  icon?: React.ReactNode;
  depth?: number;
  /** A heading row that groups the options under it; it can't be picked. */
  header?: boolean;
  /** A longer description, shown in italics under the option. */
  note?: string;
  /** Shown in place of `icon` on the closed picker once it's chosen (Kira' Parent Location shows a filled icon). */
  valueIcon?: React.ReactNode;
}

/** A select that opens a list of options with icons, like the rest of the page. */
export function Picker({
  value,
  options,
  placeholder,
  onChange,
  disabled,
  label,
  searchable,
  startOpen,
  onCreate,
  searchPlaceholder = "Search…",
}: {
  value: string;
  options: PickOption[];
  placeholder: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  label: string;
  /** Adds a search box at the top of the list. */
  searchable?: boolean;
  /** Opens the list as soon as it appears. */
  startOpen?: boolean;
  /** Lets a searched-for name that isn't in the list be added. */
  onCreate?: (name: string) => void;
  /** The search box's hint (Kira' "Find location…"). */
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(Boolean(startOpen));
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useOutside(open, [ref], () => setOpen(false));
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  const current = options.find((o) => o.value === value && !o.header);
  // Searching keeps a heading only while something under it still matches.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const out: PickOption[] = [];
    let heading: PickOption | null = null;
    for (const o of options) {
      if (o.header) {
        heading = o;
        continue;
      }
      // Names are searched; numbers also find codes, which sit on the second line.
      const hay = /^\d+$/.test(q) ? `${o.label} ${o.sub || ""}` : o.label;
      if (hay.toLowerCase().includes(q)) {
        if (heading) out.push(heading);
        heading = null;
        out.push(o);
      }
    }
    return out;
  }, [options, query]);
  const listRef = useRef<HTMLDivElement>(null);
  // Opening the list brings the current choice into view.
  useEffect(() => {
    if (!open) return;
    const chosen = listRef.current?.querySelector('[aria-selected="true"]') as HTMLElement | null;
    if (chosen && listRef.current) listRef.current.scrollTop = chosen.offsetTop - listRef.current.clientHeight / 2 + chosen.clientHeight / 2;
  }, [open]);
  const typed = query.trim();
  const picks = shown.filter((o) => !o.header);
  // A name already in the list is picked rather than added again.
  const canCreate = Boolean(onCreate && typed && !options.some((o) => !o.header && o.label.toLowerCase() === typed.toLowerCase()));
  function create() {
    if (!canCreate) return;
    setOpen(false);
    onCreate!(typed);
  }
  return (
    <div className="cm-picker" ref={ref}>
      <button
        type="button"
        className={`cm-input cm-picker-btn ${current?.sub || current?.valueIcon ? "tall" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        data-open={open || undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        {current ? (
          <span className="cm-pick-value">
            {current.valueIcon ?? current.icon}
            <span>
              <span className="cm-pick-label">{current.label}</span>
              {current.sub && <small>{current.sub}</small>}
            </span>
          </span>
        ) : (
          <span className="cm-placeholder">{placeholder}</span>
        )}
        <ChevronDown width={16} height={16} className="cm-pick-caret" />
      </button>
      {open && (
        <div className={`cm-pick-list ${searchable ? "searchable" : ""}`} role="listbox" aria-label={label} ref={listRef}>
          {searchable && (
            <div className="cm-pick-search">
              <SearchMd width={16} height={16} />
              <input
                autoFocus
                value={query}
                placeholder={searchPlaceholder}
                aria-label={`Search ${label}`}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setOpen(false);
                  } else if (e.key === "Enter") {
                    // Enter takes the first match; Shift+Enter, or Enter with no match, adds what was typed.
                    e.preventDefault();
                    if ((e.shiftKey || !picks.length) && canCreate) create();
                    else if (picks.length) {
                      onChange(picks[0].value);
                      setOpen(false);
                    }
                  }
                }}
              />
            </div>
          )}
          {searchable && shown.length === 0 && !canCreate && <div className="cm-pick-note">Nothing matches.</div>}
          {shown.map((o) =>
            o.header ? (
              <div className="cm-pick-head" role="presentation" key={o.value}>
                {o.icon}
                <span>
                  <span className="cm-pick-label">{o.label}</span>
                  {o.sub && <small>{o.sub}</small>}
                </span>
              </div>
            ) : (
            <button
              type="button"
              role="option"
              aria-selected={o.value === value}
              key={o.value}
              className="cm-pick-option"
              style={{ paddingLeft: 12 + (o.depth || 0) * 16 }}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
            >
              {o.icon}
              <span>
                <span className="cm-pick-label">{o.label}</span>
                {o.sub && <small>{o.sub}</small>}
                {o.note && <em className="cm-pick-desc">{o.note}</em>}
              </span>
            </button>
            )
          )}
          {canCreate && (
            <button type="button" className={`cm-pick-option cm-pick-add ${picks.length ? "after" : ""}`} onClick={create}>
              <span className="cm-pick-add-icon">
                <Plus width={16} height={16} />
              </span>
              <span>
                <span className="cm-pick-label">
                  Add <b>&ldquo;{typed}&rdquo;</b>
                </span>
                {picks.length > 0 && <small>Shift + Enter</small>}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function IconPicker({ value, fallback, onChange, disabled }: { value: string; fallback: Svg; onChange: (v: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useOutside(open, [ref], () => setOpen(false));
  useEffect(() => {
    if (!open) setFind("");
  }, [open]);
  // A saved icon from the older set still shows as chosen.
  const names = value && ICONS[value] && !ICON_CHOICES.includes(value) ? [value, ...ICON_CHOICES] : ICON_CHOICES;
  const q = find.trim().toLowerCase();
  const shownNames = q ? names.filter((n) => iconSearchHaystack(n).includes(q)) : names;
  const Current = (value && ICONS[value]) || fallback;
  return (
    <div className="cm-picker cm-icon-picker" ref={ref}>
      <button
        type="button"
        className="cm-input cm-icon-btn"
        aria-label="Choose an icon"
        aria-expanded={open}
        disabled={disabled}
        data-open={open || undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Current width={20} height={20} />
        {!disabled && <ChevronDown width={16} height={16} className="cm-pick-caret" />}
      </button>
      {open && (
        <div className="cm-icon-grid" role="listbox" aria-label="Icons">
          <input
            className="cm-icon-find"
            autoFocus
            value={find}
            placeholder="Find icon…"
            aria-label="Find icon"
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
          {shownNames.length === 0 && <span className="cm-icon-none">No icons match.</span>}
          {shownNames.map((name) => [name, ICONS[name]] as const).map(([name, Icon]) => (
            <button
              type="button"
              key={name}
              role="option"
              aria-selected={name === value}
              aria-label={iconWords(name)}
              title={iconWords(name)}
              className={name === value ? "selected" : ""}
              onClick={() => {
                onChange(name);
                setOpen(false);
              }}
            >
              <Icon width={20} height={20} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Bars({ values, color, label }: { values: { key: string; value: number }[]; color: string; label: string }) {
  const max = Math.max(0, ...values.map((v) => Math.abs(v.value)));
  const empty = max === 0;
  // Placeholder shapes keep the card from looking broken before there's anything to show.
  const ghost = [62, 66, 52, 46, 48, 47, 38, 38, 55, 66, 64, 35];
  return (
    <div className={`cm-bars ${empty ? "empty" : ""}`} role="img" aria-label={label}>
      {values.map((v, i) => {
        const pct = empty ? ghost[i % ghost.length] : Math.max(3, (Math.abs(v.value) / max) * 100);
        const last = i === values.length - 1;
        const [y, m] = v.key.split("-").map(Number);
        const month = new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short", year: "numeric" });
        return (
          <div
            key={v.key}
            // Tips near either end line up with that end so they never stick out of the card.
            className={`cm-bar-slot ${i < 3 ? "tip-start" : i >= values.length - 3 ? "tip-end" : ""}`}
            data-tip={empty ? undefined : `${month} · ${fmtCurrency(v.value)}`}
          >
            <div
              className="cm-bar"
              style={{
                height: `${pct}%`,
                background: last
                  ? `linear-gradient(180deg, ${color}, ${color}22)`
                  : "linear-gradient(180deg, rgba(50,73,127,.18), rgba(50,73,127,.04))",
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- The page
interface Props {
  accounts: CategoryAccount[];
  /** What's open on the right: "", "new", "<key>" or "<key>/edit". */
  sub: string;
  search: string;
  onRoute: (sub: string, search: string, replace?: boolean) => void;
  onBack: () => void;
  /** "Back to <page you came from>", as Kira labels it; "Back to Dashboard" when opened directly. */
  backLabel?: string;
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  onChanged: (message?: string) => Promise<void> | void;
  onError: (message: string) => void;
  /** View Category: the category's own page, by account id or group key. */
  onOpenPage: (key: string) => void;
  /** Kira's assistant is open over the page; Escape closes it rather than the page. */
  overlayOpen?: boolean;
  onCloseOverlay?: () => void;
}

type Mode = "list" | "view" | "edit" | "new";

/** Name, number, description and icon of any row: a group, a category or a ready-made one. */
function nodeInfo(n: TreeNode, gs: Record<GroupKey, GroupSettings>) {
  const g = GROUP[n.group];
  if (n.acct) return { name: n.acct.name, code: n.acct.code, description: n.acct.description || "", Glyph: glyphFor(n.acct) };
  if (n.suggestion) {
    const s = n.suggestion;
    return { name: s.name, code: s.code, description: s.description, Glyph: s.detail ? detailIcon(s.detail, s.subtype) : SUBTYPE_ICONS[s.subtype] || g.Icon };
  }
  return { name: g.name, code: gs[n.group].code, description: gs[n.group].description, Glyph: groupGlyph(n.group, gs[n.group]) };
}

/** The names above a row, from its top-level group down. */
function pathOf(n: TreeNode, gs: Record<GroupKey, GroupSettings>): string[] {
  const out: string[] = [];
  for (let p = n.parent; p; p = p.parent) out.unshift(nodeInfo(p, gs).name);
  return out;
}

function Crumbs({ path, color }: { path: string[]; color?: string }) {
  if (!path.length) return null;
  return (
    <div className="cm-crumbs">
      <span className="cm-crumb-first" style={color ? { color } : undefined}>
        {path[0]}
      </span>
      {path.slice(1).map((p, i) => (
        <React.Fragment key={i}>
          <ChevronRight width={12} height={12} />
          <span>{p}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

const isKiraConnected = (n: TreeNode) => Boolean(n.acct && ESSENTIAL_SUBTYPES.has(n.acct.subtype));

export function CategoriesView({
  accounts: appAccounts,
  sub,
  search,
  onRoute,
  onBack,
  backLabel = "Back to Dashboard",
  onHome,
  onChanged,
  onError,
  onOpenPage,
  overlayOpen,
  onCloseOverlay,
}: Props) {
  // The app loads categories along with slower data, so the page fetches its own
  // and switches to the app's copy whenever that refreshes.
  const [ownAccounts, setOwnAccounts] = useState<CategoryAccount[] | null>(null);
  useEffect(() => {
    let live = true;
    listCategories()
      .then((a) => live && setOwnAccounts(a))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (appAccounts.length) setOwnAccounts(null);
  }, [appAccounts]);
  const accounts = ownAccounts || appAccounts;
  const [groupSettings, reloadGroups] = useGroupSettings(appAccounts);

  // Ready-made categories that aren't switched on yet.
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  useEffect(() => {
    let live = true;
    listCategorySuggestions()
      .then((s) => live && setSuggestions(s))
      .catch(() => live && setSuggestions([]));
    return () => {
      live = false;
    };
  }, [accounts]);

  const params = useMemo(() => new URLSearchParams(search), [search]);
  const types = useMemo(
    () => new Set((params.get("types") || "").split(",").filter((t): t is GroupKey => t in GROUP)),
    [params]
  );
  const statusParam = params.get("status");
  const statuses = useMemo(() => {
    if (statusParam === "all") return new Set<Status>();
    if (!statusParam) return new Set<Status>(["active"]);
    return new Set(
      statusParam.split(",").filter((s): s is Status => s === "active" || s === "deactivated" || s === "inactive")
    );
  }, [statusParam]);
  const q = (params.get("q") || "").trim();

  const [draft, setDraft] = useState("");
  const [subtypes, setSubtypes] = useState<Set<string>>(new Set());
  const [connections, setConnections] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterSection, setFilterSection] = useState<"status" | "type" | "subtype" | "connection" | null>(null);
  const [newMenu, setNewMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [monthly, setMonthly] = useState<{ keys: string[]; values: Record<string, number[]> } | null>(null);
  const [activating, setActivating] = useState(false);

  const filterRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  useOutside(filtersOpen, [filterRef], () => setFiltersOpen(false));
  useOutside(newMenu, [newRef], () => setNewMenu(false));
  useOutside(moreMenu, [moreRef], () => setMoreMenu(false));

  useEffect(() => {
    let live = true;
    categoriesMonthly(12)
      .then((m) => live && setMonthly(m))
      .catch(() => live && setMonthly(null));
    return () => {
      live = false;
    };
  }, [accounts]);

  // ---------------------------------------------------------------- the tree
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const { roots, nodes } = useMemo(() => {
    const nodes = new Map<string, TreeNode>();
    const roots = GROUPS.map((g) => {
      const n: TreeNode = { key: g.key, group: g.key, children: [] };
      nodes.set(n.key, n);
      return n;
    });
    for (const a of accounts) {
      nodes.set(String(a.id), { key: String(a.id), group: groupOf(a), acct: a, children: [] });
    }
    for (const a of accounts) {
      const n = nodes.get(String(a.id))!;
      const parent = (a.parent_id && nodes.get(String(a.parent_id))) || nodes.get(n.group)!;
      n.parent = parent;
      parent.children.push(n);
    }
    for (const s of suggestions || []) {
      const group = groupOf(s);
      const n: TreeNode = { key: `s_${s.key}`, group, suggestion: s, children: [], parent: nodes.get(group) };
      nodes.set(n.key, n);
      n.parent!.children.push(n);
    }
    const codeOf = (n: TreeNode) => n.acct?.code || n.suggestion?.code || "";
    nodes.forEach((n) => n.children.sort((x, y) => codeOf(x).localeCompare(codeOf(y), undefined, { numeric: true })));
    return { roots, nodes };
  }, [accounts, suggestions]);

  // ---------------------------------------------------------------- what's open on the right
  const editMatch = /^(\d+|[a-z_]+)\/edit$/.exec(sub);
  const mode: Mode = sub === "new" ? "new" : editMatch ? "edit" : sub ? "view" : "list";
  const selectedKey = editMatch ? editMatch[1] : mode === "view" ? sub : null;
  const selected = selectedKey ? nodes.get(selectedKey) || null : null;
  const selectedStatus = selected ? statusOf(selected) : "active";

  // A link to a category that no longer exists falls back to the list.
  useEffect(() => {
    if ((mode === "view" || mode === "edit") && accounts.length && suggestions && !selected) onRoute("", search, true);
    // Only active categories can be edited.
    else if (mode === "edit" && selected && selectedStatus !== "active") onRoute(selected.key, search, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selected, selectedStatus, accounts.length, suggestions]);

  // Opening a category unfolds the rows above it so it can be seen.
  useEffect(() => {
    if (!selected) return;
    const keys: string[] = [];
    for (let p = selected.parent; p; p = p.parent) keys.push(p.key);
    if (keys.length) {
      setExpanded((s) => new Set([...s, ...keys]));
      setCollapsed((s) => new Set([...s].filter((k) => !keys.includes(k))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, Boolean(selected)]);

  const accent = !selected || mode === "new" ? BLUE : selectedStatus !== "active" ? GREY : GROUP[selected.group].color;

  // Synchronize Category Manager state with Kira' categoryManagerMolecule & DetailsViewContext
  const kiraMolecule = useMolecule(categoryManagerMolecule);
  const atomStore = useAtomStore();
  const { openDetail } = useDetailsView();
  useEffect(() => {
    const hierarchyNodes = accounts.map((a) => {
      const entity = {
        id: String(a.id),
        name: a.name,
        code: a.code,
        displayNumber: a.code,
        displayKey: a.icon || "",
        type: a.type as any,
        subtype: a.subtype as any,
        detail: a.detail || "",
        group: groupOf(a),
        icon: a.icon || "",
        description: a.description || "",
        parentCategoryId: a.parent_id ? String(a.parent_id) : null,
        active: a.active !== false,
        categoryState:
          a.active === false
            ? CategoryState.CategoryDisabled
            : CategoryState.CategoryActive,
      };
      return {
        dimension: entity,
        category: entity,
        count: a.line_count || 0,
      };
    });
    atomStore.set(kiraMolecule.categoriesAtom, hierarchyNodes);
    atomStore.set(kiraMolecule.allCategoriesIncludingInactiveAtom, hierarchyNodes);
    atomStore.set(kiraMolecule.filterTextAtom, q);
    atomStore.set(kiraMolecule.filterCategoryTypeAtom, new Set([...types]));
    atomStore.set(kiraMolecule.filterCategorySubtypeAtom, new Set([...subtypes]));
    atomStore.set(kiraMolecule.collapsedCategoryIdsAtom, new Set([...collapsed]));
    const mappedStatuses = new Set<string>();
    if (statuses.has("active")) mappedStatuses.add(CategoryStatusFilter.Active);
    if (statuses.has("deactivated")) mappedStatuses.add(CategoryStatusFilter.Deactivated);
    if (statuses.has("inactive")) mappedStatuses.add(CategoryStatusFilter.Inactive);
    atomStore.set(kiraMolecule.filterCategoryStatusAtom, mappedStatuses);
    if (selected?.acct) {
      const a = selected.acct;
      atomStore.set(kiraMolecule.activeCategoryAtom, {
        id: String(a.id),
        name: a.name,
        code: a.code,
        displayNumber: a.code,
        displayKey: a.icon || "",
        type: a.type as any,
        subtype: a.subtype as any,
        detail: a.detail || "",
        group: selected.group,
        icon: a.icon || "",
        description: a.description || "",
        parentCategoryId: a.parent_id ? String(a.parent_id) : null,
        active: a.active !== false,
        categoryState:
          a.active === false
            ? CategoryState.CategoryDisabled
            : CategoryState.CategoryActive,
      });
      openDetail({
        kind: "Category",
        id: String(a.id),
        label: a.name,
      });
    } else {
      atomStore.set(kiraMolecule.activeCategoryAtom, undefined);
    }
  }, [accounts, q, types, subtypes, collapsed, statuses, selected, atomStore, kiraMolecule, openDetail]);

  // ---------------------------------------------------------------- filters
  const defaultStatus = statuses.size === 1 && statuses.has("active");
  // A search, or any status besides the usual Active, lists matches flat with where they sit.
  const flat = Boolean(q) || !defaultStatus;
  const narrowing = Boolean(types.size || subtypes.size || connections.size);
  const qLower = q.toLowerCase();

  const selfMatch = (n: TreeNode): boolean => {
    if (types.size && !types.has(n.group)) return false;
    if (statuses.size && !statuses.has(statusOf(n))) return false;
    const kind = n.acct
      ? n.acct.detail || `${n.acct.type}:${n.acct.subtype}`
      : n.suggestion
      ? n.suggestion.detail || `${n.suggestion.type}:${n.suggestion.subtype}`
      : "";
    if (subtypes.size && !subtypes.has(kind)) return false;
    if (connections.size && !(connections.has("kira") && isKiraConnected(n))) return false;
    if (qLower) {
      const info = nodeInfo(n, groupSettings);
      if (![info.name, info.code, info.description].some((t) => t.toLowerCase().includes(qLower))) return false;
    }
    return true;
  };
  const visible = new Map<string, boolean>();
  const isVisible = (n: TreeNode): boolean => {
    if (visible.has(n.key)) return visible.get(n.key)!;
    const kids = n.children.map(isVisible).some(Boolean);
    const v = selfMatch(n) || kids;
    visible.set(n.key, v);
    return v;
  };
  roots.forEach(isVisible);

  // Kira opens the category manager with every parent expanded; a row stays open until it's collapsed.
  const isOpen = (n: TreeNode) => !collapsed.has(n.key);
  const toggle = (n: TreeNode) => {
    const open = isOpen(n);
    setExpanded((s) => {
      const next = new Set(s);
      if (open) next.delete(n.key);
      else next.add(n.key);
      return next;
    });
    setCollapsed((s) => {
      const next = new Set(s);
      if (open) next.add(n.key);
      else next.delete(n.key);
      return next;
    });
  };

  const rows: { node: TreeNode; depth: number }[] = [];
  if (flat) {
    const walkAll = (n: TreeNode) => {
      if (selfMatch(n)) rows.push({ node: n, depth: 0 });
      n.children.forEach(walkAll);
    };
    roots.forEach(walkAll);
  } else {
    const walk = (n: TreeNode, depth: number) => {
      if (!visible.get(n.key)) return;
      rows.push({ node: n, depth });
      if (isOpen(n)) n.children.forEach((c) => walk(c, depth + 1));
    };
    roots.forEach((r) => walk(r, 0));
  }

  // The list scrolls to the open category once its row is showing.
  const selectedShown = Boolean(selectedKey && rows.some((r) => r.node.key === selectedKey));
  useEffect(() => {
    if (!selectedShown) return;
    const id = requestAnimationFrame(() =>
      document.querySelector(".cm-row[data-highlighted]")?.scrollIntoView({ block: "nearest" })
    );
    return () => cancelAnimationFrame(id);
  }, [selectedKey, selectedShown]);

  const catalog = useSubtypeCatalog();
  const presentSubtypes = useMemo(() => {
    const seen = new Map<string, { type: string; subtype: string; detail?: string; label: string }>();
    for (const a of [...accounts, ...(suggestions || [])]) {
      const k = a.detail || `${a.type}:${a.subtype}`;
      seen.set(k, { type: a.type, subtype: a.subtype, detail: a.detail, label: detailLabel(catalog, a.detail, a.type, a.subtype) });
    }
    return [...seen.entries()].sort((x, y) => x[1].label.localeCompare(y[1].label));
  }, [accounts, suggestions, catalog]);

  function updateParams(change: (p: URLSearchParams) => void, replace = true, nextSub = sub) {
    const p = new URLSearchParams(search);
    change(p);
    onRoute(nextSub, p.toString(), replace);
  }
  const putStatuses = (p: URLSearchParams, next: Set<Status>) => {
    const st = next.size === 0 ? "all" : [...next].join(",");
    if (st === "active") p.delete("status");
    else p.set("status", st);
  };
  const toggleStatus = (s: Status) => {
    const next = new Set(statuses);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    updateParams((p) => putStatuses(p, next));
  };
  const toggleType = (g: GroupKey, only = false) => {
    let next: Set<GroupKey>;
    if (only) next = types.size === 1 && types.has(g) ? new Set() : new Set([g]);
    else {
      next = new Set(types);
      if (next.has(g)) next.delete(g);
      else next.add(g);
    }
    updateParams((p) => (next.size ? p.set("types", [...next].join(",")) : p.delete("types")));
  };
  const toggleIn = (set: Set<string>, setter: (s: Set<string>) => void, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  };
  // As on Kira, the search applies when Enter is pressed and then sits in the bar as a chip.
  const commitSearch = () => {
    const v = draft.trim();
    if (!v) return;
    setDraft("");
    updateParams((p) => p.set("q", v));
  };
  const clearAll = () => {
    setDraft("");
    setSubtypes(new Set());
    setConnections(new Set());
    updateParams((p) => {
      p.delete("types");
      p.delete("q");
      p.set("status", "all");
    });
  };
  const resetFilters = () => {
    setDraft("");
    setSubtypes(new Set());
    setConnections(new Set());
    updateParams((p) => {
      p.delete("types");
      p.delete("q");
      p.delete("status");
    });
  };
  const anyFilter = statuses.size > 0 || types.size > 0 || subtypes.size > 0 || connections.size > 0 || Boolean(q);

  const chips: { key: string; label: string; icon: React.ReactNode; remove: () => void }[] = [
    ...STATUS_OPTIONS.filter((s) => statuses.has(s.key)).map((s) => ({
      key: `status-${s.key}`,
      label: s.label,
      icon: <span className={`cm-dot ${s.key}`} />,
      remove: () => toggleStatus(s.key),
    })),
    ...GROUPS.filter((g) => types.has(g.key)).map((g) => ({
      key: `type-${g.key}`,
      label: g.tile,
      icon: <g.Icon width={16} height={16} />,
      remove: () => toggleType(g.key),
    })),
    ...presentSubtypes
      .filter(([k]) => subtypes.has(k))
      .map(([k, v]) => {
        const SubIcon = detailIcon(v.detail, v.subtype);
        return {
          key: `sub-${k}`,
          label: v.label,
          icon: <SubIcon width={16} height={16} />,
          remove: () => toggleIn(subtypes, setSubtypes, k),
        };
      }),
    ...CONNECTION_OPTIONS.filter((c) => connections.has(c.key)).map((c) => ({
      key: `conn-${c.key}`,
      label: c.label,
      icon: <KiraMark size={16} />,
      remove: () => toggleIn(connections, setConnections, c.key),
    })),
    ...(q
      ? [{ key: "q", label: q, icon: <SearchSm width={16} height={16} />, remove: () => updateParams((p) => p.delete("q")) }]
      : []),
  ];

  // ---------------------------------------------------------------- navigation inside the page
  const filterSearch = () => {
    const p = new URLSearchParams(search);
    p.delete("parent");
    return p.toString();
  };
  const openNode = (n: TreeNode) => onRoute(n.key, filterSearch());
  const openEdit = (n: TreeNode) => onRoute(`${n.key}/edit`, filterSearch());
  const openNew = (parentKey?: string) => {
    const p = new URLSearchParams(filterSearch());
    if (parentKey) p.set("parent", parentKey);
    onRoute("new", p.toString());
  };
  const closeSide = () => onRoute("", filterSearch());

  async function activateNode(n: TreeNode) {
    setActivating(true);
    try {
      if (n.suggestion) {
        const a: CategoryAccount = await activateCategorySuggestion(n.suggestion.key);
        await onChanged(`Activated ${a.name}`);
        onRoute(String(a.id), filterSearch(), true);
      } else if (n.acct) {
        await updateCategory(n.acct.id, { active: true });
        await onChanged(`Activated ${n.acct.name}`);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't activate the category.");
    } finally {
      setActivating(false);
    }
  }

  // As on Kira, Escape leaves the page for the dashboard whatever is open on it.
  // Only Kira's own assistant and the page's dialogs, which sit over it, close first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (overlayOpen) {
        onCloseOverlay?.();
        return;
      }
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------------------------------------------------------- CSV, in the same columns Import reads
  function buildCsv(): string {
    const lines: string[][] = [IMPORT_FIELDS.map((f) => f.label as string)];
    const add = (n: TreeNode) => {
      if (n.suggestion) return;
      const info = nodeInfo(n, groupSettings);
      const parent = n.parent ? nodeInfo(n.parent, groupSettings) : null;
      const st = statusOf(n);
      lines.push([
        info.name,
        info.code,
        parent?.name || "",
        parent?.code || "",
        GROUP[n.group].name,
        st[0].toUpperCase() + st.slice(1),
        info.description,
      ]);
      n.children.forEach(add);
    };
    roots.forEach(add);
    return lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  const csvName = () => `Categories ${new Date().toISOString().slice(0, 10)}.csv`;
  function downloadCsv() {
    setMoreMenu(false);
    const url = URL.createObjectURL(new Blob([buildCsv()], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = csvName();
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportToVault() {
    setMoreMenu(false);
    try {
      await uploadToVault({ filename: csvName(), file_base64: toBase64(buildCsv()) });
      await onChanged(`Saved ${csvName()} to the Vault`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save the CSV to the Vault.");
    }
  }

  // ---------------------------------------------------------------- render
  const sideTitle = mode === "edit" ? "Edit Category" : mode === "new" ? "New Category" : "Filter by Type";

  return (
    <div className="cm-page" style={{ ["--cm-accent" as string]: accent }}>
      <header className="cm-topbar">
        <div className="cm-topbar-inner">
          <div className={pairClass(backLabel, onHome)}>
            <button type="button" className="cm-back" onClick={onBack}>
              <ArrowLeft width={20} height={20} /> {backLabel}
            </button>
            <HomeButton backLabel={backLabel} onHome={onHome} />
          </div>
          <div className="cm-top-actions">
            <div className="cm-split" ref={newRef}>
              <button type="button" className="cm-split-main" onClick={() => openNew()}>
                <Plus width={20} height={20} /> New Category
              </button>
              <button
                type="button"
                className="cm-split-caret"
                aria-label="More ways to add categories"
                aria-expanded={newMenu}
                onClick={() => setNewMenu((v) => !v)}
              >
                <ChevronDown width={20} height={20} className={newMenu ? "flip" : ""} />
              </button>
              {newMenu && (
                <div className="cm-menu cm-menu-new" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setNewMenu(false);
                      setImportOpen(true);
                    }}
                  >
                    <SvgTags width={20} height={20} /> Import Categories…
                  </button>
                </div>
              )}
            </div>
            <div className="cm-more" ref={moreRef}>
              <button
                type="button"
                className="cm-kebab"
                aria-label="More options"
                aria-expanded={moreMenu}
                onClick={() => setMoreMenu((v) => !v)}
              >
                <DotsVertical width={20} height={20} />
              </button>
              {moreMenu && (
                <div className="cm-menu cm-menu-more" role="menu">
                  <button type="button" role="menuitem" onClick={downloadCsv}>
                    <Download01 width={20} height={20} /> Download CSV
                  </button>
                  <button type="button" role="menuitem" onClick={exportToVault}>
                    <FileLock03 width={20} height={20} /> Export CSV to Vault
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="cm-grid">
        <section className="cm-list" aria-label="Categories">
          <div className="cm-list-head">
            <SvgTags width={24} height={24} />
            <h1>Categories</h1>
          </div>

          <div className="cm-filterbar">
            <div className="cm-filter-wrap" ref={filterRef}>
              <button
                type="button"
                className="cm-funnel"
                data-solid={anyFilter || undefined}
                aria-label="Filters"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                {anyFilter ? <SvgFilterFunnel02Solid width={20} height={20} /> : <SvgFilterFunnel02 width={20} height={20} />}
              </button>
              {filtersOpen && (
                <div className="cm-filters" role="dialog" aria-label="Filters">
                  <div className="cm-filters-head">
                    <b>Filters</b>
                    <button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)}>
                      <XClose width={20} height={20} />
                    </button>
                  </div>
                  <div className="cm-filters-body">
                    {(
                      [
                        { key: "status", label: "Status", Icon: Clock, count: statuses.size },
                        { key: "type", label: "Type", Icon: Tag01, count: types.size },
                        { key: "subtype", label: "Subtype", Icon: SvgTags, count: subtypes.size },
                        { key: "connection", label: "Connection", Icon: SvgElectrical01, count: connections.size },
                      ] as const
                    ).map((s) => (
                      <div key={s.key} className="cm-filter-section">
                        <button
                          type="button"
                          className="cm-filter-title"
                          aria-expanded={filterSection === s.key}
                          onClick={() => setFilterSection((v) => (v === s.key ? null : s.key))}
                        >
                          <s.Icon width={20} height={20} />
                          <span>{s.label}</span>
                          {s.count > 0 && <span className="cm-count">{s.count}</span>}
                        </button>
                        {filterSection === s.key && (
                          <div className="cm-filter-options">
                            {s.key === "status" &&
                              STATUS_OPTIONS.map((o) => (
                                <label key={o.key} className="cm-check">
                                  <span className={`cm-dot ${o.key}`} />
                                  <span className="cm-check-label">
                                    {o.label}
                                    {o.key === "inactive" && (
                                      <span className="cm-info" data-tip="Ready-made categories you can switch on" tabIndex={0} aria-label="About inactive categories">
                                        <InfoCircle width={14} height={14} />
                                      </span>
                                    )}
                                  </span>
                                  <KiraCheckbox checked={statuses.has(o.key)} aria-label={o.label} onChange={() => toggleStatus(o.key)} />
                                </label>
                              ))}
                            {s.key === "type" &&
                              GROUPS.map((g) => (
                                <label key={g.key} className="cm-check">
                                  <TypeIcon color={g.color} Icon={g.Icon} size={20} glyph={14} />
                                  <span className="cm-check-label">{g.name}</span>
                                  <KiraCheckbox checked={types.has(g.key)} aria-label={g.name} onChange={() => toggleType(g.key)} />
                                </label>
                              ))}
                            {s.key === "subtype" &&
                              presentSubtypes.map(([k, v]) => {
                                const Icon = detailIcon(v.detail, v.subtype);
                                return (
                                  <label key={k} className="cm-check">
                                    <TypeIcon color={GROUP[groupOf(v)].color} Icon={Icon} size={20} glyph={14} />
                                    <span className="cm-check-label">{v.label}</span>
                                    <KiraCheckbox checked={subtypes.has(k)} aria-label={v.label} onChange={() => toggleIn(subtypes, setSubtypes, k)} />
                                  </label>
                                );
                              })}
                            {s.key === "connection" &&
                              CONNECTION_OPTIONS.map((o) => (
                                <label key={o.key} className="cm-check">
                                  <span className="cm-check-icon"><KiraMark size={18} /></span>
                                  <span className="cm-check-label">{o.label}</span>
                                  <KiraCheckbox checked={connections.has(o.key)} aria-label={o.label} onChange={() => toggleIn(connections, setConnections, o.key)} />
                                </label>
                              ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="cm-search">
              <div className="cm-chips">
                {chips.length === 0 && <SearchSm width={20} height={20} className="cm-search-icon" />}
                {chips.map((c) => (
                  <span key={c.key} className="cm-chip">
                    {c.icon}
                    <span>{c.label}</span>
                    <button type="button" aria-label={`Remove ${c.label}`} onClick={c.remove}>
                      <XClose width={16} height={16} />
                    </button>
                  </span>
                ))}
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitSearch();
                    }
                  }}
                  placeholder="Lookup category…"
                  aria-label="Lookup category, then press Enter"
                />
              </div>
              {(chips.length > 0 || draft) && (
                <button type="button" className="cm-clear" onClick={clearAll}>
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="cm-scroll">
            <div className="cm-colhead">
              <span className="cm-colhead-cat">Category</span>
              <div className="cm-row-main">
                <span />
                <span className="cm-colhead-conn">Connections</span>
              </div>
              <span />
            </div>
            {rows.length === 0 && (
              <div className="cm-empty">
                <p>No categories found</p>
                <button type="button" onClick={resetFilters}>
                  <RefreshCcw01 width={18} height={18} /> Reset Filters
                </button>
              </div>
            )}
            {rows.map(({ node, depth }) => {
              const g = GROUP[node.group];
              const info = nodeInfo(node, groupSettings);
              const st = statusOf(node);
              const off = st !== "active";
              const hasKids = !flat && node.children.some((c) => visible.get(c.key));
              const open = isOpen(node);
              const highlighted = selectedKey === node.key;
              return (
                <div
                  key={node.key}
                  className={`cm-row ${off ? "off" : ""} ${flat ? "flat" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-current={highlighted || undefined}
                  data-highlighted={highlighted || undefined}
                  style={{ paddingLeft: 16 + depth * 42 }}
                  onClick={() => openNode(node)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openNode(node);
                    } else if (e.key === "ArrowRight" && hasKids && !open) toggle(node);
                    else if (e.key === "ArrowLeft" && hasKids && open) toggle(node);
                  }}
                >
                  <div className="cm-row-icon">
                    <span className={hasKids ? "cm-has-toggle" : ""}>
                      <TypeIcon color={off ? GREY : g.color} Icon={info.Glyph} />
                    </span>
                    {hasKids && (
                      <button
                        type="button"
                        className="cm-toggle"
                        aria-label={open ? `Collapse ${info.name}` : `Expand ${info.name}`}
                        aria-expanded={open}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(node);
                        }}
                      >
                        <ChevronRight width={20} height={20} className={open ? "open" : ""} />
                      </button>
                    )}
                  </div>
                  <div className="cm-row-main">
                    <div className="cm-row-text">
                      {flat && <Crumbs path={pathOf(node, groupSettings)} color={off ? undefined : g.color} />}
                      <div className="cm-row-title">
                        <span className="cm-name">{info.name}</span>
                        {info.code && <span className="cm-code">{info.code}</span>}
                        {st === "deactivated" && (
                          <span className="cm-tag">
                            <SlashCircle01 width={12} height={12} /> Deactivated
                          </span>
                        )}
                        {st === "inactive" && <span className="cm-tag">Inactive</span>}
                      </div>
                      {info.description && <span className="cm-desc">{info.description}</span>}
                    </div>
                    <div className="cm-row-conn">
                      {isKiraConnected(node) && (
                        <span className="cm-conn-mark" aria-label={`Connected to ${CONNECTION_NAME}`}>
                          <KiraMark size={14} />
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="cm-row-actions">
                    {!off && (
                      <>
                        <button
                          type="button"
                          data-tip="Add child"
                          aria-label={`Add a category under ${info.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openNew(node.key);
                          }}
                        >
                          <GitBranch01 width={20} height={20} />
                        </button>
                        <button
                          type="button"
                          data-tip="Edit Category"
                          aria-label={`Edit ${info.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(node);
                          }}
                        >
                          <Pencil01 width={20} height={20} />
                        </button>
                      </>
                    )}
                    {!node.suggestion && (
                      <button
                        type="button"
                        data-tip={highlighted ? "View Details" : "View Category"}
                        aria-label={highlighted ? `View ${info.name} details` : `View ${info.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (highlighted) onOpenPage(node.key);
                          else openNode(node);
                        }}
                      >
                        {highlighted ? <ArrowUpRight width={20} height={20} /> : <ChevronRight width={20} height={20} />}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <aside className="cm-side" aria-label={mode === "view" ? "Category details" : sideTitle}>
          {(mode === "list" || (mode === "view" && !selected)) && (
            <>
              <div className="cm-side-head">
                <h2>Filter by Type</h2>
              </div>
              <div className="cm-side-body">
                <div className="cm-card cm-tiles">
                  {TILE_ORDER.map((k) => {
                    const g = GROUP[k];
                    return (
                      <button
                        type="button"
                        key={k}
                        className="cm-tile"
                        aria-pressed={types.has(k)}
                        data-faded={(types.size > 0 && !types.has(k)) || undefined}
                        onClick={() => toggleType(k, true)}
                      >
                        <span className="cm-tile-icon" style={{ background: g.color }}>
                          <g.Icon width={32} height={32} />
                        </span>
                        <span className="cm-tile-label">{g.tile}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {mode === "view" && selected && (
            <DetailPanel
              node={selected}
              groupSettings={groupSettings}
              monthly={monthly}
              busy={activating}
              onAddChild={() => openNew(selected.key)}
              onEdit={() => openEdit(selected)}
              onActivate={() => activateNode(selected)}
            />
          )}

          {mode === "edit" && selected && !selected.acct && !selected.suggestion && (
            <GroupEditPanel
              key={selected.key}
              node={selected}
              settings={groupSettings[selected.group]}
              onCancel={() => onRoute(selected.key, filterSearch())}
              onSaved={async (msg) => {
                reloadGroups();
                await onChanged(msg);
                onRoute(selected.key, filterSearch());
              }}
              onError={onError}
            />
          )}

          {mode === "edit" && selected?.acct && selectedStatus === "active" && (
            <EditPanel
              key={selected.key}
              node={selected}
              accounts={accounts}
              nodes={nodes}
              groupSettings={groupSettings}
              onCancel={() => onRoute(selected.key, filterSearch())}
              onSaved={async (msg) => {
                await onChanged(msg);
                onRoute(selected.key, filterSearch());
              }}
              onDeactivated={async () => {
                await onChanged(`Deactivated ${selected.acct!.name}`);
                onRoute(selected.key, filterSearch());
              }}
              onError={onError}
            />
          )}

          {mode === "new" && (
            <NewPanel
              accounts={accounts}
              roots={roots}
              nodes={nodes}
              groupSettings={groupSettings}
              suggestions={suggestions || []}
              initialParent={params.get("parent") || ""}
              onCancel={closeSide}
              onCreated={async (created) => {
                await onChanged(`Created ${created.name}`);
                onRoute(String(created.id), filterSearch());
              }}
              onActivated={async (a) => {
                await onChanged(`Activated ${a.name}`);
                onRoute(String(a.id), filterSearch());
              }}
              onError={onError}
            />
          )}
        </aside>
      </div>

      {importOpen && (
        <ImportDialog
          accounts={accounts}
          groupSettings={groupSettings}
          onClose={() => setImportOpen(false)}
          onImported={async (made, done) => {
            await onChanged(
              made
                ? `${made} ${made === 1 ? "category" : "categories"} imported`
                : done
                ? "Every category in that file is already here"
                : undefined
            );
            if (done) setImportOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- dialogs
/** Closes on Escape before the page's own Escape (which leaves for the dashboard) sees it. */
export function useDialogEscape(onClose: () => void, enabled = true) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      // A list open inside the dialog closes on its own.
      if (document.querySelector(".cm-modal .cm-pick-list")) return;
      ref.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled]);
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useDialogEscape(onCancel, !busy);
  return (
    <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="cm-modal cm-confirm" role="alertdialog" aria-modal="true" aria-labelledby="cm-confirm-title">
        <div className="cm-confirm-body">
          <AlertTriangle width={22} height={22} />
          <div>
            <h3 id="cm-confirm-title">{title}</h3>
            <p>{body}</p>
          </div>
        </div>
        <div className="cm-confirm-foot">
          <button type="button" className="cm-btn-ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cm-btn-warn" onClick={onConfirm} disabled={busy} autoFocus>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const IMPORT_FIELDS = [
  { key: "name", label: "Category Name", required: true, headers: ["category name", "name"] },
  { key: "code", label: "Category Number", required: false, headers: ["category number"] },
  { key: "parentName", label: "Parent Name", required: false, headers: ["parent name"] },
  { key: "parentCode", label: "Parent Category Number", required: false, headers: ["parent category number"] },
  { key: "type", label: "Type", required: true, headers: ["type"] },
  { key: "status", label: "Status", required: false, headers: ["status"] },
  { key: "description", label: "Description", required: false, headers: ["description"] },
] as const;
type ImportField = (typeof IMPORT_FIELDS)[number]["key"];

const IMPORT_TEMPLATE =
  IMPORT_FIELDS.map((f) => f.label).join(",") +
  "\r\nTeam Offsites,6420,Travel,6400,Operating Expenses,Active,Trips that bring the whole team together" +
  "\r\nGrants Received,4930,,,Other Income,Active,Money from grant programmes\r\n";

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Import Categories: pick a CSV, match its columns to Kira's fields, then add them. */
function ImportDialog({
  accounts,
  groupSettings,
  onClose,
  onImported,
}: {
  accounts: CategoryAccount[];
  groupSettings: Record<GroupKey, GroupSettings>;
  onClose: () => void;
  onImported: (made: number, done: boolean) => Promise<void>;
}) {
  const [step, setStep] = useState<"file" | "map">("file");
  const [file, setFile] = useState<{ name: string; size: number; rows: string[][] } | null>(null);
  // A field that isn't in the map isn't imported; null means it's added but no column is chosen yet.
  const [map, setMap] = useState<Partial<Record<ImportField, number | null>>>({});
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useDialogEscape(onClose, !busy);

  const templateHref = useMemo(() => URL.createObjectURL(new Blob([IMPORT_TEMPLATE], { type: "text/csv" })), []);
  useEffect(() => () => URL.revokeObjectURL(templateHref), [templateHref]);

  async function take(f: File) {
    setProblem("");
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") {
      setProblem("Choose a .csv file.");
      return;
    }
    const rows = parseCsv(await f.text());
    if (rows.length < 2) {
      setProblem("That CSV has no categories in it.");
      return;
    }
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const auto: Partial<Record<ImportField, number | null>> = {};
    for (const fd of IMPORT_FIELDS) {
      const i = head.findIndex((h) => (fd.headers as readonly string[]).includes(h));
      if (i >= 0) auto[fd.key] = i;
      else if (fd.required) auto[fd.key] = null;
    }
    setFile({ name: f.name, size: f.size, rows });
    setMap(auto);
  }

  const count = file ? file.rows.length - 1 : 0;
  const headers = file ? file.rows[0] : [];
  const ready = map.name != null && map.type != null;

  async function runImport() {
    if (!file) return;
    setBusy(true);
    setProblem("");
    const get = (r: string[], k: ImportField) => {
      const i = map[k];
      return i == null ? "" : (r[i] || "").trim();
    };
    const byName = new Map<string, CategoryAccount>();
    const byCode = new Map<string, CategoryAccount>();
    accounts.forEach((a) => {
      byName.set(a.name.toLowerCase(), a);
      byCode.set(a.code, a);
    });
    const groupFor = (text: string): GroupInfo | undefined => {
      const v = text.trim().toLowerCase();
      if (!v) return undefined;
      return (
        GROUPS.find((g) => [g.key, g.name.toLowerCase(), g.tile.toLowerCase(), groupSettings[g.key].code].includes(v)) ||
        GROUPS.find((g) => g.type === v)
      );
    };
    let made = 0;
    let pending = file.rows.slice(1).map((r, i) => ({ r, line: i + 2 }));
    try {
      // Rows can name a parent further down the file, so keep going while each pass adds something.
      let progress = true;
      while (pending.length && progress) {
        progress = false;
        const later: typeof pending = [];
        for (const item of pending) {
          const name = get(item.r, "name");
          if (!name || byName.has(name.toLowerCase())) continue;
          const parentName = get(item.r, "parentName");
          const parentCode = get(item.r, "parentCode");
          let parent: CategoryAccount | undefined;
          let parentGroup: GroupInfo | undefined;
          if (parentName || parentCode) {
            parent = (parentCode && byCode.get(parentCode)) || (parentName && byName.get(parentName.toLowerCase())) || undefined;
            if (!parent) parentGroup = groupFor(parentCode) || groupFor(parentName);
            if (!parent && !parentGroup) {
              later.push(item);
              continue;
            }
          }
          const typeText = get(item.r, "type");
          const group = parent ? GROUP[groupOf(parent)] : parentGroup || groupFor(typeText);
          if (!group) throw new Error(`Row ${item.line}: “${typeText || "(blank)"}” isn't a type Kira knows, such as Operating Expenses.`);
          let created: CategoryAccount;
          try {
            created = await createCategory({
              name,
              code: get(item.r, "code"),
              type: group.type,
              subtype: parent ? parent.subtype : group.subtypes[0],
              description: get(item.r, "description"),
              parent_id: parent ? parent.id : null,
            });
            if (/^deactivated$/i.test(get(item.r, "status"))) {
              created = await updateCategory(created.id, { active: false });
            }
          } catch (e) {
            throw new Error(`Row ${item.line}: ${e instanceof Error ? e.message : "couldn't be added."}`);
          }
          byName.set(created.name.toLowerCase(), created);
          byCode.set(created.code, created);
          made++;
          progress = true;
        }
        pending = later;
      }
      if (pending.length) {
        const r = pending[0];
        throw new Error(`Row ${r.line}: there's no parent category called ${get(r.r, "parentName") || get(r.r, "parentCode")}.`);
      }
      await onImported(made, true);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't import that CSV.");
      if (made) await onImported(made, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={`cm-modal cm-import ${step === "map" ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="cm-import-title">
        <div className="cm-modal-head">
          <SvgTags width={24} height={24} />
          <h2 id="cm-import-title">Import Categories</h2>
        </div>
        <div className="cm-modal-body">
          {step === "file" ? (
            <div className="cm-card cm-import-card">
              {file ? (
                <div className="cm-file">
                  <span className="cm-file-badge">CSV</span>
                  <div className="cm-file-text">
                    <b>{file.name}</b>
                    <small>
                      {fileSize(file.size)} · {count} {count === 1 ? "category" : "categories"} detected
                    </small>
                  </div>
                  <button
                    type="button"
                    className="cm-file-remove"
                    aria-label="Remove file"
                    onClick={() => {
                      setFile(null);
                      setMap({});
                    }}
                  >
                    <XClose width={16} height={16} />
                  </button>
                </div>
              ) : (
                <div
                  className={`cm-drop ${dragging ? "over" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) take(f);
                  }}
                >
                  <span className="cm-drop-icon">
                    <FilePlus02 width={24} height={24} />
                  </span>
                  <p>
                    <button type="button" className="cm-link" onClick={() => inputRef.current?.click()}>
                      Browse
                    </button>{" "}
                    or Drag &amp; Drop
                  </p>
                  <small>
                    CSV format template{" "}
                    <a href={templateHref} download="Kira category import template.csv">
                      found here
                    </a>
                    .
                  </small>
                </div>
              )}
              {problem && <p className="cm-import-problem">{problem}</p>}
            </div>
          ) : (
            <div className="cm-card cm-map">
              <h3>Map Column Headers</h3>
              <p className="cm-map-intro">Match the columns in your CSV to Kira's category fields.</p>
              {IMPORT_FIELDS.map((fd) => {
                const value = map[fd.key];
                return (
                  <div className="cm-map-row" key={fd.key}>
                    <div className="cm-map-label">
                      <span>{fd.label}</span>
                      <small>{fd.required ? "Required" : "Optional"}</small>
                    </div>
                    {value === undefined ? (
                      <button
                        type="button"
                        className="cm-map-btn"
                        aria-label={`Choose a column for ${fd.label}`}
                        onClick={() => setMap((m) => ({ ...m, [fd.key]: null }))}
                      >
                        <Plus width={16} height={16} />
                      </button>
                    ) : (
                      <div className="cm-map-pick">
                        <Picker
                          label={fd.label}
                          value={value == null ? "" : String(value)}
                          options={headers.map((h, i) => ({ value: String(i), label: h.trim() || `Column ${i + 1}` }))}
                          placeholder="Select column…"
                          onChange={(v) => setMap((m) => ({ ...m, [fd.key]: Number(v) }))}
                        />
                        {!fd.required && (
                          <button
                            type="button"
                            className="cm-map-btn"
                            aria-label={`Don't import ${fd.label}`}
                            onClick={() =>
                              setMap((m) => {
                                const next = { ...m };
                                delete next[fd.key];
                                return next;
                              })
                            }
                          >
                            <Minus width={16} height={16} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {problem && <p className="cm-import-problem">{problem}</p>}
            </div>
          )}
        </div>
        <div className="cm-modal-foot">
          {step === "map" && (
            <button
              type="button"
              className="cm-btn-ghost cm-upload-again"
              disabled={busy}
              onClick={() => {
                setStep("file");
                setFile(null);
                setMap({});
                setProblem("");
              }}
            >
              <Upload01 width={18} height={18} /> Upload Again
            </button>
          )}
          <span className="cm-spacer" />
          <button type="button" className="cm-btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {step === "file" ? (
            <button type="button" className="cm-btn-primary" disabled={!file} onClick={() => setStep("map")}>
              Next
            </button>
          ) : (
            <button type="button" className="cm-btn-primary" disabled={!ready || busy} onClick={runImport}>
              {busy ? "Importing…" : "Import"}
            </button>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) take(f);
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- right-hand panels
/** Kira' chart card in the side panel: twelve months (balances, or monthly totals for income and expenses), the
 * heading following the pointer. */
function SideTrend({ node, name, Glyph, goodWhenUp }: { node: TreeNode; name: string; Glyph: Svg; goodWhenUp: boolean }) {
  const trend = useTrend(node.suggestion ? null : node.acct ? { account_id: node.acct.id } : { group: node.key });
  const [hover, setHover] = useState<number | null>(null);
  const pts = trend?.points || [];
  const i = hover ?? pts.length - 1;
  const p = pts[i];
  const offset = (trend?.all.length || 0) - pts.length;
  return (
    <div className="cm-card cm-chart-card tc-card side">
      <div className="tc-head">
        <span className="tc-title">
          <Glyph width={24} height={24} />
          <b>{name}</b>
        </span>
        <b className="tc-value">{p ? fmtCurrency(p.value) : ""}</b>
      </div>
      <div className="tc-sub">
        <span>{p ? monthName(p.month) : ""}</span>
        {p && trend && <Change all={trend.all} i={i + offset} goodWhenUp={goodWhenUp} />}
      </div>
      {trend === null ? (
        <div className="cm-bars loading" aria-hidden="true" />
      ) : pts.length ? (
        <TrendChart trend={trend} variant="side" goodWhenUp={goodWhenUp} onHover={trend.kind === "balance" ? setHover : undefined} label={`${name}, last 12 months`} />
      ) : null}
    </div>
  );
}

function DetailPanel({
  node,
  groupSettings,
  monthly,
  busy,
  onAddChild,
  onEdit,
  onActivate,
}: {
  node: TreeNode;
  groupSettings: Record<GroupKey, GroupSettings>;
  monthly: { keys: string[]; values: Record<string, number[]> } | null;
  busy: boolean;
  onAddChild: () => void;
  onEdit: () => void;
  onActivate: () => void;
}) {
  const g = GROUP[node.group];
  const info = nodeInfo(node, groupSettings);
  const off = statusOf(node) !== "active";
  const path = pathOf(node, groupSettings);

  // A category's bars include everything filed under it.
  const series = useMemo(() => {
    if (!monthly) return [];
    const sum = new Array(monthly.keys.length).fill(0);
    const add = (n: TreeNode) => {
      if (n.acct) (monthly.values[String(n.acct.id)] || []).forEach((v, i) => (sum[i] += v));
      n.children.forEach(add);
    };
    add(node);
    return monthly.keys.map((key, i) => ({ key, value: Math.round(sum[i] * 100) / 100 }));
  }, [monthly, node]);
  const last = series[series.length - 1];
  const lastLabel = last
    ? new Date(Number(last.key.slice(0, 4)), Number(last.key.slice(5)) - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" })
    : "";

  return (
    <>
      <div className="cm-side-head center">
        <span className="cm-head-pill" aria-label="Details">
          <SvgFile02 width={20} height={20} />
        </span>
      </div>
      <div className="cm-side-body">
        <div className="cm-card cm-detail">
          <TypeIcon color={off ? GREY : g.color} Icon={info.Glyph} />
          <div className="cm-detail-main">
            {path.length ? (
              <Crumbs path={path} color={off ? undefined : g.color} />
            ) : (
              <div className="cm-detail-parent">{CONNECTION_NAME}</div>
            )}
            <div className="cm-detail-title">
              <b>{info.name}</b>
              {info.code && <span>{info.code}</span>}
            </div>
            {info.description && <p>{info.description}</p>}
          </div>
          {!off && (
            <div className="cm-detail-tools">
              <button type="button" data-tip="Add child" aria-label="Add a category under this one" onClick={onAddChild}>
                <GitBranch01 width={16} height={16} />
              </button>
              <button type="button" data-tip="Edit Category" aria-label="Edit category" onClick={onEdit}>
                <Pencil01 width={16} height={16} />
              </button>
            </div>
          )}
        </div>
        <SideTrend node={node} name={info.name} Glyph={info.Glyph} goodWhenUp={["asset", "revenue", "equity"].includes(g.type)} />
        {off && (
          <div className="cm-card cm-danger-card">
            <button type="button" className="cm-activate" disabled={busy} onClick={onActivate}>
              Activate Category
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function parentOptions(
  roots: TreeNode[],
  groupSettings: Record<GroupKey, GroupSettings>,
  exclude?: string,
  sameType?: string
): PickOption[] {
  const out: PickOption[] = [];
  const walk = (n: TreeNode, depth: number) => {
    if (n.key === exclude || n.suggestion) return;
    const g = GROUP[n.group];
    if (sameType && g.type !== sameType) return;
    if (n.acct && n.acct.active === false) return;
    const info = nodeInfo(n, groupSettings);
    out.push({
      value: n.key,
      label: info.name,
      sub: info.code || undefined,
      icon: <TypeIcon color={g.color} Icon={info.Glyph} size={24} glyph={16} />,
      depth,
    });
    n.children.forEach((c) => walk(c, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

/** The subtype shown read-only, with why it can't be changed here. */
export function LockedSubtype({ acct, why }: { acct: CategoryAccount; why: string }) {
  const catalog = useSubtypeCatalog();
  const Icon = detailIcon(acct.detail, acct.subtype);
  return (
    <div className="cm-input cm-locked" aria-disabled="true">
      <Icon width={18} height={18} />
      <span>{detailLabel(catalog, acct.detail, acct.type, acct.subtype)}</span>
      <span className="cm-info" data-tip={why} tabIndex={0} aria-label={why}>
        <InfoCircle width={16} height={16} />
      </span>
    </div>
  );
}

function EditPanel({
  node,
  accounts,
  nodes,
  groupSettings,
  onCancel,
  onSaved,
  onDeactivated,
  onError,
}: {
  node: TreeNode;
  accounts: CategoryAccount[];
  nodes: Map<string, TreeNode>;
  groupSettings: Record<GroupKey, GroupSettings>;
  onCancel: () => void;
  onSaved: (msg: string) => Promise<void>;
  onDeactivated: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const a = node.acct!;
  const [name, setName] = useState(a.name);
  const [code, setCode] = useState(a.code);
  const [description, setDescription] = useState(a.description || "");
  const [icon, setIcon] = useState(a.icon || "");
  const [parent, setParent] = useState(a.parent_id ? String(a.parent_id) : node.group);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const essential = ESSENTIAL_SUBTYPES.has(a.subtype);

  const roots = useMemo(() => GROUPS.map((x) => nodes.get(x.key)!), [nodes]);
  // It can move under its own type's top level or any category of the same type, but not below itself.
  const options = parentOptions(roots, groupSettings, node.key, a.type).filter((o) => !(o.value in GROUP) || o.value === node.group);
  const parentId = parent in GROUP ? null : Number(parent);
  const changed =
    name.trim() !== a.name ||
    code.trim() !== a.code ||
    description.trim() !== (a.description || "") ||
    icon !== (a.icon || "") ||
    parentId !== (a.parent_id ?? null);
  void accounts;

  async function save() {
    setSaving(true);
    try {
      await updateCategory(a.id, { name, code, description, icon, parent_id: parentId });
      await onSaved(`Saved ${name.trim()}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save the category.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate() {
    setSaving(true);
    try {
      await updateCategory(a.id, { active: false });
      setConfirming(false);
      await onDeactivated();
    } catch (e) {
      setConfirming(false);
      onError(e instanceof Error ? e.message : "Couldn't deactivate the category.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="cm-side-head">
        <Pencil01 width={24} height={24} />
        <h2>Edit Category</h2>
      </div>
      <div className="cm-side-body">
        <form
          className="cm-card cm-form"
          id="cm-edit-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !saving) save();
          }}
        >
          <label className="cm-field">
            <span className="cm-label">Category Name</span>
            <input className="cm-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </label>
          <div className="cm-field">
            <span className="cm-label">Parent Category</span>
            <Picker label="Parent Category" value={parent} options={options} placeholder="Choose a parent…" onChange={setParent} />
          </div>
          <div className="cm-field">
            <span className="cm-label">Subtype</span>
            <LockedSubtype acct={a} why={a.parent_id ? "Set by the parent category" : "Set when the category was created"} />
          </div>
          <div className="cm-field-row">
            <div className="cm-field cm-field-icon">
              <span className="cm-label">Icon</span>
              <IconPicker value={icon} fallback={glyphFor({ ...a, icon: "" })} onChange={setIcon} />
            </div>
            <label className="cm-field">
              <span className="cm-label">Category Number (Optional)</span>
              <input className="cm-input" value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} />
            </label>
          </div>
          <label className="cm-field">
            <span className="cm-label">Description (Optional)</span>
            <textarea
              className="cm-input"
              rows={3}
              value={description}
              placeholder="Enter a description…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </form>
        <div className="cm-card cm-danger-card">
          <button type="button" className="cm-deactivate" disabled={saving || essential} onClick={() => setConfirming(true)}>
            Deactivate Category
          </button>
          {essential && <p>Kira's books rely on this category, so it stays on.</p>}
        </div>
      </div>
      <div className="cm-side-foot">
        <button type="button" className="cm-btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" form="cm-edit-form" className="cm-btn-primary" disabled={!changed || saving || !name.trim()}>
          Save
        </button>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Deactivate ${a.name}?`}
          body={`Nothing new can be booked to ${a.name} or the categories under it until it's activated again. What's already booked stays.`}
          confirmLabel="Deactivate"
          busy={saving}
          onCancel={() => setConfirming(false)}
          onConfirm={deactivate}
        />
      )}
    </>
  );
}

function NewPanel({
  accounts,
  roots,
  nodes,
  groupSettings,
  suggestions,
  initialParent,
  onCancel,
  onCreated,
  onActivated,
  onError,
}: {
  accounts: CategoryAccount[];
  roots: TreeNode[];
  nodes: Map<string, TreeNode>;
  groupSettings: Record<GroupKey, GroupSettings>;
  suggestions: Suggestion[];
  initialParent: string;
  onCancel: () => void;
  onCreated: (a: CategoryAccount) => Promise<void>;
  onActivated: (a: CategoryAccount) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [parent, setParent] = useState(nodes.has(initialParent) && !initialParent.startsWith("s_") ? initialParent : "");
  const [subtype, setSubtype] = useState("");
  const [icon, setIcon] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [find, setFind] = useState("");
  const nameRef = useRef<HTMLDivElement>(null);
  useOutside(nameOpen, [nameRef], () => setNameOpen(false));

  useEffect(() => {
    if (nodes.has(initialParent) && !initialParent.startsWith("s_")) setParent(initialParent);
  }, [initialParent, nodes]);

  const parentNode = parent ? nodes.get(parent) : undefined;
  const group = parentNode ? GROUP[parentNode.group] : undefined;
  const parentAcct = parentNode?.acct;
  const type = group?.type || "";
  // Under a category the subtype is its parent's; under a group one of the group's detailed subtypes is chosen.
  const catalog = useSubtypeCatalog();
  const subtypeOptions: PickOption[] = group && !parentAcct ? detailOptions(catalog, group.key) : [];
  const chosenDetail = parentAcct ? "" : subtypeOptions.some((o) => o.value === subtype) ? subtype : "";
  const chosenSubtype = parentAcct ? parentAcct.subtype : catalog.find((d) => d.key === chosenDetail)?.subtype || "";
  const suggested = type && chosenSubtype ? suggestCode(accounts, type, chosenSubtype, parentAcct?.code) : "";

  const findText = find.trim();
  const f = findText.toLowerCase();
  const named = (t: string) => accounts.find((a) => a.name.toLowerCase() === t.toLowerCase());
  const activatable = accounts.filter((a) => a.active === false && (!f || a.name.toLowerCase().includes(f)));
  const ready = suggestions.filter((s) => !f || s.name.toLowerCase().includes(f));
  const existing = name.trim() ? named(name.trim()) : undefined;

  function pickName(text: string) {
    setName(text);
    setNameOpen(false);
    setFind("");
  }
  function pickSuggestion(s: Suggestion) {
    pickName(s.name);
    setParent(groupOf(s));
    setSubtype(s.detail || "");
    if (!accounts.some((a) => a.code === s.code)) setCode(s.code);
    setDescription(s.description);
  }

  async function create() {
    setSaving(true);
    try {
      const created: CategoryAccount = await createCategory({
        name,
        code,
        type,
        subtype: chosenSubtype,
        detail: parentAcct ? undefined : chosenDetail,
        description,
        icon,
        parent_id: parentAcct ? parentAcct.id : null,
      });
      await onCreated(created);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't create the category.");
    } finally {
      setSaving(false);
    }
  }

  async function activate(a: CategoryAccount) {
    setNameOpen(false);
    setSaving(true);
    try {
      await updateCategory(a.id, { active: true });
      await onActivated(a);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't activate the category.");
    } finally {
      setSaving(false);
    }
  }

  const fallbackIcon = group
    ? parentAcct
      ? glyphFor({ ...parentAcct, icon: "" })
      : chosenDetail
      ? detailIcon(chosenDetail, chosenSubtype)
      : groupGlyph(group.key, groupSettings[group.key])
    : Tag01;
  const canCreate = Boolean(name.trim() && parentNode && chosenSubtype && !existing && !saving);

  return (
    <>
      <div className="cm-side-head">
        <Plus width={24} height={24} />
        <h2>New Category</h2>
      </div>
      <div className="cm-side-body">
        <form
          className="cm-card cm-form"
          id="cm-new-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (canCreate) create();
          }}
        >
          <div className="cm-field cm-picker" ref={nameRef}>
            <span className="cm-label" id="cm-new-name">Category Name</span>
            <button
              type="button"
              className="cm-input cm-picker-btn"
              aria-labelledby="cm-new-name"
              aria-haspopup="listbox"
              aria-expanded={nameOpen}
              data-open={nameOpen || undefined}
              onClick={() => setNameOpen((v) => !v)}
            >
              {name ? (
                <span className="cm-pick-value">
                  <Tag01 width={18} height={18} className="cm-pick-glyph" />
                  <span className="cm-pick-label">{name}</span>
                </span>
              ) : (
                <span className="cm-placeholder">Activate or create new…</span>
              )}
              <ChevronDown width={16} height={16} className="cm-pick-caret" />
            </button>
            {existing && <div className="cm-field-warn">{existing.name} already exists.</div>}
            {nameOpen && (
              <div className="cm-pick-list cm-name-list" role="listbox" aria-label="Activate or create a category">
                <div className="cm-find">
                  <SearchSm width={18} height={18} />
                  <input
                    autoFocus
                    value={find}
                    placeholder="Find or create…"
                    aria-label="Find or create a category"
                    onChange={(e) => setFind(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (findText && !named(findText)) pickName(findText);
                      }
                    }}
                  />
                </div>
                {findText && !named(findText) && (
                  <button type="button" className="cm-pick-option cm-add-option" onClick={() => pickName(findText)}>
                    <span className="cm-add-dot">
                      <Plus width={16} height={16} />
                    </span>
                    <span className="cm-pick-label">Add “{findText}”</span>
                  </button>
                )}
                {findText && named(findText) && <div className="cm-pick-note">{named(findText)!.name} already exists.</div>}
                {activatable.length > 0 && (
                  <>
                    <div className="cm-pick-section">Activate</div>
                    {activatable.slice(0, 8).map((a) => {
                      const Glyph = glyphFor(a);
                      return (
                        <button type="button" key={a.id} className="cm-pick-option" onClick={() => activate(a)}>
                          <TypeIcon color={GREY} Icon={Glyph} size={24} glyph={16} />
                          <span>
                            <span className="cm-pick-label">{a.name}</span>
                            <small>
                              {a.code} - {GROUP[groupOf(a)].name}
                            </small>
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}
                {ready.length > 0 && (
                  <>
                    <div className="cm-pick-section">Create New</div>
                    {ready.map((s) => (
                      <button type="button" key={s.key} className="cm-pick-option" onClick={() => pickSuggestion(s)}>
                        <span className="cm-add-ghost">
                          <Plus width={16} height={16} />
                        </span>
                        <span>
                          <span className="cm-pick-label">{s.name}</span>
                          <small>
                            {s.code} - {GROUP[groupOf(s)].name}
                          </small>
                        </span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="cm-field">
            <span className="cm-label">Parent Category</span>
            <Picker
              label="Parent Category"
              value={parent}
              options={parentOptions(roots, groupSettings)}
              placeholder="Select parent…"
              onChange={(v) => {
                setParent(v);
                setSubtype("");
              }}
            />
          </div>
          <div className="cm-field">
            <span className="cm-label">Subtype</span>
            {parentAcct ? (
              <LockedSubtype acct={parentAcct} why="Set by the parent category" />
            ) : (
              <Picker
                label="Subtype"
                value={chosenDetail}
                options={subtypeOptions}
                placeholder="Select subtype…"
                disabled={!group}
                onChange={setSubtype}
              />
            )}
          </div>
          <div className="cm-field-row">
            <div className="cm-field cm-field-icon">
              <span className="cm-label">Icon</span>
              <IconPicker value={icon} fallback={fallbackIcon} onChange={setIcon} disabled={!group} />
            </div>
            <label className="cm-field">
              <span className="cm-label">Category Number (Optional)</span>
              <input
                className="cm-input"
                value={code}
                placeholder={suggested}
                disabled={!group}
                maxLength={10}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </div>
          <label className="cm-field">
            <span className="cm-label">Description (Optional)</span>
            <textarea
              className="cm-input"
              rows={3}
              value={description}
              placeholder="Enter a description…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </form>
      </div>
      <div className="cm-side-foot">
        <button type="button" className="cm-btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" form="cm-new-form" className="cm-btn-primary" disabled={!canCreate}>
          Create
        </button>
      </div>
    </>
  );
}

/** A top-level group: its name and kind are fixed, so only the number, icon and description change. */
function GroupEditPanel({
  node,
  settings,
  onCancel,
  onSaved,
  onError,
}: {
  node: TreeNode;
  settings: GroupSettings;
  onCancel: () => void;
  onSaved: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const g = GROUP[node.group];
  const [code, setCode] = useState(settings.code);
  const [description, setDescription] = useState(settings.description);
  const [icon, setIcon] = useState(settings.icon);
  const [saving, setSaving] = useState(false);
  const changed = code.trim() !== settings.code || description.trim() !== settings.description || icon !== settings.icon;

  async function save() {
    setSaving(true);
    try {
      await updateCategoryGroup(g.key, { code, description, icon });
      await onSaved(`Saved ${g.name}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't save the category.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="cm-side-head">
        <Pencil01 width={24} height={24} />
        <h2>Edit Category</h2>
      </div>
      <div className="cm-side-body">
        <form
          className="cm-card cm-form"
          id="cm-group-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !saving && code.trim()) save();
          }}
        >
          <label className="cm-field">
            <span className="cm-label">Category Name</span>
            <input className="cm-input" value={g.name} disabled />
          </label>
          <div className="cm-field-row">
            <div className="cm-field cm-field-icon">
              <span className="cm-label">Icon</span>
              <IconPicker value={icon} fallback={g.RowIcon} onChange={setIcon} />
            </div>
            <label className="cm-field">
              <span className="cm-label">Category Number (Optional)</span>
              <input className="cm-input" value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} />
            </label>
          </div>
          <label className="cm-field">
            <span className="cm-label">Description (Optional)</span>
            <textarea
              className="cm-input"
              rows={3}
              value={description}
              placeholder="Enter a description…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </form>
        <div className="cm-card cm-danger-card">
          <button type="button" className="cm-deactivate" disabled>
            Deactivate Category
          </button>
        </div>
      </div>
      <div className="cm-side-foot">
        <button type="button" className="cm-btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" form="cm-group-form" className="cm-btn-primary" disabled={!changed || saving || !code.trim()}>
          Save
        </button>
      </div>
    </>
  );
}
