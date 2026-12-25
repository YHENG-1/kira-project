import { GroupToggleIcon } from "../components/GroupToggleIcon";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check as CheckMark, Copy, ListChecks, ListTree, Lock, PanelLeft, Plug, Plus, Search } from "lucide-react";
import {
  DSvgChevronDownSolid,
  DSvgDotsVertical,
  DSvgDownload01,
  DSvgFileLock03,
  DSvgFilterFunnel02,
  DSvgParagraphSpacing,
  DSvgParagraphSpacing02,
} from "../components/KiraPageIcons";
import { SvgFilterFunnel02Solid } from "../components/CategoryIcons";
import { activeCount, applyFilters, chipsOf, fromQuery, LedgerFilters, NO_FILTERS, toQuery, type PanelFilters } from "./LedgerFilters";
import {
  ArrowUpRight,
  Bank,
  Building02,
  ChevronDown,
  ChevronRight,
  CreditCard01,
  Dataflow04,
  DotsVertical,
  Download01,
  FileLock03,
  FolderDownload,
  LayersTwo01,
  MarkerPin01,
  MessageTextSquare01,
  Pencil01,
  SearchMd,
  Send01,
  Stars02,
  Trash01,
  XClose,
  ZapFast,
} from "@untitled-ui/icons-react";
import { AI_SOURCE_META, api, ClosePeriodPill, fmtCurrency } from "../api";
import { AddTransactionModal } from "../components/AddTransactionModal";
import { SkeletonTableRows } from "../components/Skeleton";
import { Period, periodLabel, stepPeriod } from "../routing";
import { Check, ColumnSwitch } from "./CategoryPage";
import { useTransactionColumns } from "../components/transactionColumns";
import {
  ConfirmDialog,
  GROUP,
  GROUPS,
  glyphFor,
  groupGlyph,
  groupOf,
  Picker,
  TypeIcon,
  useGroupSettings,
  type CategoryAccount,
  type GroupKey,
  type PickOption,
  type Svg,
} from "./CategoriesView";
import { dimensionOptions, NewDimensionDialog, useDimensions, type Dimension, type DimensionKind } from "./DimensionsView";
import { NewCategoryDialog } from "./NewCategoryDialog";
import "../categories.css";
import "../ledger-dialogs.css";
import "../banks-page.css";
import { exportLedgerToVault } from "../graphql/connections";
import {
  listManualEntries,
  commentOnTransaction,
  confirmTransactions,
  deleteTransaction,
  ledgerSummary,
  listParties,
  listTeam,
  listTransactions,
  matchTransactions,
  updateTransactions,
  simulateBankFeed,
  unmatchTransaction,
  updateTransaction,
} from "../graphql/books";

export interface LedgerCommand {
  type: "add" | "sync" | "approve" | "reload";
  nonce: number;
}

interface LedgerProps {
  accounts: any[];
  period: Period;
  activePeriod: ClosePeriodPill;
  editMode: boolean;
  command: LedgerCommand | null;
  openNew?: boolean;
  /** Banks & Cards shares this view, with an account list and a flat table. */
  variant?: "ledger" | "banks";
  onConnect?: () => void;
  periods: ClosePeriodPill[];
  onManageLocks: () => void;
  onChangePeriod: (p: Period) => void;
  onInspectTxn: (id: number) => void;
  /** Opens a hand-made entry's own page. */
  onOpenJournal?: (id: number) => void;
  /** Opens the full 4-tab New Transaction page instead of the CSV import modal. */
  onAddTransaction?: () => void;
  onChanged: (msg?: string) => void;
  /** Banks & Cards: an account's name opens its category page, as Kira' arrow link does. */
  onOpenCategory?: (accountId: number) => void;
  /** Banks & Cards: an account's Export CSV to Vault finished (the page shows "Export complete" with View in Vault). */
  onExported?: (filename: string) => void;
}

type Columns = "category" | "department" | "location" | "all";

const STATUS_FILTERS = [
  { id: "all", label: "All Transactions" },
  { id: "needs_review", label: "Needs Review" },
  { id: "categorized", label: "AI Booked" },
  { id: "confirmed", label: "Verified" },
];

const NO_PARTY = "No Party";
const ORANGE = "#D76800";
const TEAL = "#00A69C";

/** Bank transactions with no category yet sit in a section of their own. */
const UNCATEGORIZED: CategoryAccount = {
  id: 0,
  code: "",
  name: "Uncategorized",
  type: "expense",
  subtype: "suspense",
  description: "",
  parent_id: null,
};

const isSourceAccount = (a?: { subtype?: string }) => a?.subtype === "bank" || a?.subtype === "credit_card";

const shortDate = (s: string) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });

// Accounts without a code, like Uncategorized, go last.
const byCode = (a: CategoryAccount, b: CategoryAccount) =>
  Number(!a.code) - Number(!b.code) ||
  (a.code || "").localeCompare(b.code || "", undefined, { numeric: true }) ||
  a.name.localeCompare(b.name);

/** How a transaction moves its category account's balance. */
function categoryEffect(amount: number, type?: string): number {
  const debitNormal = type === "asset" || type === "expense";
  return (debitNormal ? -1 : 1) * amount;
}

/** How a transaction moves the bank or card it came from: cards owe more when money goes out. */
const sourceEffect = (amount: number, subtype?: string) => (subtype === "credit_card" ? -1 : 1) * amount;

/** Less spent or less owed reads as good news; any other drop is a warning. */
function amountColor(value: number, type?: string): string | undefined {
  if (value >= 0) return undefined;
  return type === "expense" || type === "liability" ? TEAL : ORANGE;
}

interface TreeNode {
  key: string;
  kind: "group" | "account";
  id?: number;
  group: GroupKey;
  name: string;
  code: string;
  count: number;
  children: TreeNode[];
}

type Side = "source" | "category" | "journal";

interface Row {
  t: any;
  amount: number;
  /** Which of the transaction's two accounts this row is listed under. */
  side: Side;
  balance?: number | null;
}

type Picked = { t: any; amount: number; side: Side };
/** A row change waiting for Apply: Edit mode holds row edits until they're applied together. */
type Staged = { party?: string; category?: number; source?: number; department_id?: number | null; location_id?: number | null };
type BulkField = "party" | "category" | "move" | "department" | "location";
const BULK_FIELDS: BulkField[] = ["party", "category", "move", "department", "location"];
const NO_BULK: Record<BulkField, string> = { party: "", category: "", move: "", department: "", location: "" };
/** What a bar field holds when the picked rows don't agree. */
const MULTI = "__multiple__";

interface Section {
  account: CategoryAccount;
  rows: Row[];
  complete: boolean;
  total: number;
}

export const LedgerView: React.FC<LedgerProps> = ({
  accounts,
  period,
  activePeriod,
  editMode,
  command,
  openNew,
  variant = "ledger",
  onConnect,
  periods,
  onManageLocks,
  onChangePeriod,
  onInspectTxn,
  onOpenJournal,
  onAddTransaction,
  onChanged,
  onOpenCategory,
  onExported,
}) => {
  const isBanks = variant === "banks";
  const [status, setStatus] = useState("all");
  const [grouped, setGrouped] = useState(!isBanks);
  const [paneOpen, setPaneOpen] = useState(true);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [chipsOpen, setChipsOpen] = useState(false);
  const [chipsOver, setChipsOver] = useState(false);
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const check = () => setChipsOver(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true });
    return () => (ro.disconnect(), mo.disconnect());
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  // What the Filters panel narrows the loaded transactions to.
  const [filters, setFilters] = useState<PanelFilters>(() => fromQuery(window.location.search));
  // Entries made by hand in the period; each of their lines is a row under its account.
  const [manual, setManual] = useState<any[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [lookup, setLookup] = useState("");
  // Ticked lookup rows filter the table; the order they were ticked in is the order of the chips.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [data, setData] = useState<any>({ items: [], counts: {}, total: 0 });
  const [summary, setSummary] = useState<Record<number, any>>({});
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(Boolean(openNew));
  const [parties, setParties] = useState<string[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [groupSettings] = useGroupSettings(0);

  // Bumped when a department or location is added from a list, so the lists reload.
  const [dimVersion, setDimVersion] = useState(0);
  const departments = useDimensions("department", dimVersion);
  const locations = useDimensions("location", dimVersion);
  // Kira' column: Category, Department or Location (shared and kept); all three when maximized and wide enough.
  const cols = useTransactionColumns<HTMLDivElement>(departments.length + locations.length > 0);
  const columns: Columns = cols.columns;

  const { start, end } = activePeriod;

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ start, end, limit: "500" });
      if (status !== "all") params.set("status", status);
      if (search.trim()) params.set("q", search.trim());
      const [txns, rows, entries] = await Promise.all([
        listTransactions(`${params.toString()}`),
        // Transactions still display if the balances can't be loaded.
        ledgerSummary(`start=${start}&end=${end}`).catch(() => []),
        listManualEntries(start, end).catch(() => []),
      ]);
      setData(txns);
      setManual(entries);
      setSummary(Object.fromEntries(rows.map((r: any) => [r.account_id, r])));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // Search runs when its form is submitted, not on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, start, end]);

  useEffect(() => {
    listParties()
      .then((rows: { name: string }[]) => setParties(rows.map((r) => r.name)))
      .catch(() => undefined);
  }, [data]);

  useEffect(() => {
    if (openNew) setModalOpen(true);
  }, [openNew]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (!el || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return;
      if (document.querySelector(".cm-modal")) return;
      if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        if (onAddTransaction) onAddTransaction();
        else setModalOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAddTransaction]);

  useEffect(() => {
    if (!command) return;
    if (command.type === "add") {
      setModalOpen(true);
    } else if (command.type === "sync") {
      simulateBankFeed(4).then((res) => {
        onChanged(`Synced ${res.added.length} bank transactions.`);
        load();
      });
    } else if (command.type === "reload") {
      load();
    } else if (command.type === "approve") {
      confirmTransactions({}).then((res) => {
        const skipped = res.skipped_locked ? ` Skipped ${res.skipped_locked} in locked periods.` : "";
        onChanged(`Approved ${res.confirmed} AI-booked transactions.${skipped}`);
        load();
      });
    }
    // Runs once per command from the header band.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.nonce]);


  // ---------------------------------------------------------------- the lookup tree
  const accountById = useMemo(() => {
    const m = new Map<number, CategoryAccount>(accounts.map((a: CategoryAccount) => [a.id, a]));
    m.set(0, UNCATEGORIZED);
    return m;
  }, [accounts]);

  // How many of the period's transactions touch each account, on either side.
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    const bump = (id: number) => m.set(id, (m.get(id) || 0) + 1);
    for (const t of data.items || []) {
      if (!isBanks) bump(t.category?.id || 0);
      if (t.source_account?.id) bump(t.source_account.id);
    }
    return m;
  }, [data.items, isBanks]);

  const tree = useMemo(() => {
    // Kira lists the whole chart (active categories), with a count only where the period has transactions.
    const pool = [...accountById.values()].filter((a) => (isBanks ? isSourceAccount(a) : a.active !== false || counts.get(a.id)));
    const inPool = new Set(pool.map((a) => a.id));
    const kids = new Map<number | null, CategoryAccount[]>();
    pool.forEach((a) => {
      const parent = a.parent_id && inPool.has(a.parent_id) ? a.parent_id : null;
      kids.set(parent, [...(kids.get(parent) || []), a]);
    });
    const build = (a: CategoryAccount): TreeNode | null => {
      const children = (kids.get(a.id) || []).sort(byCode).map(build).filter(Boolean) as TreeNode[];
      const count = (counts.get(a.id) || 0) + children.reduce((s, c) => s + c.count, 0);
      if (!count && isBanks) return null;
      return { key: `a:${a.id}`, kind: "account", id: a.id, group: groupOf(a), name: a.name, code: a.code, count, children };
    };
    const tops = (kids.get(null) || []).sort(byCode);
    return GROUPS.map((g) => {
      const children = tops.filter((a) => groupOf(a) === g.key).map(build).filter(Boolean) as TreeNode[];
      const settings = groupSettings[g.key];
      return {
        key: `g:${g.key}`,
        kind: "group" as const,
        group: g.key,
        name: settings?.name || g.name,
        code: settings?.code || "",
        count: children.reduce((s, c) => s + c.count, 0),
        children,
      };
    }).filter((n) => n.children.length > 0);
  }, [accountById, counts, isBanks, groupSettings]);

  const { parentOf, nodeByKey } = useMemo(() => {
    const parents = new Map<string, string>();
    const nodes = new Map<string, TreeNode>();
    const walk = (n: TreeNode) => {
      nodes.set(n.key, n);
      n.children.forEach((c) => {
        parents.set(c.key, n.key);
        walk(c);
      });
    };
    tree.forEach(walk);
    return { parentOf: parents, nodeByKey: nodes };
  }, [tree]);

  const keysUnder = (n: TreeNode): string[] => [n.key, ...n.children.flatMap(keysUnder)];

  const lookupText = lookup.trim().toLowerCase();
  const shownTree = useMemo(() => {
    if (!lookupText) return tree;
    const keep = (n: TreeNode): TreeNode | null => {
      const self = n.name.toLowerCase().includes(lookupText) || (n.code || "").toLowerCase().includes(lookupText);
      if (self && n.kind === "group") return n;
      const children = n.children.map(keep).filter(Boolean) as TreeNode[];
      return self || children.length ? { ...n, children } : null;
    };
    return tree.map(keep).filter(Boolean) as TreeNode[];
  }, [tree, lookupText]);

  function toggleTick(n: TreeNode) {
    const under = keysUnder(n);
    setTicked((prev) => {
      const next = new Set(prev);
      if (prev.has(n.key)) {
        under.forEach((k) => next.delete(k));
        // A parent stays ticked only while everything under it is.
        for (let p = parentOf.get(n.key); p; p = parentOf.get(p)) next.delete(p);
      } else {
        under.forEach((k) => next.add(k));
      }
      return next;
    });
  }

  const tickedIds = useMemo(
    () => new Set([...ticked].filter((k) => k.startsWith("a:")).map((k) => Number(k.slice(2)))),
    [ticked]
  );

  // ---------------------------------------------------------------- what the table shows
  const items: any[] = useMemo(() => {
    const all = applyFilters(data.items || [], filters, accountById);
    if (!tickedIds.size) return all;
    return all.filter((t: any) => tickedIds.has(t.source_account?.id) || (!isBanks && tickedIds.has(t.category?.id || 0)));
  }, [data.items, tickedIds, isBanks, filters, accountById]);

  const filteredOut = status !== "all" || Boolean(search.trim()) || activeCount(filters) > 0;

  // A hand-made entry's lines, shaped like the rows bank transactions make. Each line moves
  // its own account the natural way round: a debit raises an asset or an expense.
  const allManualRows = useMemo(() => {
    const out: { accountId: number; t: any; effect: number }[] = [];
    for (const e of manual) {
      for (const l of e.lines) {
        const account = accountById.get(l.account_id);
        if (!account) continue;
        const debitNormal = account.type === "asset" || account.type === "expense";
        const effect = Math.round((debitNormal ? l.debit - l.credit : l.credit - l.debit) * 100) / 100;
        const others = e.lines.filter((x: any) => x.id !== l.id).map((x: any) => x.account_name);
        out.push({
          accountId: l.account_id,
          effect,
          t: {
            id: -l.id,
            journal: e,
            date: e.date,
            party: l.party ? { name: l.party } : null,
            description: l.description || e.memo,
            amount: effect,
            created_by: e.created_by,
            department_id: l.department_id,
            location_id: l.location_id,
            matched_count: 0,
            otherSide: others.length === 1 ? others[0] : `Split (${others.length})`,
          },
        });
      }
    }
    return out;
  }, [manual, accountById]);

  const manualRows = useMemo(() => {
    // Hand-made entries are never awaiting review or AI-booked.
    if (status !== "all" && status !== "confirmed") return [];
    const text = search.trim().toLowerCase();
    const wanted = new Set(applyFilters(allManualRows.map((r) => r.t), filters, accountById));
    return allManualRows.filter((r) => wanted.has(r.t) && (!text || `${r.t.description} ${r.t.party?.name || ""} ${r.t.journal.memo}`.toLowerCase().includes(text)));
  }, [allManualRows, filters, accountById, status, search]);

  useEffect(() => {
    // Keep the period's own keys (Kira' ?intervalCount=…&maxTime=…&activity=All, custom start/end) and replace
    // only the filters.
    const here = new URLSearchParams(window.location.search);
    const q = new URLSearchParams(toQuery(filters));
    for (const k of ["intervalCount", "maxTime", "ytd", "start", "end", "all", "activity"]) {
      const v = here.get(k);
      if (v !== null && !q.has(k)) q.set(k, v);
    }
    const query = q.toString();
    const url = window.location.pathname + (query ? `?${query}` : "");
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", url);
  }, [filters, start, end]);

  // Like a general ledger, each transaction shows under both accounts it touches: its category and its bank or card.
  const sections: Section[] = useMemo(() => {
    const map = new Map<number, { account: CategoryAccount; rows: { t: any; effect: number; side: Side }[] }>();
    const add = (account: CategoryAccount | undefined, t: any, effect: number, side: Side) => {
      if (!account) return;
      if (!map.has(account.id)) map.set(account.id, { account, rows: [] });
      map.get(account.id)!.rows.push({ t, effect, side });
    };
    for (const t of items) {
      const cat = accountById.get(t.category?.id || 0);
      add(cat, t, categoryEffect(t.amount, cat?.type), "category");
      const src = t.source_account ? accountById.get(t.source_account.id) : undefined;
      if (src) add(src, t, sourceEffect(t.amount, src.subtype), "source");
    }
    for (const r of manualRows) add(accountById.get(r.accountId), r.t, r.effect, "journal");
    // Newest first within each account, hand-made entries in among the bank transactions.
    for (const group of map.values()) if (group.rows.some((r) => r.side === "journal")) group.rows.sort((a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : 0));
    const groupIndex = (a: CategoryAccount) => GROUPS.findIndex((g) => g.key === groupOf(a));
    return [...map.values()]
      .filter((s) => !tickedIds.size || tickedIds.has(s.account.id))
      .sort((a, b) => groupIndex(a.account) - groupIndex(b.account) || byCode(a.account, b.account))
      .map(({ account, rows }) => {
        const s = summary[account.id];
        const sum = rows.reduce((x, r) => x + r.effect, 0);
        // A running balance only holds when these rows are all of the account's activity.
        // Status filters, search and hand-made journal entries break that, so show none.
        const complete = Boolean(s) && !filteredOut && Math.abs(sum - s.activity) < 0.01;
        let bal = complete ? s.opening : 0;
        const balances: number[] = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          bal = Math.round((bal + rows[i].effect) * 100) / 100;
          balances[i] = bal;
        }
        return {
          account,
          complete,
          total: s ? s.ending : Math.round(sum * 100) / 100,
          rows: rows.map((r, i) => ({ t: r.t, amount: r.effect, side: r.side, balance: complete ? balances[i] : null })),
        };
      });
  }, [items, accountById, summary, tickedIds, filteredOut, manualRows]);

  // Banks & Cards, as Kira has it (recorded 2026-11-15): one section per bank or card, each with its own
  // header (group, name and number with a link arrow, ending balance over "N Transactions", a menu) and a Balance column.
  const bankSections = useMemo(() => (isBanks ? sections.filter((s) => isSourceAccount(s.account)) : []), [isBanks, sections]);
  // The left pane's cards: bank accounts, then credit cards, each with its count for the period.
  const bankCards = useMemo(() => {
    if (!isBanks) return [];
    const list = [...accountById.values()].filter(isSourceAccount).sort(byCode);
    const count = (a: CategoryAccount) => bankSections.find((s) => s.account.id === a.id)?.rows.length ?? counts.get(a.id) ?? 0;
    return [
      { key: "bank", label: "Bank Accounts", Icon: Bank, accounts: list.filter((a) => a.subtype === "bank") },
      { key: "card", label: "Credit Cards", Icon: CreditCard01, accounts: list.filter((a) => a.subtype === "credit_card") },
    ]
      .map((g) => ({ ...g, rows: g.accounts.map((a) => ({ a, n: count(a) })).filter((x) => x.n > 0) }))
      .filter((g) => g.rows.length > 0);
  }, [isBanks, accountById, bankSections, counts]);
  const [activeBank, setActiveBank] = useState<number | null>(null);
  const [acctMenu, setAcctMenu] = useState<number | null>(null);
  const shownActive =
    activeBank != null && bankSections.some((s) => s.account.id === activeBank) ? activeBank : bankSections[0]?.account.id ?? null;
  function jumpToBank(id: number) {
    setActiveBank(id);
    const box = contentRef.current;
    const target = document.getElementById(`ld-sec-${id}`);
    if (box && target) box.scrollTo({ top: target.offsetTop, behavior: "smooth" });
  }
  // The card of the section at the top of the list is the active one, as the list scrolls.
  function spyBank() {
    const box = contentRef.current;
    if (!box || !isBanks) return;
    let current: number | null = bankSections[0]?.account.id ?? null;
    for (const sec of bankSections) {
      const el = document.getElementById(`ld-sec-${sec.account.id}`);
      if (el && el.offsetTop - 8 <= box.scrollTop) current = sec.account.id;
    }
    if (current !== activeBank) setActiveBank(current);
  }
  useEffect(() => {
    if (acctMenu == null) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest(".kbk-more-wrap")) setAcctMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAcctMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [acctMenu]);
  async function exportAccount(id: number, toVault: boolean) {
    setAcctMenu(null);
    if (!toVault) {
      window.location.href = `/api/ledger/export.csv?${new URLSearchParams({ start, end, account_id: String(id) })}`;
      return;
    }
    try {
      const doc = await exportLedgerToVault(start, end, id);
      if (onExported) onExported(doc.filename);
      else onChanged("Export complete");
    } catch (e: any) {
      onChanged(e?.message || "The export didn't finish.");
    }
  }

  // The flat list shows a running balance when exactly one bank or card is picked.
  const flatSource = useMemo(() => {
    const ids = [...tickedIds];
    if (ids.length !== 1) return null;
    const a = accountById.get(ids[0]);
    return isSourceAccount(a) ? sections.find((s) => s.account.id === a!.id) || null : null;
  }, [tickedIds, accountById, sections]);

  // Kira: as the list scrolls, the tree highlights the account whose section is at the top and scrolls itself to
  // keep that row in view.
  const treeRef = useRef<HTMLDivElement>(null);
  const spyTree = () => {
    const box = contentRef.current;
    if (!box || isBanks || !grouped) return;
    let current: string | null = null;
    for (const sec of sections) {
      const el = document.getElementById(`ld-sec-${sec.account.id}`);
      if (el && el.offsetTop - 8 <= box.scrollTop) current = `a:${sec.account.id}`;
    }
    current = current || (sections[0] ? `a:${sections[0].account.id}` : null);
    if (current && current !== focusKey) setFocusKey(current);
  };
  useEffect(() => {
    const tree = treeRef.current;
    if (!tree || !focusKey) return;
    const row = tree.querySelector<HTMLElement>(`[data-key="${focusKey}"]`);
    if (!row) return;
    const top = row.offsetTop - tree.offsetTop;
    const sticky = 56; // the group heading pinned at the top
    if (top - sticky < tree.scrollTop) tree.scrollTo({ top: Math.max(0, top - sticky), behavior: "smooth" });
    else if (top + row.offsetHeight > tree.scrollTop + tree.clientHeight) tree.scrollTo({ top: top + row.offsetHeight - tree.clientHeight + 8, behavior: "smooth" });
  }, [focusKey]);

  function focusNode(n: TreeNode) {
    if (!grouped || isBanks) {
      toggleTick(n);
      return;
    }
    setFocusKey(n.key);
    const box = contentRef.current;
    const ids = keysUnder(n).filter((k) => k.startsWith("a:"));
    const target = ids.map((k) => document.getElementById(`ld-sec-${k.slice(2)}`)).find(Boolean);
    if (box && target) box.scrollTo({ top: target.offsetTop - 8, behavior: "smooth" });
  }

  const prev = stepPeriod(period, -1);
  const prevLabel = periodLabel(prev).filter(Boolean).join(" ");
  const anyFilter = ticked.size > 0 || filteredOut;

  function clearFilters() {
    setTicked(new Set());
    setFilters(NO_FILTERS);
    setStatus("all");
    if (search) {
      setSearch("");
      setTimeout(load, 0);
    }
  }

  const isDateLocked = (d: string) => periods.some((m) => m.closed && d >= m.start && d <= m.end);

  // ---------------------------------------------------------------- picker options
  // Account lists are grouped under the eight kinds of account and can be searched.
  const depthOf = (a: CategoryAccount): number => {
    let d = 0;
    for (let p = a.parent_id ? accountById.get(a.parent_id) : undefined; p; p = p.parent_id ? accountById.get(p.parent_id) : undefined) d++;
    return d;
  };
  const groupedOptions = (pool: CategoryAccount[]): PickOption[] => {
    const out: PickOption[] = [];
    for (const g of GROUPS) {
      const list = pool.filter((a) => groupOf(a) === g.key).sort(byCode);
      if (!list.length) continue;
      const settings = groupSettings[g.key];
      const name = settings?.name || g.name;
      const Glyph = groupGlyph(g.key, settings);
      out.push({ value: `group:${g.key}`, label: name, sub: settings?.code || undefined, header: true, icon: <Glyph width={20} height={20} /> });
      for (const a of list) {
        out.push({
          value: String(a.id),
          label: a.name,
          sub: [a.code, name].filter(Boolean).join(" - "),
          depth: 1 + depthOf(a),
          icon: <TypeIcon color={g.color} Icon={glyphFor(a)} size={24} glyph={16} />,
        });
      }
    }
    return out;
  };
  const usableAccounts = useMemo(
    () => accounts.filter((a: CategoryAccount) => a.active !== false && a.subtype !== "suspense"),
    [accounts]
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const categoryOptions: PickOption[] = useMemo(() => groupedOptions(usableAccounts), [usableAccounts, groupSettings]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sourceOptions: PickOption[] = useMemo(() => groupedOptions(usableAccounts.filter(isSourceAccount)), [usableAccounts, groupSettings]);
  const partyOptions: PickOption[] = useMemo(() => {
    const names = new Set(parties);
    (data.items || []).forEach((t: any) => t.party?.name && names.add(t.party.name));
    return [...names]
      .sort((a, b) => a.localeCompare(b))
      .map((p) => ({ value: p, label: p, icon: <Building02 width={18} height={18} className="cm-pick-glyph" /> }));
  }, [parties, data.items]);
  // Untagged reads "None", as on Kira.
  const noneFirst = (opts: PickOption[]) => opts.map((o) => (o.value ? o : { ...o, label: "None" }));
  const departmentOptions = useMemo(() => noneFirst(dimensionOptions(departments, "department")), [departments]);
  const locationOptions = useMemo(() => noneFirst(dimensionOptions(locations, "location")), [locations]);

  // ---------------------------------------------------------------- selecting rows in Edit mode
  // Each row is picked on its own: a transaction picked under its bank isn't picked under its category.
  const [selected, setSelected] = useState<Map<string, Picked>>(new Map());
  const [bulkMode, setBulkMode] = useState<"edit" | "comment">("edit");
  const [bulk, setBulk] = useState<Record<BulkField, string>>(NO_BULK);
  const [opened, setOpened] = useState<Record<"move" | "department" | "location", boolean>>({ move: false, department: false, location: false });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [matching, setMatching] = useState(false);
  // How many of the picked transactions a bulk change would file to the account they came from.
  const [conflict, setConflict] = useState(0);
  const [unmatching, setUnmatching] = useState(false);
  const [note, setNote] = useState("");
  const [team, setTeam] = useState<{ id: number; name: string }[]>([]);
  const [assignee, setAssignee] = useState<{ id: number; name: string } | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignQuery, setAssignQuery] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const [staged, setStaged] = useState<Map<number, Staged>>(new Map());
  // A category being made from a dropdown, and where it goes once it exists.
  const [creating, setCreating] = useState<{ name: string; use: (id: number) => void } | null>(null);
  const [barBox, setBarBox] = useState<{ left: number; width: number } | null>(null);

  const ownOf = (t: any, side: Side): number => (side === "source" ? t.source_account?.id : t.category?.id || 0);
  const otherOf = (t: any, side: Side): number => (side === "source" ? t.category?.id || 0 : t.source_account?.id);
  // Apply changes this many transactions at a time; the rest stay picked for the next round.
  const BULK_LIMIT = 200;
  const pickKey = (section: string, t: any) => `${section}:${t.id}`;
  const picks = [...selected.values()];
  // Each transaction once, in the order its first row was picked.
  const distinct: any[] = [...new Map(picks.map((p) => [p.t.id, p.t])).values()];

  function clearSelection() {
    setSelected(new Map());
  }
  useEffect(() => {
    if (!editMode) {
      clearSelection();
      setStaged(new Map());
    }
  }, [editMode]);

  // Each staged field is kept only while it differs from what's saved.
  function stage(t: any, change: Staged) {
    setStaged((prev) => {
      const next = new Map(prev);
      const merged: Staged = { ...(next.get(t.id) || {}), ...change };
      const saved: Staged = {
        party: t.party?.name || "",
        category: t.category?.id || 0,
        source: t.source_account?.id,
        department_id: t.department_id ?? null,
        location_id: t.location_id ?? null,
      };
      (Object.keys(merged) as (keyof Staged)[]).forEach((k) => {
        if (merged[k] === saved[k]) delete merged[k];
      });
      if (Object.keys(merged).length) next.set(t.id, merged);
      else next.delete(t.id);
      return next;
    });
  }
  const shown = (t: any): any => {
    const s = staged.get(t.id);
    if (!s) return t;
    const acct = (id?: number) => (id ? accountById.get(id) : undefined);
    return {
      ...t,
      party: s.party !== undefined ? { ...(t.party || {}), name: s.party, color: t.party?.color } : t.party,
      category: s.category !== undefined ? { id: s.category, name: acct(s.category)?.name || "New category" } : t.category,
      source_account: s.source !== undefined ? { id: s.source, name: acct(s.source)?.name || "" } : t.source_account,
      department_id: s.department_id !== undefined ? s.department_id : t.department_id,
      location_id: s.location_id !== undefined ? s.location_id : t.location_id,
    };
  };
  const [applyingStaged, setApplyingStaged] = useState(false);
  async function applyStaged() {
    setApplyingStaged(true);
    let done = 0;
    try {
      for (const [id, s] of staged) {
        const body: Record<string, unknown> = {};
        if (s.party) body.party_name = s.party;
        if (s.category !== undefined) body.category_account_id = s.category;
        if (s.source !== undefined) body.source_account_id = s.source;
        if (s.department_id !== undefined) body.department_id = s.department_id;
        if (s.location_id !== undefined) body.location_id = s.location_id;
        body.confirm = "category_account_id" in body;
        await updateTransaction(id, body);
        done++;
      }
      onChanged(`Updated ${done} ${done === 1 ? "transaction" : "transactions"}.`);
      setStaged(new Map());
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't save those changes.");
    } finally {
      setApplyingStaged(false);
      load();
    }
  }
  // Adding a category from a list opens the New Category form with the typed name.
  const createCategory = (use: (id: number) => void) => (name: string) => setCreating({ name, use });
  // Departments and locations can be added from their lists too, with the Departments page's form.
  const [creatingDim, setCreatingDim] = useState<{ kind: DimensionKind; name: string; use: (id: number) => void } | null>(null);
  const createDimension = (kind: DimensionKind, use: (id: number) => void) => (name: string) => setCreatingDim({ kind, name, use });
  // Rows that left the list (deleted, or another period) drop out of the selection.
  useEffect(() => {
    const ids = new Set((data.items || []).map((t: any) => t.id));
    setSelected((prev) => {
      const next = new Map([...prev].filter(([, p]) => ids.has(p.t.id)));
      return next.size === prev.size ? prev : next;
    });
  }, [data.items]);

  // What the bar starts with: the value the picked rows share, or "Multiple".
  const prefill: Record<BulkField, string> = useMemo(() => {
    const list = [...selected.values()];
    const shared = (values: string[]) => (new Set(values).size === 1 ? values[0] : MULTI);
    return {
      party: shared(list.map((p) => p.t.party?.name || "")),
      category: shared(list.map((p) => String(otherOf(p.t, p.side) ?? ""))),
      move: shared(list.map((p) => String(ownOf(p.t, p.side) ?? ""))),
      department: shared(list.map((p) => (p.t.department_id ? String(p.t.department_id) : ""))),
      location: shared(list.map((p) => (p.t.location_id ? String(p.t.location_id) : ""))),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  useEffect(() => {
    setBulk(prefill);
    if (!selected.size) {
      setBulkMode("edit");
      setOpened({ move: false, department: false, location: false });
      setAssignee(null);
      setAssignOpen(false);
    }
  }, [prefill, selected.size]);

  // The bar's contents line up with the Ledger card, as Kira lines them up with its own.
  useEffect(() => {
    if (!selected.size && !staged.size) return;
    const measure = () => {
      const host = mainRef.current?.parentElement;
      if (!host) return;
      const r = host.getBoundingClientRect();
      setBarBox({ left: r.left, width: r.width });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [selected.size > 0 || staged.size > 0, paneOpen]);

  const canPick = (t: any) => !t.journal && !isDateLocked(t.date);
  function toggleRow(section: string, r: Row) {
    const key = pickKey(section, r.t);
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(key)) next.delete(key);
      else next.set(key, { t: r.t, amount: r.amount, side: r.side });
      return next;
    });
  }
  // The heading box picks the whole section, or clears it when it's all picked already.
  function toggleSection(section: string, rows: Row[]) {
    const open = rows.filter((r) => canPick(r.t));
    const all = open.length > 0 && open.every((r) => selected.has(pickKey(section, r.t)));
    setSelected((prev) => {
      const next = new Map(prev);
      open.forEach((r) => (all ? next.delete(pickKey(section, r.t)) : next.set(pickKey(section, r.t), { t: r.t, amount: r.amount, side: r.side })));
      return next;
    });
  }

  const changed = (f: BulkField) => bulk[f] !== prefill[f] && bulk[f] !== MULTI;
  const bulkReady = BULK_FIELDS.some(changed);
  const bulkTotal = Math.round(picks.reduce((s, p) => s + p.amount, 0) * 100) / 100;

  async function applyBulk(anyway = false) {
    const batch = new Set<number>(distinct.slice(0, BULK_LIMIT).map((t) => t.id));
    const bodies = new Map<number, Record<string, unknown>>();
    let skipped = 0;
    const clashing = new Set<number>();
    for (const p of picks) {
      const t = p.t;
      if (!batch.has(t.id)) continue;
      const body = bodies.get(t.id) || {};
      let missed = false;
      if (changed("party") && bulk.party) body.party_name = bulk.party;
      // Category is the row's other side; Move to is the account the row sits under.
      const setSide = (side: "own" | "other", target: number) => {
        const sourceSide = (side === "own") === (p.side === "source");
        if (sourceSide) {
          if (isSourceAccount(accountById.get(target))) body.source_account_id = target;
          else missed = true;
        } else {
          body.category_account_id = target;
          // The account it came from: that puts the account on both sides, so it is asked about first.
          if (target === t.source_account?.id) {
            body.allow_same_account = true;
            clashing.add(t.id);
          }
        }
      };
      if (changed("category") && bulk.category) setSide("other", Number(bulk.category));
      if (changed("move") && bulk.move) setSide("own", Number(bulk.move));
      if (changed("department")) body.department_id = bulk.department ? Number(bulk.department) : null;
      if (changed("location")) body.location_id = bulk.location ? Number(bulk.location) : null;
      if (missed) skipped++;
      bodies.set(t.id, body);
    }
    // The same category on both sides: ask first, as a change like that is usually a slip.
    if (clashing.size && !anyway) return setConflict(clashing.size);
    setConflict(0);
    setBulkBusy(true);
    let done = 0;
    try {
      // Every change goes in one request, and what they teach is learned once.
      const updates = [...bodies].filter(([, body]) => Object.keys(body).length).map(([id, body]) => ({ id, ...body, confirm: "category_account_id" in body }));
      if (updates.length) await updateTransactions(updates);
      done = updates.length;
      onChanged(`Updated ${done} ${done === 1 ? "transaction" : "transactions"}${skipped ? `; ${skipped} couldn't take that change` : ""}.`);
      if (distinct.length > BULK_LIMIT) setSelected((prev) => new Map([...prev].filter(([, p]) => !batch.has(p.t.id))));
      else clearSelection();
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't update the transactions.");
    } finally {
      setBulkBusy(false);
      load();
    }
  }

  // Match: two records of the same money movement, such as one transfer seen from both banks.
  const cents = (n: number) => Math.round(Math.abs(n) * 100);
  // Two records from one bank or card feed are two movements of money, never one seen twice.
  // One entered by hand has no feed, so it can match anything of its amount.
  const sharesFeed = (() => {
    const seen = new Set<number>();
    return distinct.some((t) => !t.created_by && t.source_account && (seen.has(t.source_account.id) || (seen.add(t.source_account.id), false)));
  })();
  const matchProblem =
    distinct.length < 2
      ? "At least two transactions are needed to match."
      : distinct.some((t) => cents(t.amount) !== cents(distinct[0].amount))
      ? "Transactions with different amounts can't be matched to one another."
      : sharesFeed
      ? "Transactions with the same source account can't be matched to one another."
      : "";
  const matchStamps = distinct.map((t) => Date.parse(`${t.date}T00:00:00`));
  const daysApart = matchStamps.length > 1 ? Math.round((Math.max(...matchStamps) - Math.min(...matchStamps)) / 86400000) : 0;
  async function matchPicked() {
    setBulkBusy(true);
    try {
      // Each of the others joins the first, which is the one that stays.
      for (const other of distinct.slice(1)) await matchTransactions(distinct[0].id, { other_id: other.id });
      onChanged("Transactions matched.");
      clearSelection();
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't match those transactions.");
    } finally {
      setMatching(false);
      setBulkBusy(false);
      load();
    }
  }

  // A transaction made by matching can be split back into the ones it came from.
  const canUnmatch = distinct.length === 1 && (distinct[0].matched_count || 0) > 0;
  async function unmatchPicked() {
    setBulkBusy(true);
    try {
      await unmatchTransaction(distinct[0].id);
      onChanged("Transactions unmatched.");
      clearSelection();
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't unmatch that transaction.");
    } finally {
      setUnmatching(false);
      setBulkBusy(false);
      load();
    }
  }

  function startComment() {
    const out = distinct.every((t) => t.amount < 0);
    const into = distinct.every((t) => t.amount > 0);
    setNote(out ? "What's this expense for?" : into ? "What's this payment for?" : "What are these for?");
    setBulkMode("comment");
    if (!team.length) listTeam().then(setTeam).catch(() => undefined);
  }
  async function sendComments() {
    const text = note.trim();
    if (!text) return;
    setBulkBusy(true);
    try {
      for (const t of distinct) {
        await commentOnTransaction(t.id, { text, assignee_id: assignee?.id ?? null });
      }
      onChanged(`Sent ${distinct.length} ${distinct.length === 1 ? "message" : "messages"}${assignee ? ` to ${assignee.name}` : ""}.`);
      clearSelection();
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't send the message.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function deleteBulk() {
    setBulkBusy(true);
    let n = 0;
    try {
      for (const t of distinct) {
        await deleteTransaction(t.id);
        n++;
      }
      onChanged(`Deleted ${n} ${n === 1 ? "transaction" : "transactions"}.`);
    } catch (e) {
      onChanged(e instanceof Error ? e.message : "Couldn't delete the transactions.");
    } finally {
      setDeleting(false);
      setBulkBusy(false);
      clearSelection();
      load();
    }
  }

  // ---------------------------------------------------------------- cells
  const partyCell = (raw: any, editable: boolean) => {
    const t = shown(raw);
    const name = t.party?.name || "";
    const flag = t.flags?.includes("duplicate") && <em className="ld-flag">Duplicate?</em>;
    if (editable) {
      return (
        <div className="ld-pick" onClick={(e) => e.stopPropagation()}>
          <Picker
            label={`Party for ${shortDate(t.date)}`}
            value={name}
            searchable
            options={(partyOptions.some((o) => o.value === name) || !name ? partyOptions : [...partyOptions, { value: name, label: name, icon: <Building02 width={18} height={18} className="cm-pick-glyph" /> }]).map((o) =>
              o.value === name ? { ...o, sub: t.raw_description } : o
            )}
            placeholder={NO_PARTY}
            onChange={(v) => stage(raw, { party: v })}
            onCreate={(v) => stage(raw, { party: v })}
          />
        </div>
      );
    }
    return (
      <span className="ld-party">
        {t.party ? (
          <span className="ld-party-logo" style={{ background: t.party.color || "#98a4bf" }}>
            {t.party.name.charAt(0).toUpperCase()}
          </span>
        ) : (
          <span className="ld-party-logo none">
            <Building02 width={16} height={16} />
          </span>
        )}
        <span className="ld-party-text">
          <b>
            {t.party?.name || t.description || NO_PARTY}
            {flag}
          </b>
          <small>{t.raw_description}</small>
        </span>
      </span>
    );
  };

  const sourceCell = (t: any) => {
    if (t.created_by) {
      return (
        <span className="ld-src">
          <span className="ld-src-user" title={`Entered by ${t.created_by}`}>
            {t.created_by[0].toUpperCase()}
          </span>
        </span>
      );
    }
    const meta = AI_SOURCE_META[t.ai_source] || AI_SOURCE_META.none;
    const src = t.source_account ? accountById.get(t.source_account.id) : undefined;
    const SrcIcon = src?.subtype === "credit_card" ? CreditCard01 : Bank;
    return (
      <span className="ld-src">
        <span className="ld-src-bank" title={`From ${t.source_account?.name || "a bank feed"}`}>
          <SrcIcon width={14} height={14} />
        </span>
        {(t.matched_count || 0) > 0 && (
          <span className="ld-src-bank twin" title={`Matched with ${t.matched_count} more ${t.matched_count === 1 ? "record" : "records"}`}>
            <SrcIcon width={14} height={14} />
          </span>
        )}
        <span className={`ld-src-ai ${meta.dot}`} title={`${meta.label} · ${Math.round((t.confidence || 0) * 100)}% sure`}>
          <Stars02 width={12} height={12} />
        </span>
      </span>
    );
  };

  // The Category column shows each row's other side: the category under a bank, the bank under a category.
  const categoryCell = (raw: any, side: Side, editable: boolean, review: boolean) => {
    const t = shown(raw);
    const otherId = otherOf(t, side);
    const other = accountById.get(otherId);
    const flagged = review && side === "source";
    if (editable) {
      const onSource = side === "category";
      return (
        <div className={`ld-pick cat ${flagged ? "review" : ""}`} onClick={(e) => e.stopPropagation()}>
          <Picker
            label={`Category for ${shortDate(t.date)}`}
            value={otherId ? String(otherId) : ""}
            searchable
            // A transaction can't be filed against the bank or card it came from.
            options={onSource ? sourceOptions : categoryOptions.filter((o) => o.value !== String(t.source_account?.id))}
            placeholder="Uncategorized"
            onChange={(v) => stage(raw, onSource ? { source: Number(v) } : { category: Number(v) })}
            // New categories can be added here; a bank or card can't be made from a row.
            onCreate={onSource ? undefined : createCategory((id) => stage(raw, { category: id }))}
          />
        </div>
      );
    }
    const Glyph: Svg = other && otherId ? glyphFor(other) : GROUP.opex.RowIcon;
    return (
      <span className={`ld-cat ${flagged ? "review" : ""}`}>
        <Glyph width={18} height={18} />
        <span>{otherId ? other?.name : "Uncategorized"}</span>
      </span>
    );
  };

  const tagCell = (raw: any, field: "department_id" | "location_id", rows: Dimension[], editable: boolean) => {
    const t = shown(raw);
    const value: number | null = t[field] ?? null;
    const isDept = field === "department_id";
    if (editable) {
      return (
        <div className="ld-pick" onClick={(e) => e.stopPropagation()}>
          <Picker
            label={`${isDept ? "Department" : "Location"} for ${shortDate(t.date)}`}
            value={value ? String(value) : ""}
            searchable
            options={isDept ? departmentOptions : locationOptions}
            placeholder="None"
            onChange={(v) => stage(raw, { [field]: v ? Number(v) : null })}
            onCreate={createDimension(isDept ? "department" : "location", (id) => stage(raw, { [field]: id }))}
          />
        </div>
      );
    }
    const name = rows.find((r) => r.id === value)?.name;
    const Icon = isDept ? Dataflow04 : MarkerPin01;
    return (
      <span className={`ld-cat ${name ? "" : "none"}`}>
        <Icon width={16} height={16} />
        <span>{name || "None"}</span>
      </span>
    );
  };

  // Rows can be ticked in Edit mode, except while row edits wait to be applied.
  const showChecks = editMode && staged.size === 0;
  const showCategory = columns === "category" || columns === "all";
  const showDepartment = columns === "department" || columns === "all";
  const showLocation = columns === "location" || columns === "all";

  // A line of a hand-made entry: read here, changed on the entry's own page.
  const journalRow = (r: Row, section: string, type: string | undefined, withBalance: boolean) => {
    const t = r.t;
    const dimension = (list: Dimension[], id: number | null) => list.find((d) => d.id === id)?.name || "";
    return (
      <tr key={`${section}-j${t.id}`} className="journal" onClick={() => onOpenJournal?.(t.journal.id)}>
        {showChecks && <td className="ld-check" />}
        <td className="ld-date">{shortDate(t.date)}</td>
        <td>
          <span className="ld-jparty">
            <b>{t.party?.name || NO_PARTY}</b>
            {t.description && <small>{t.description}</small>}
          </span>
        </td>
        <td>{sourceCell(t)}</td>
        {showCategory && <td className="ld-jother">{t.otherSide}</td>}
        {showDepartment && <td className="ld-jother">{dimension(departments, t.department_id)}</td>}
        {showLocation && <td className="ld-jother">{dimension(locations, t.location_id)}</td>}
        <td className="num ld-amount" style={{ color: amountColor(r.amount, type) }}>
          {fmtCurrency(r.amount)}
        </td>
        {withBalance && <td className="num ld-balance">{r.balance == null ? "–" : fmtCurrency(r.balance)}</td>}
        <td className="ld-go">
          <ChevronRight width={16} height={16} />
        </td>
      </tr>
    );
  };

  const renderRow = (r: Row, section: string, type: string | undefined, withBalance: boolean) => {
    if (r.t.journal) return journalRow(r, section, type, withBalance);
    const t = r.t;
    const review = t.status === "needs_review";
    // While rows are picked, the bar does the editing and the rows just show their values.
    const editable = editMode && !isDateLocked(t.date) && selected.size === 0;
    const isPicked = selected.has(pickKey(section, t));
    return (
      <tr
        key={`${section}-${t.id}`}
        className={`${review ? "review" : ""} ${isPicked ? "picked" : ""} ${staged.has(t.id) ? "staged" : ""}`}
        onClick={() => onInspectTxn(t.id)}
      >
        {showChecks && (
          <td className="ld-check" onClick={(e) => e.stopPropagation()}>
            {canPick(t) && (
              <Check checked={isPicked} onChange={() => toggleRow(section, r)} label={`Select ${t.party?.name || t.description || "transaction"} on ${shortDate(t.date)}`} />
            )}
          </td>
        )}
        <td className="ld-date">{shortDate(t.date)}</td>
        <td>{partyCell(t, editable)}</td>
        <td>{sourceCell(t)}</td>
        {showCategory && <td>{categoryCell(t, r.side, editable, review)}</td>}
        {showDepartment && <td>{tagCell(t, "department_id", departments, editable)}</td>}
        {showLocation && <td>{tagCell(t, "location_id", locations, editable)}</td>}
        <td className="num ld-amount" style={{ color: amountColor(r.amount, type) }}>
          <button
            type="button"
            className={`ld-copy-amt ${copied === `${t.id}:${r.side}` ? "done" : ""}`}
            title={copied === `${t.id}:${r.side}` ? "Copied" : "Copy amount"}
            aria-label="Copy amount"
            onClick={(e) => {
              e.stopPropagation();
              navigator.clipboard?.writeText(r.amount.toFixed(2)).then(() => {
                setCopied(`${t.id}:${r.side}`);
                setTimeout(() => setCopied((now) => (now === `${t.id}:${r.side}` ? null : now)), 1200);
              });
            }}
          >
            {copied === `${t.id}:${r.side}` ? <CheckMark size={14} /> : <Copy size={14} />}
          </button>
          {fmtCurrency(r.amount)}
        </td>
        {withBalance && <td className="num ld-balance">{r.balance == null ? "–" : fmtCurrency(r.balance)}</td>}
        <td className="ld-go">
          <ChevronRight width={16} height={16} />
        </td>
      </tr>
    );
  };

  const switcher = (
    <ColumnSwitch
      value={columns}
      hasDepartments={departments.length > 0}
      hasLocations={locations.length > 0}
      onChange={cols.choose}
      onShowAll={cols.showAll}
      expanded={cols.expanded}
    />
  );

  const colgroup = (withBalance: boolean) => (
    <colgroup>
      {showChecks && <col className="c-check" />}
      <col className="c-date" />
      <col className="c-party" />
      <col className="c-src" />
      {showCategory && <col className="c-cat" />}
      {showDepartment && <col className="c-tag" />}
      {showLocation && <col className="c-tag" />}
      <col className="c-num" />
      {withBalance && <col className="c-num" />}
      <col className="c-go" />
    </colgroup>
  );

  const head = (withBalance: boolean, rows: Row[], section: string) => {
    const open = rows.filter((r) => canPick(r.t));
    const all = open.length > 0 && open.every((r) => selected.has(pickKey(section, r.t)));
    return (
      <thead>
        <tr>
          {showChecks && (
            <th className="ld-check">
              {open.length > 0 && <Check checked={all} onChange={() => toggleSection(section, rows)} label="Select all of these" />}
            </th>
          )}
          <th>Date</th>
          <th>Party</th>
          <th>Source</th>
          {showCategory && <th className="ld-colhead">{switcher}</th>}
          {showDepartment && <th className={columns === "all" ? "" : "ld-colhead"}>{columns === "all" ? "Department" : switcher}</th>}
          {showLocation && <th className={columns === "all" ? "" : "ld-colhead"}>{columns === "all" ? "Location" : switcher}</th>}
          <th className="num">Amount</th>
          {withBalance && <th className="num">Balance</th>}
          <th />
        </tr>
      </thead>
    );
  };

  const table = (rows: Row[], type: string | undefined, withBalance: boolean, section: string) => (
    <table className={`ld-table ${editMode ? "editing" : ""} ${columns === "all" ? "all" : ""}`}>
      {colgroup(withBalance)}
      {head(withBalance, rows, section)}
      <tbody>{rows.map((r) => renderRow(r, section, type, withBalance))}</tbody>
    </table>
  );

  // ---------------------------------------------------------------- lookup rows
  const anyTicked = ticked.size > 0;
  const treeRow = (n: TreeNode, depth: number): React.ReactNode => {
    const isFolded = folded.has(n.key) && !lookupText;
    const hasKids = n.children.length > 0;
    const fold = (e: React.MouseEvent) => {
      e.stopPropagation();
      setFolded((s) => {
        const next = new Set(s);
        if (next.has(n.key)) next.delete(n.key);
        else next.add(n.key);
        return next;
      });
    };
    const caret = hasKids && (
      <button type="button" className="ld-caret" aria-label={isFolded ? `Expand ${n.name}` : `Collapse ${n.name}`} aria-expanded={!isFolded} onClick={fold}>
        <DSvgChevronDownSolid size={16} className="ld-caret-ico" />
      </button>
    );
    return (
      <React.Fragment key={n.key}>
        <div data-key={n.key} className={`ld-node ${n.kind} ${focusKey === n.key ? "on" : ""} ${isFolded ? "folded" : ""}`} style={{ paddingLeft: depth * 20 }}>
          <span className="ld-node-lead">
            {n.kind === "group" ? (
              <>
                <span className="ld-square" style={{ background: GROUP[n.group].color }} />
                {caret}
              </>
            ) : (
              caret
            )}
          </span>
          <div
            className={`ld-node-main ${n.code ? "" : "solo"}`}
            role="button"
            tabIndex={0}
            title={n.name}
            onClick={() => focusNode(n)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                focusNode(n);
              }
            }}
          >
            <span className="ld-node-name">{n.name}</span>
            {n.code && <span className="ld-node-code">{n.code}</span>}
          </div>
          <span className={`ld-node-end ${anyTicked ? "picking" : ""}`}>
            <span className="ld-count">{n.count > 0 ? n.count : ""}</span>
            <span className="ld-node-check">
              <Check checked={ticked.has(n.key)} onChange={() => toggleTick(n)} label={`Show only ${n.name}`} />
            </span>
          </span>
        </div>
        {!isFolded && n.children.map((c) => treeRow(c, depth + 1))}
      </React.Fragment>
    );
  };

  const chipIcon = (n: TreeNode): Svg => {
    if (n.kind === "group") return groupGlyph(n.group, groupSettings[n.group]);
    const a = accountById.get(n.id!);
    return a ? glyphFor(a) : GROUP.opex.RowIcon;
  };

  // ---------------------------------------------------------------- page
  const empty = !loading && items.length === 0 && manualRows.length === 0;
  const n = distinct.length;
  const plural = (word: string, count: number) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const fieldPicker = (field: BulkField, label: string, options: PickOption[], fallback: string, startOpen = false) => (
    <label className="ld-bulk-field" key={field}>
      <span>{label}</span>
      <Picker
        label={label}
        value={bulk[field]}
        options={options}
        searchable
        startOpen={startOpen}
        placeholder={bulk[field] === MULTI ? "Multiple" : fallback}
        onChange={(v) => setBulk((b) => ({ ...b, [field]: v }))}
        onCreate={
          field === "party"
            ? (v) => setBulk((b) => ({ ...b, party: v }))
            : field === "category" || field === "move"
            ? createCategory((id) => setBulk((b) => ({ ...b, [field]: String(id) })))
            : createDimension(field as DimensionKind, (id) => setBulk((b) => ({ ...b, [field]: String(id) })))
        }
      />
    </label>
  );
  const tool = (label: string, Icon: typeof Trash01, onClick: () => void, problem = "") => (
    <button
      type="button"
      className={`ld-tool ${problem ? "off" : ""}`}
      data-tip={problem ? `${label} not available: ${problem}` : label}
      aria-label={label}
      aria-disabled={Boolean(problem) || undefined}
      onClick={() => !problem && onClick()}
    >
      <Icon width={20} height={20} />
    </button>
  );
  const teamShown = team.filter((p) => p.name.toLowerCase().includes(assignQuery.trim().toLowerCase()));

  const bulkBar = editMode && selected.size > 0 && (
    <div className="ld-bulk-host">
      <div className="ld-bulk-band" role="toolbar" aria-label="Change the selected transactions">
        <div className="ld-bulk-inner" style={barBox ? { left: barBox.left, width: barBox.width } : undefined}>
          {bulkMode === "edit" ? (
            <>
              {fieldPicker("party", "Party", partyOptions, NO_PARTY)}
              {fieldPicker("category", "Category", categoryOptions, "Uncategorized")}
              {opened.move && fieldPicker("move", "Move to", categoryOptions, "Category…", true)}
              {opened.department && fieldPicker("department", "Department", departmentOptions, "None", true)}
              {opened.location && fieldPicker("location", "Location", locationOptions, "None", true)}
              <div className="ld-bulk-tools">
                {!opened.move && tool("Move to", FolderDownload, () => setOpened((o) => ({ ...o, move: true })))}
                {departments.length > 0 && !opened.department && tool("Department", Dataflow04, () => setOpened((o) => ({ ...o, department: true })))}
                {locations.length > 0 && !opened.location && tool("Location", MarkerPin01, () => setOpened((o) => ({ ...o, location: true })))}
                {tool("Comment on these transactions", MessageTextSquare01, startComment)}
                {selected.size >= 2 && tool("Match", LayersTwo01, () => setMatching(true), matchProblem)}
                {selected.size === 1 && canUnmatch && tool("Unmatch", LayersTwo01, () => setUnmatching(true))}
                {tool("Delete the selected transactions", Trash01, () => setDeleting(true))}
              </div>
              <span className="ld-bulk-total">
                <b>Total:</b> {fmtCurrency(bulkTotal)}
              </span>
              <button type="button" className="ld-bulk-x" data-tip="Cancel these changes" aria-label="Cancel these changes" onClick={clearSelection}>
                <XClose width={20} height={20} />
              </button>
              <button type="button" className="ld-bulk-apply" disabled={!bulkReady || bulkBusy} onClick={() => applyBulk()}>
                <ZapFast width={20} height={20} /> Apply to {Math.min(selected.size, BULK_LIMIT)}
              </button>
            </>
          ) : (
            <form
              className="ld-bulk-comment"
              onSubmit={(e) => {
                e.preventDefault();
                sendComments();
              }}
            >
              <label className="ld-bulk-note">
                <Stars02 width={16} height={16} />
                <input autoFocus value={note} maxLength={2000} aria-label="Message" onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="ld-assign">
                <label className="ld-assign-toggle">
                  <Check
                    checked={Boolean(assignee) || assignOpen}
                    onChange={() => {
                      if (assignee) {
                        setAssignee(null);
                        setAssignOpen(false);
                      } else setAssignOpen((v) => !v);
                    }}
                    label="Assign to someone"
                  />
                  <span>{assignee ? `Assigned to ${assignee.name}` : "Assign to someone…"}</span>
                </label>
                {assignOpen && !assignee && (
                  <div className="ld-assign-list" role="listbox" aria-label="Teammates">
                    <div className="cm-pick-search">
                      <SearchMd width={16} height={16} />
                      <input autoFocus value={assignQuery} placeholder="Find a teammate…" aria-label="Find a teammate" onChange={(e) => setAssignQuery(e.target.value)} />
                    </div>
                    {teamShown.map((p) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        key={p.id}
                        className="cm-pick-option"
                        onClick={() => {
                          setAssignee(p);
                          setAssignOpen(false);
                          setAssignQuery("");
                        }}
                      >
                        <span className="ld-avatar">{p.name.charAt(0).toUpperCase()}</span>
                        <span>
                          <span className="cm-pick-label">{p.name}</span>
                        </span>
                      </button>
                    ))}
                    {teamShown.length === 0 && <div className="cm-pick-note">No one matches.</div>}
                  </div>
                )}
              </div>
              <span className="cm-spacer" />
              <button type="button" className="ld-bulk-x" data-tip="Cancel" aria-label="Cancel and clear the selection" onClick={clearSelection}>
                <XClose width={20} height={20} />
              </button>
              <button type="submit" className="ld-bulk-apply" disabled={!note.trim() || bulkBusy}>
                <Send01 width={18} height={18} /> Send {plural("Message", n)}
              </button>
            </form>
          )}
        </div>
        {bulkMode === "edit" && distinct.length > BULK_LIMIT && (
          <p className="ld-bulk-limit" role="status">
            <b>Bulk actions limit reached</b> You can edit up to 200 transactions at a time. Apply this batch, then repeat for the ones still selected.
          </p>
        )}
      </div>
    </div>
  );

  const n2 = staged.size;
  const stagedBar = editMode && n2 > 0 && selected.size === 0 && (
    <div className="ld-bulk-host">
      <div className="ld-bulk-band" role="toolbar" aria-label="Unsaved changes">
        <div className="ld-bulk-inner" style={barBox ? { left: barBox.left, width: barBox.width } : undefined}>
          <span className="ld-staged-note">
            <Pencil01 width={20} height={20} /> Editing {n2} {n2 === 1 ? "transaction" : "transactions"}…
          </span>
          <span className="cm-spacer" />
          <button type="button" className="cm-btn-ghost ld-staged-cancel" onClick={() => setStaged(new Map())} disabled={applyingStaged}>
            Cancel
          </button>
          <button type="button" className="ld-bulk-apply" onClick={applyStaged} disabled={applyingStaged}>
            <ZapFast width={20} height={20} /> Apply {n2}
          </button>
        </div>
      </div>
    </div>
  );
  const newCategory = creating && (
    <NewCategoryDialog
      name={creating.name}
      accounts={accounts}
      groupSettings={groupSettings}
      onCancel={() => setCreating(null)}
      onError={(m) => onChanged(m)}
      onCreated={(created) => {
        creating.use(created.id);
        setCreating(null);
        onChanged("Category created.");
      }}
    />
  );

  const dialogs = (deleting || matching || unmatching || conflict > 0) && (
    <div className="ld-bulk-host ld-dialogs">
      {conflict > 0 && (
        <ConfirmDialog
          title="Category Conflict"
          body={`This update would cause a category to be used as both debit and credit on ${plural("transaction", conflict)}.`}
          confirmLabel="Proceed Anyway"
          busy={bulkBusy}
          onCancel={() => setConflict(0)}
          onConfirm={() => applyBulk(true)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${plural("Transaction", n)}`}
          body="This removes the selected transactions for good, from both accounts they were booked to."
          confirmLabel={`Delete ${plural("Transaction", n)}`}
          busy={bulkBusy}
          onCancel={() => setDeleting(false)}
          onConfirm={deleteBulk}
        />
      )}
      {unmatching && (
        <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !bulkBusy && setUnmatching(false)}>
          <div className="cm-modal ld-match" role="dialog" aria-modal="true" aria-labelledby="ld-unmatch-title">
            <div className="ld-match-body">
              <h3 id="ld-unmatch-title">
                <LayersTwo01 width={20} height={20} /> Unmatch transactions?
              </h3>
              <p>The transactions matched together are split apart again, and each is booked on its own.</p>
            </div>
            <div className="cm-confirm-foot">
              <button type="button" className="cm-btn-ghost" onClick={() => setUnmatching(false)} disabled={bulkBusy}>
                Cancel
              </button>
              <button type="button" className="cm-btn-primary" onClick={unmatchPicked} disabled={bulkBusy} autoFocus>
                Unmatch
              </button>
            </div>
          </div>
        </div>
      )}
      {matching && distinct.length >= 2 && (
        <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !bulkBusy && setMatching(false)}>
          <div className="cm-modal ld-match" role="dialog" aria-modal="true" aria-labelledby="ld-match-title">
            <div className="ld-match-body">
              <h3 id="ld-match-title">
                <LayersTwo01 width={20} height={20} /> Match transactions?
              </h3>
              <p>Matching makes these one transaction: the first stays and the duplicates are removed.</p>
              {daysApart >= 10 && (
                <p>
                  These transactions are dated up to <b>{daysApart} days apart</b>.
                </p>
              )}
              {distinct.map((t) => (
                <button type="button" key={t.id} className="ld-match-row" onClick={() => onInspectTxn(t.id)}>
                  <span className="ld-match-date">{new Date(`${t.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                  <span className="ld-party-logo none small">
                    <Building02 width={14} height={14} />
                  </span>
                  <span className="ld-match-name">{t.party?.name || t.description || NO_PARTY}</span>
                  <b>{fmtCurrency(Math.abs(t.amount))}</b>
                  <ChevronRight width={16} height={16} />
                </button>
              ))}
            </div>
            <div className="cm-confirm-foot">
              <button type="button" className="cm-btn-ghost" onClick={() => setMatching(false)} disabled={bulkBusy}>
                Cancel
              </button>
              <button type="button" className="cm-btn-primary" onClick={matchPicked} disabled={bulkBusy} autoFocus>
                Match
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Drawn at the top of the page, so its menus open above the Ledger's own bands. */}
      {bulkBar && createPortal(bulkBar, document.body)}
      {dialogs && createPortal(dialogs, document.body)}
      {stagedBar && createPortal(stagedBar, document.body)}
      {newCategory}
      {creatingDim && (
        <NewDimensionDialog
          kind={creatingDim.kind}
          name={creatingDim.name}
          onCancel={() => setCreatingDim(null)}
          onError={(m) => onChanged(m)}
          onCreated={(d) => {
            creatingDim.use(d.id);
            setCreatingDim(null);
            setDimVersion((v) => v + 1);
            onChanged(`${d.kind === "department" ? "Department" : "Location"} added.`);
          }}
        />
      )}
      {isBanks && (
        <aside className={`lg-pane ld-pane kbk-pane ${paneOpen ? "" : "closed"}`} aria-label="Bank and card accounts" aria-hidden={!paneOpen}>
          {bankCards.map((g) => (
            <div key={g.key} className="kbk-group">
              <div className="kbk-head">
                <g.Icon width={24} height={24} />
                {g.label}
              </div>
              {g.rows.map(({ a, n }) => (
                <button
                  type="button"
                  key={a.id}
                  className={`kbk-card ${shownActive === a.id ? "active" : ""}`}
                  aria-current={shownActive === a.id ? "true" : undefined}
                  onClick={() => jumpToBank(a.id)}
                >
                  {a.subtype === "credit_card" ? <CreditCard01 width={24} height={24} /> : <Bank width={24} height={24} />}
                  <span className="kbk-card-name">{a.name}</span>
                  <span className="kbk-card-count">{n}</span>
                </button>
              ))}
            </div>
          ))}
          {bankCards.length === 0 && <p className="ld-tree-none">No activity this period.</p>}
        </aside>
      )}
      {!isBanks && (
        <aside className={`lg-pane ld-pane ${paneOpen ? "" : "closed"}`} aria-hidden={!paneOpen}>
          <div className="ld-lookup">
            <label>
              <Search size={16} strokeWidth={1.7} />
              <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Lookup…" aria-label="Look up an account" />
              {lookup && (
                <button type="button" className="ld-lookup-clear" aria-label="Clear lookup" onClick={() => setLookup("")}>
                  <XClose width={14} height={14} />
                </button>
              )}
            </label>
          </div>
          <div className="ld-tree" ref={treeRef}>
            {shownTree.map((n) => treeRow(n, 0))}
            {shownTree.length === 0 && <p className="ld-tree-none">{lookupText ? "Nothing matches." : "No activity this period."}</p>}
          </div>
        </aside>
      )}

      <section className="lg-main ld-main" ref={mainRef}>
        <div className="lg-toolbar">
          <button
            type="button"
            className="lg-icon-btn"
            title={paneOpen ? "Collapse Panel" : "Open Panel"}
            aria-label={paneOpen ? "Collapse Panel" : "Open Panel"}
            onClick={() => setPaneOpen((v) => !v)}
          >
            <PanelLeft size={20} strokeWidth={1.5} />
          </button>
          <form
            className={`lg-filter ld-filter ${chipsOpen ? "open" : ""}`}
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
          >
            <Search size={18} strokeWidth={1.7} />
            {/* Kira: the chips stay on one line, fading out over their last 100px; ⌄ shows them all. */}
            <div ref={chipsRef} className={`ld-chips ${chipsOpen ? "open" : ""} ${chipsOver ? "over" : ""}`}>
            {[...ticked].map((k) => {
              const n = nodeByKey.get(k);
              if (!n) return null;
              const Icon = chipIcon(n);
              return (
                <span key={k} className="ld-chip">
                  <Icon width={18} height={18} />
                  <span>{n.name}</span>
                  <button type="button" aria-label={`Remove ${n.name}`} onClick={() => toggleTick(n)}>
                    <XClose width={16} height={16} />
                  </button>
                </span>
              );
            })}
            {chipsOf(filters, accountById, { departments: new Map(departments.map((d: any) => [d.id, d.name])), locations: new Map(locations.map((d: any) => [d.id, d.name])) }).map((chip) => (
              <span key={chip.key} className="ld-chip">
                {chip.Icon ? <chip.Icon size={16} strokeWidth={1.6} /> : <i className="lf-avatar small">{chip.initial}</i>}
                <span>{chip.label}</span>
                <button type="button" aria-label={`Remove ${chip.label}`} onClick={() => setFilters(chip.remove(filters))}>
                  <XClose width={16} height={16} />
                </button>
              </span>
            ))}
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && search) {
                  e.preventDefault();
                  setSearch("");
                }
              }}
              placeholder={`Filter ${(data.items || []).length + manual.length} transactions…`}
            />
            </div>
            {(chipsOver || chipsOpen) && (
              <button type="button" className="ld-chips-more" aria-label={chipsOpen ? "Collapse active filters" : "Expand active filters"} aria-expanded={chipsOpen} onClick={() => setChipsOpen((v) => !v)}>
                <ChevronDown width={16} height={16} className={chipsOpen ? "flip" : ""} />
              </button>
            )}
            {anyFilter && (
              <button type="button" className="ld-clear" onClick={clearFilters}>
                Clear
              </button>
            )}
          </form>
          {/* Kira' Ledger has only Expand all / Collapse all here; the list is always grouped by account. */}
          {grouped && !isBanks && (
            <div className="lg-seg" role="group" aria-label="Expand or collapse every account">
              <button
                type="button"
                title="Expand all"
                aria-label="Expand all"
                className={sections.every((x) => !collapsed[String(x.account.id)]) ? "active" : ""}
                onClick={() => setCollapsed({})}
              >
                <DSvgParagraphSpacing size={18} />
              </button>
              <button
                type="button"
                title="Collapse all"
                aria-label="Collapse all"
                className={sections.length > 0 && sections.every((x) => collapsed[String(x.account.id)]) ? "active" : ""}
                onClick={() => setCollapsed(Object.fromEntries(sections.map((x) => [String(x.account.id), true])))}
              >
                <DSvgParagraphSpacing02 size={18} />
              </button>
            </div>
          )}
          <button
            type="button"
            data-ledger-filters-button
            className={`lg-icon-btn ${anyFilter || filtersOpen ? "on" : ""}`}
            title="Transaction filters"
            aria-label="Transaction filters"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            {anyFilter ? <SvgFilterFunnel02Solid width={20} height={20} /> : <DSvgFilterFunnel02 size={20} />}
          </button>
          {filtersOpen &&
            createPortal(
              <LedgerFilters
                items={[...(data.items || []), ...allManualRows.map((r) => r.t)]}
                accounts={accountById}
                filters={filters}
                onChange={setFilters}
                status={status}
                statuses={STATUS_FILTERS}
                onStatus={setStatus}
                onClose={() => setFiltersOpen(false)}
              />,
              document.body
            )}
        </div>

        <div className="lg-content ld-content" ref={contentRef} onScroll={isBanks ? spyBank : spyTree}>
          <div className="ld-measure" ref={cols.ref} aria-hidden="true" />
          {activePeriod.closed && (
            <div className="lg-locked">
              <Lock size={16} strokeWidth={1.7} />
              <span>{periodLabel(period).filter(Boolean).join(" ")} is locked, so its transactions can't be changed.</span>
              <button type="button" onClick={onManageLocks}>
                Manage locked periods
              </button>
            </div>
          )}
          {loading && (data.items || []).length === 0 ? (
            <div className="p-4" aria-busy="true">
              <SkeletonTableRows rows={8} cols={6} />
            </div>
          ) : empty ? (
            <div className="lg-none">
              <div>{isBanks && !accounts.some(isSourceAccount) ? "Connect a bank or credit card account." : "No Transactions"}</div>
              {isBanks && !accounts.some(isSourceAccount) ? (
                <button type="button" className="lg-add" onClick={onConnect}>
                  <Plug size={20} strokeWidth={1.7} /> Connect
                </button>
              ) : (
                <button type="button" className="lg-add" onClick={() => (onAddTransaction ? onAddTransaction() : setModalOpen(true))}>
                  <Plus size={20} strokeWidth={1.7} /> Add Transaction
                </button>
              )}
              {anyFilter ? (
                <button type="button" className="lg-prev" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : (
                <button type="button" className="lg-prev" onClick={() => onChangePeriod(prev)}>
                  View {prevLabel}
                </button>
              )}
            </div>
          ) : isBanks ? (
            <>
              {bankSections.map((s) => {
                const key = String(s.account.id);
                const g = GROUP[groupOf(s.account)];
                return (
                  <div key={key} id={`ld-sec-${key}`} className="ld-section kbk-section">
                    <div className="ld-sec-head kbk-sec-head">
                      <TypeIcon color={g.color} Icon={glyphFor(s.account)} size={32} glyph={20} />
                      <span className="ld-sec-name">
                        <small style={{ color: g.color }}>{groupSettings[g.key]?.name || g.name}</small>
                        <span>
                          <button
                            type="button"
                            className="kbk-acct-link"
                            disabled={!onOpenCategory}
                            onClick={() => onOpenCategory?.(s.account.id)}
                            title={`Open ${s.account.name}`}
                          >
                            <b>{s.account.name}</b>
                            {s.account.code && <i>{s.account.code}</i>}
                            <ArrowUpRight width={16} height={16} />
                          </button>
                        </span>
                      </span>
                      <span className="ld-sec-total">
                        <b style={{ color: amountColor(s.total, s.account.type) }}>{fmtCurrency(s.total)}</b>
                        <small>
                          {s.rows.length} {s.rows.length === 1 ? "Transaction" : "Transactions"}
                        </small>
                      </span>
                      <div className="kbk-more-wrap">
                        <button
                          type="button"
                          className="kbk-more"
                          aria-label={`${s.account.name} actions`}
                          aria-expanded={acctMenu === s.account.id}
                          onClick={() => setAcctMenu((m) => (m === s.account.id ? null : s.account.id))}
                        >
                          <DotsVertical width={16} height={16} />
                        </button>
                        {acctMenu === s.account.id && (
                          <div className="lg-dmenu kbk-menu" role="menu">
                            <button type="button" role="menuitem" onClick={() => exportAccount(s.account.id, false)}>
                              <Download01 width={20} height={20} />
                              Download CSV
                            </button>
                            <button type="button" role="menuitem" onClick={() => exportAccount(s.account.id, true)}>
                              <FileLock03 width={20} height={20} />
                              Export CSV to Vault
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    {table(s.rows, s.account.type, true, key)}
                  </div>
                );
              })}
              {prev && (
                <div className="ld-foot">
                  <button type="button" className="lg-prev" onClick={() => onChangePeriod(prev)}>
                    View {prevLabel}
                  </button>
                </div>
              )}
            </>
          ) : grouped ? (
            <>
              {sections.map((s) => {
                const key = String(s.account.id);
                const isCollapsed = Boolean(collapsed[key]);
                const g = GROUP[groupOf(s.account)];
                const path: string[] = [];
                for (let p = s.account.parent_id ? accountById.get(s.account.parent_id) : undefined; p; p = p.parent_id ? accountById.get(p.parent_id) : undefined) {
                  path.unshift(p.name);
                }
                return (
                  <div key={key} id={`ld-sec-${key}`} className={`ld-section ${isCollapsed ? "collapsed" : ""}`}>
                    {/* Kira: the whole heading folds the group; hovering it turns the icon into a chevron. */}
                    <div className={`ld-sec-head kg-head ${isCollapsed ? "collapsed" : ""}`} onClick={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}>
                      <GroupToggleIcon collapsed={isCollapsed} label={s.account.name} onToggle={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}>
                        <TypeIcon color={g.color} Icon={s.account.id ? glyphFor(s.account) : g.RowIcon} size={32} glyph={20} />
                      </GroupToggleIcon>
                      <span className="ld-sec-name">
                        <small style={{ color: g.color }}>{[groupSettings[g.key]?.name || g.name, ...path].join(" › ")}</small>
                        <span>
                          <b>{s.account.name}</b>
                          {s.account.code && <i>{s.account.code}</i>}
                        </span>
                      </span>
                      <span className="ld-sec-total">
                        <b style={{ color: amountColor(s.total, s.account.type) }}>{fmtCurrency(s.total)}</b>
                        <small>
                          {s.rows.length} {s.rows.length === 1 ? "Transaction" : "Transactions"}
                        </small>
                      </span>
                      {s.account.id > 0 && (
                        <div className="kbk-more-wrap ld-sec-more" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="kbk-more"
                            aria-label={`${s.account.name} actions`}
                            aria-expanded={acctMenu === s.account.id}
                            onClick={() => setAcctMenu((m) => (m === s.account.id ? null : s.account.id))}
                          >
                            <DSvgDotsVertical size={16} />
                          </button>
                          {acctMenu === s.account.id && (
                            <div className="lg-dmenu kbk-menu" role="menu">
                              <button type="button" role="menuitem" onClick={() => exportAccount(s.account.id, false)}>
                                <DSvgDownload01 size={18} />
                                Download CSV
                              </button>
                              <button type="button" role="menuitem" onClick={() => exportAccount(s.account.id, true)}>
                                <DSvgFileLock03 size={18} />
                                Export CSV to Vault
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {!isCollapsed && table(s.rows, s.account.type, true, key)}
                  </div>
                );
              })}
              {prev && (
                <div className="ld-foot">
                  <button type="button" className="lg-prev" onClick={() => onChangePeriod(prev)}>
                    View {prevLabel}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {flatSource && (
                <div className="lg-source-summary">
                  <b>{flatSource.account.name}</b>
                  <span>
                    Opening Balance <b>{fmtCurrency(summary[flatSource.account.id]?.opening)}</b>
                  </span>
                  <span>
                    Activity <b>{fmtCurrency(summary[flatSource.account.id]?.activity)}</b>
                  </span>
                  <span>
                    Ending Balance <b>{fmtCurrency(summary[flatSource.account.id]?.ending)}</b>
                  </span>
                </div>
              )}
              {flatSource
                ? table(flatSource.rows, flatSource.account.type, true, "flat")
                : table(items.map((t: any) => ({ t, amount: t.amount, side: "source" as Side })), "asset", false, "flat")}
              {prev && (
                <div className="ld-foot">
                  <button type="button" className="lg-prev" onClick={() => onChangePeriod(prev)}>
                    View {prevLabel}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {modalOpen && (
        <AddTransactionModal
          onClose={() => setModalOpen(false)}
          onAdded={(message) => {
            setModalOpen(false);
            onChanged(message);
            load();
          }}
        />
      )}
    </>
  );
};
