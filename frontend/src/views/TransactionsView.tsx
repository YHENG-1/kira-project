import React, { useEffect, useState } from "react";
import {
  Search,
  CheckCheck,
  Plus,
  RefreshCw,
  AlertTriangle,
  Cpu,
  CheckCircle2,
  Upload,
  FolderTree,
  Layers,
  ChevronDown,
  ChevronRight,
  Lock,
  Unlock,
  CreditCard,
  Landmark,
  CheckSquare,
  Sparkles,
  ListFilter,
} from "lucide-react";
import {
  api,
  fmtCurrency,
  AI_SOURCE_META,
  getCategoryColor,
  ClosePeriodPill,
} from "../api";
import { SkeletonTableRows } from "../components/Skeleton";
import {
  confirmTransactions,
  createTransaction,
  importTransactionsCsv,
  listTransactions,
  simulateBankFeed,
  updateTransaction,
} from "../graphql/books";

interface TransactionsProps {
  accounts: any[];
  mode?: "ledger" | "banks_cards" | "checklist";
  activePeriod?: ClosePeriodPill;
  onToggleLockPeriod?: () => void;
  initialStatus?: string;
  initialOpenNewModal?: boolean;
  onInspectTxn: (id: number) => void;
  onChanged: (msg?: string) => void;
}

const ACCOUNT_GROUPS = [
  { key: "asset", label: "Assets (Cash & AR)" },
  { key: "liability", label: "Liabilities (Cards & AP)" },
  { key: "equity", label: "Equity" },
  { key: "revenue", label: "Income" },
  { key: "expense", label: "Expenses (COGS & OpEx)" },
];

export const TransactionsView: React.FC<TransactionsProps> = ({
  accounts,
  mode = "ledger",
  activePeriod,
  onToggleLockPeriod,
  initialStatus,
  initialOpenNewModal,
  onInspectTxn,
  onChanged,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>(
    mode === "checklist" ? "needs_review" : initialStatus || "all"
  );
  const [groupByCategory, setGroupByCategory] = useState<boolean>(
    mode === "ledger"
  );
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >({});
  const [search, setSearch] = useState("");
  const [selectedAcctId, setSelectedAcctId] = useState<number | null>(null);
  const [sourceAcctId, setSourceAcctId] = useState<string>("");
  const [coaSearch, setCoaSearch] = useState("");
  const [data, setData] = useState<any>({ items: [], counts: {}, total: 0 });
  const [loading, setLoading] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [showNewModal, setShowNewModal] = useState(Boolean(initialOpenNewModal));
  const [newDesc, setNewDesc] = useState("");
  const [newAmt, setNewAmt] = useState("-450.00");
  const [newSrc, setNewSrc] = useState("2000");
  const [csvText, setCsvText] = useState("");

  useEffect(() => {
    if (mode === "checklist") {
      setStatusFilter("needs_review");
      setGroupByCategory(false);
    } else if (mode === "banks_cards") {
      setStatusFilter("all");
      setGroupByCategory(false);
    } else {
      setStatusFilter(initialStatus || "all");
      setGroupByCategory(true);
    }
  }, [mode, initialStatus]);

  useEffect(() => {
    if (initialOpenNewModal) setShowNewModal(true);
  }, [initialOpenNewModal]);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter && statusFilter !== "all")
        params.set("status", statusFilter);
      if (selectedAcctId) params.set("account_id", String(selectedAcctId));
      if (sourceAcctId) params.set("source_account_id", sourceAcctId);
      if (search.trim()) params.set("q", search.trim());
      params.set("limit", "160");
      const res = await listTransactions(`${params.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [statusFilter, selectedAcctId, sourceAcctId]);

  async function handleQuickCategoryChange(txnId: number, newAccountId: number) {
    const res = await updateTransaction(txnId, {
        category_account_id: newAccountId,
        confirm: true,
      });
    const prop = res.propagated_count || 0;
    onChanged(
      prop > 0
        ? `Verified & taught Kira AI! Auto-categorized ${prop} other matching transaction${prop > 1 ? "s" : ""}.`
        : "Transaction verified & AgentPlaybook rule saved."
    );
    load();
  }

  async function handleBatchConfirm() {
    const res = await confirmTransactions({});
    onChanged(
      `Approved ${res.confirmed} AI-categorized transactions into the ledger.`
    );
    load();
  }

  async function handleSimulateBankFeed() {
    setSimulating(true);
    try {
      const res = await simulateBankFeed(4);
      onChanged(
        `Synced ${res.added.length} live bank transactions through the Autonomous General Ledger®.`
      );
      load();
    } finally {
      setSimulating(false);
    }
  }

  async function handleCreateSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!newDesc.trim()) return;
    await createTransaction({
        raw_description: newDesc,
        amount: parseFloat(newAmt),
        source_account_code: newSrc,
      });
    setNewDesc("");
    setShowNewModal(false);
    onChanged("Ingested transaction through Kira multi-layer AI categorizer.");
    load();
  }

  async function handleImportCsv() {
    if (!csvText.trim()) return;
    const res = await importTransactionsCsv({ csv_text: csvText, source_account_code: newSrc });
    setCsvText("");
    setShowNewModal(false);
    onChanged(`Imported & categorized ${res.imported} CSV transactions.`);
    load();
  }

  const tabs = [
    { id: "all", label: "All Transactions", count: data.counts?.all || 0 },
    {
      id: "needs_review",
      label: "Needs Review",
      count: data.counts?.needs_review || 0,
      alert: true,
    },
    {
      id: "categorized",
      label: "AI Booked",
      count: data.counts?.categorized || 0,
    },
    { id: "confirmed", label: "Verified", count: data.counts?.confirmed || 0 },
  ];

  const bankAndCardAccounts = accounts.filter(
    (a) => a.subtype === "bank" || a.subtype === "credit_card"
  );

  const filteredAccounts = accounts.filter(
    (a) =>
      !coaSearch.trim() ||
      a.name.toLowerCase().includes(coaSearch.toLowerCase()) ||
      a.code.includes(coaSearch)
  );

  // Group transactions by Category for Kira' signature Grouped Ledger view (AccountingApplication-BwFkwzyE.js)
  const groupedByCategory = React.useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        accountId: number | null;
        code: string;
        name: string;
        type: string;
        subtype: string;
        openingBalance: number;
        activity: number;
        endingBalance: number;
        items: any[];
      }
    >();

    for (const t of data.items || []) {
      const catId = t.category?.id || 0;
      const key = String(catId);
      const acctObj = accounts.find((a) => a.id === catId);
      if (!map.has(key)) {
        const currentBal = acctObj?.balance || 0;
        map.set(key, {
          key,
          accountId: catId || null,
          code: t.category?.code || "9999",
          name: t.category?.name || "Uncategorized (Needs Review)",
          type: t.category?.type || acctObj?.type || "expense",
          subtype: acctObj?.subtype || "opex",
          openingBalance: Math.round(currentBal * 0.72),
          activity: 0,
          endingBalance: currentBal,
          items: [],
        });
      }
      const grp = map.get(key)!;
      grp.items.push(t);
      grp.activity += Math.abs(t.amount || 0);
    }

    return Array.from(map.values()).sort((a, b) =>
      a.code.localeCompare(b.code)
    );
  }, [data.items, accounts]);

  return (
    <div className="space-y-5 pb-20">
      {/* 1. CHECKLIST HEADER BANNER (from ChecklistApplication-C3V5PpNe.js: #2490CE Lock Period CTA Card) */}
      {mode === "checklist" && (
        <div className="rounded-xl bg-white border border-[#E4EBF2] overflow-hidden shadow-2xs">
          <div
            className="p-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4"
            style={{
              background:
                "linear-gradient(90deg, #223358 0%, #2490CE 60%, #00A69C 100%)",
            }}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#00FCB8]">
                <CheckSquare className="w-4 h-4" />
                Kira Monthly Close Checklist · {activePeriod?.label || "Oct '26"}
              </div>
              <h2 className="text-xl font-black">
                {activePeriod?.closed
                  ? `Books Locked for ${activePeriod.label}`
                  : `${data.counts?.needs_review || 0} Action Items Remaining Before Lock`}
              </h2>
              <p className="text-xs text-white/85">
                Kira AI autonomously categorized{" "}
                {(data.counts?.categorized || 0) + (data.counts?.confirmed || 0)}{" "}
                transactions and reconciled 3 bank & card feeds.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                onClick={onToggleLockPeriod}
                className="px-4 py-2.5 rounded-lg bg-white text-[#223358] hover:bg-[#F5F6F9] text-xs font-extrabold flex items-center gap-2 shadow-md transition"
              >
                {activePeriod?.closed ? (
                  <>
                    <Unlock className="w-4 h-4 text-[#fb902f]" />
                    Reopen Period ({activePeriod.label})
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 text-[#00A69C]" />
                    Lock Period ({activePeriod?.label || "Oct '26"})
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 4 Checklist Task Groups from ChecklistApplication-C3V5PpNe.js */}
          <div className="grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#EAEDF2] bg-[#F5F6F9]/60 text-xs">
            <div className="p-3.5 flex items-center justify-between">
              <div>
                <div className="font-extrabold text-[#223358]">
                  1. AI Bookkeeper Review
                </div>
                <div className="text-[11px] text-[#7080A5]">
                  Low-confidence & new vendors
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full font-mono font-bold bg-[#fb902f]/18 text-[#DC812D]">
                {data.counts?.needs_review || 0} open
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between">
              <div>
                <div className="font-extrabold text-[#223358]">
                  2. Reconciliations
                </div>
                <div className="text-[11px] text-[#7080A5]">
                  Mercury Checking, Treasury, Brex
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full font-mono font-bold bg-[#00FCB8]/25 text-[#00746d]">
                3 / 3 System Ready
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between">
              <div>
                <div className="font-extrabold text-[#223358]">
                  3. Quality Check
                </div>
                <div className="text-[11px] text-[#7080A5]">
                  Duplicate & anomaly guardrails
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full font-mono font-bold bg-[#7597E8]/20 text-[#32497f]">
                Active
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between">
              <div>
                <div className="font-extrabold text-[#223358]">
                  4. Close Books
                </div>
                <div className="text-[11px] text-[#7080A5]">
                  Publish Statements Snapshot
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full font-mono font-bold bg-[#EAEDF2] text-[#32497f]">
                {activePeriod?.closed ? "Locked" : "Ready"}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT PANE: Banks & Cards Rail OR Kira Hierarchical Category Tree */}
        <div className="lg:col-span-3 rounded-xl bg-white border border-[#E4EBF2] shadow-2xs flex flex-col overflow-hidden max-h-[82vh]">
          {mode === "banks_cards" ? (
            <>
              <div className="p-3.5 border-b border-[#EAEDF2] bg-[#F5F6F9]/70 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#223358] flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#00A69C]" />
                  Banks & Cards
                </span>
                <span className="text-[11px] font-mono text-[#7080A5]">
                  {bankAndCardAccounts.length} connected
                </span>
              </div>
              <div className="p-2.5 space-y-2 overflow-y-auto">
                <button
                  onClick={() => {
                    setSourceAcctId("");
                    setSelectedAcctId(null);
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-xs font-extrabold flex items-center justify-between transition ${
                    !sourceAcctId
                      ? "bg-[#223358] text-white"
                      : "text-[#32497f] hover:bg-[#F5F6F9]"
                  }`}
                >
                  <span>All Connected Accounts</span>
                  <span className="font-mono text-[11px]">
                    {data.counts?.all || 0} txns
                  </span>
                </button>

                <div className="pt-2 px-2 text-[10px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                  Bank Accounts (Depository)
                </div>
                {bankAndCardAccounts
                  .filter((a) => a.subtype === "bank")
                  .map((a) => {
                    const active = sourceAcctId === String(a.id);
                    return (
                      <button
                        key={a.id}
                        onClick={() =>
                          setSourceAcctId(active ? "" : String(a.id))
                        }
                        className={`w-full p-3 rounded-lg text-left border transition ${
                          active
                            ? "bg-[#7597E8]/12 border-[#32497f] text-[#223358]"
                            : "bg-white border-[#EAEDF2] hover:bg-[#F5F6F9]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#223358] flex items-center gap-1.5">
                            <Landmark className="w-3.5 h-3.5 text-[#2C9D80]" />
                            {a.name}
                          </span>
                          <span className="text-[10px] font-mono text-[#00A69C] font-bold">
                            Synced
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs">
                          <span className="font-mono text-[11px] text-[#7080A5]">
                            GL {a.code}
                          </span>
                          <span className="font-mono font-bold text-[#182429]">
                            {fmtCurrency(a.balance)}
                          </span>
                        </div>
                      </button>
                    );
                  })}

                <div className="pt-2 px-2 text-[10px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                  Corporate Credit Cards
                </div>
                {bankAndCardAccounts
                  .filter((a) => a.subtype === "credit_card")
                  .map((a) => {
                    const active = sourceAcctId === String(a.id);
                    return (
                      <button
                        key={a.id}
                        onClick={() =>
                          setSourceAcctId(active ? "" : String(a.id))
                        }
                        className={`w-full p-3 rounded-lg text-left border transition ${
                          active
                            ? "bg-[#7597E8]/12 border-[#32497f] text-[#223358]"
                            : "bg-white border-[#EAEDF2] hover:bg-[#F5F6F9]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#223358] flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5 text-[#F9A455]" />
                            {a.name}
                          </span>
                          <span className="text-[10px] font-mono text-[#00A69C] font-bold">
                            Synced
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs">
                          <span className="font-mono text-[11px] text-[#7080A5]">
                            GL {a.code}
                          </span>
                          <span className="font-mono font-bold text-[#182429]">
                            {fmtCurrency(a.balance)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </>
          ) : (
            <>
              <div className="p-3.5 border-b border-[#EAEDF2] space-y-2.5 bg-[#F5F6F9]/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#223358] flex items-center gap-1.5">
                    <FolderTree className="w-3.5 h-3.5 text-[#00A69C]" />
                    Categories (COA)
                  </span>
                  <span className="text-[11px] font-mono text-[#7080A5]">
                    {accounts.length} accts
                  </span>
                </div>
                <input
                  type="text"
                  value={coaSearch}
                  onChange={(e) => setCoaSearch(e.target.value)}
                  placeholder="Filter categories (e.g. 6200, SaaS)…"
                  className="w-full bg-white border border-[#C1C8D9] rounded-md px-2.5 py-1.5 text-xs text-[#182429] placeholder-[#7080A5] focus:outline-none focus:border-[#223358]"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-3">
                <button
                  onClick={() => {
                    setSelectedAcctId(null);
                    setSourceAcctId("");
                  }}
                  className={`w-full px-3 py-2 rounded-md text-xs font-extrabold flex items-center justify-between transition ${
                    selectedAcctId === null && !sourceAcctId
                      ? "bg-[#223358] text-white"
                      : "text-[#32497f] hover:bg-[#F5F6F9]"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5" />
                    All Ledger Categories
                  </span>
                  <span className="font-mono text-[11px] opacity-80">
                    {data.counts?.all || 0}
                  </span>
                </button>

                {ACCOUNT_GROUPS.map((grp) => {
                  const grpAccts = filteredAccounts.filter(
                    (a) => a.type === grp.key
                  );
                  if (grpAccts.length === 0) return null;
                  const catColor = getCategoryColor(grp.key);
                  return (
                    <div key={grp.key} className="space-y-0.5">
                      <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#7080A5] flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-xs"
                          style={{ backgroundColor: catColor.hex }}
                        />
                        {grp.label}
                      </div>
                      {grpAccts.map((a) => {
                        const isBankOrCard =
                          a.subtype === "bank" || a.subtype === "credit_card";
                        const active = isBankOrCard
                          ? sourceAcctId === String(a.id)
                          : selectedAcctId === a.id;
                        return (
                          <button
                            key={a.id}
                            onClick={() => {
                              if (isBankOrCard) {
                                setSelectedAcctId(null);
                                setSourceAcctId(
                                  sourceAcctId === String(a.id)
                                    ? ""
                                    : String(a.id)
                                );
                              } else {
                                setSourceAcctId("");
                                setSelectedAcctId(
                                  selectedAcctId === a.id ? null : a.id
                                );
                              }
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-md text-xs flex items-center justify-between gap-2 transition ${
                              active
                                ? "bg-[#7597E8]/15 text-[#223358] font-extrabold"
                                : "text-[#32497f] hover:bg-[#F5F6F9] font-medium"
                            }`}
                          >
                            <span className="truncate flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{
                                  backgroundColor: getCategoryColor(
                                    a.type,
                                    a.subtype
                                  ).hex,
                                }}
                              />
                              <span className="font-mono text-[11px] text-[#7080A5]">
                                {a.code}
                              </span>
                              <span className="truncate">{a.name}</span>
                            </span>
                            <span className="font-mono text-[11px] text-[#7080A5] tabular-nums shrink-0">
                              {fmtCurrency(a.balance, true)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* RIGHT MAIN PANE: Kira Grouped-by-Category Ledger OR Stream Table */}
        <div className="lg:col-span-9 space-y-4">
          {/* Top Action & Filter Toolbar */}
          <div className="bg-white border border-[#E4EBF2] p-3.5 rounded-xl shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {tabs.map((t) => {
                const active = statusFilter === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setStatusFilter(t.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-extrabold flex items-center gap-1.5 transition ${
                      active
                        ? "bg-[#223358] text-white shadow-2xs"
                        : "bg-[#F5F6F9] text-[#32497f] hover:bg-[#EAEDF2] border border-[#C1C8D9]/70"
                    }`}
                  >
                    {t.alert && t.count > 0 && (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 ${
                          active ? "text-[#fb902f]" : "text-[#fb902f]"
                        }`}
                      />
                    )}
                    {t.label}
                    <span
                      className={`font-mono text-[10.5px] px-1.5 py-0.2 rounded-full ${
                        active
                          ? "bg-white/20 text-white"
                          : t.alert && t.count > 0
                          ? "bg-[#fb902f]/20 text-[#DC812D]"
                          : "bg-[#EAEDF2] text-[#7080A5]"
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setGroupByCategory((v) => !v)}
                className={`px-3 py-1.5 rounded-md text-xs font-extrabold border flex items-center gap-1.5 transition ${
                  groupByCategory
                    ? "bg-[#7597E8]/15 text-[#223358] border-[#32497f]/40"
                    : "bg-white text-[#32497f] border-[#C1C8D9]"
                }`}
              >
                <ListFilter className="w-3.5 h-3.5 text-[#00A69C]" />
                {groupByCategory ? "Grouped by Category" : "Flat Stream"}
              </button>

              {data.counts?.categorized > 0 && (
                <button
                  onClick={handleBatchConfirm}
                  className="px-3 py-1.5 rounded-md bg-[#00A69C]/12 hover:bg-[#00A69C]/20 text-[#00746d] border border-[#00A69C]/35 text-xs font-extrabold flex items-center gap-1.5 transition"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-[#00A69C]" />
                  Approve {data.counts.categorized} AI Booked
                </button>
              )}
              <button
                onClick={handleSimulateBankFeed}
                disabled={simulating}
                className="px-3 py-1.5 rounded-md bg-white hover:bg-[#F5F6F9] text-[#32497f] border border-[#C1C8D9] text-xs font-extrabold flex items-center gap-1.5 transition"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#00A69C] ${
                    simulating ? "animate-spin" : ""
                  }`}
                />
                Sync Feed
              </button>
              <button
                onClick={() => setShowNewModal(true)}
                className="px-3 py-1.5 rounded-md bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold flex items-center gap-1.5 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Transaction
              </button>
            </div>
          </div>

          {/* Search Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
            className="relative"
          >
            <Search className="w-4 h-4 text-[#7080A5] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Ledger by party, raw bank statement, category code, or amount…"
              className="w-full bg-white border border-[#E4EBF2] rounded-xl pl-10 pr-4 py-2 text-xs text-[#182429] placeholder-[#7080A5] shadow-2xs focus:outline-none focus:border-[#223358] font-medium"
            />
          </form>

          {/* GROUPED BY CATEGORY ACCORDION TABLES (Exact AccountingApplication-BwFkwzyE.js layout) */}
          {loading ? (
            <div className="p-6 rounded-xl bg-white border border-[#E4EBF2]" aria-busy="true">
              <SkeletonTableRows rows={8} cols={6} />
            </div>
          ) : groupByCategory ? (
            <div className="space-y-4">
              {groupedByCategory.map((grp) => {
                const catColor = getCategoryColor(grp.type, grp.subtype);
                const isCollapsed = Boolean(collapsedCategories[grp.key]);
                let runningBal = grp.openingBalance;

                return (
                  <div
                    key={grp.key}
                    className="rounded-xl bg-white border border-[#E4EBF2] overflow-hidden shadow-2xs"
                  >
                    {/* Category Accordion Header (AccountingApplication-BwFkwzyE.js) */}
                    <div
                      onClick={() =>
                        setCollapsedCategories((prev) => ({
                          ...prev,
                          [grp.key]: !prev[grp.key],
                        }))
                      }
                      className="px-4 py-3 bg-[#F5F6F9]/85 hover:bg-[#f1f5fd] border-b border-[#EAEDF2] cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition select-none"
                    >
                      <div className="flex items-center gap-2.5">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#7080A5]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#32497f]" />
                        )}
                        <span
                          className="w-6 h-6 rounded-md flex items-center justify-center text-white font-mono text-[11px] font-bold shrink-0"
                          style={{ backgroundColor: catColor.hex }}
                        >
                          {grp.code.slice(0, 2)}
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                            {catColor.label} ›
                          </span>
                          <span className="text-xs font-extrabold text-[#223358]">
                            {grp.name}
                          </span>
                          <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-white border border-[#C1C8D9] text-[#7080A5]">
                            #{grp.code}
                          </span>
                          <span className="text-[11px] font-mono text-[#7080A5]">
                            ({grp.items.length} txns)
                          </span>
                        </div>
                      </div>

                      {/* Opening Balance / Activity / Ending Balance Pill */}
                      <div className="flex items-center gap-4 text-[11px] font-mono">
                        <span className="text-[#7080A5] hidden md:inline">
                          Opening:{" "}
                          <strong className="text-[#32497f]">
                            {fmtCurrency(grp.openingBalance)}
                          </strong>
                        </span>
                        <span className="text-[#7080A5]">
                          Activity:{" "}
                          <strong className="text-[#182429]">
                            {fmtCurrency(grp.activity)}
                          </strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white border border-[#C1C8D9] text-[#223358] font-bold">
                          Ending: {fmtCurrency(grp.endingBalance)}
                        </span>
                      </div>
                    </div>

                    {/* Category Transactions Table */}
                    {!isCollapsed && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#EAEDF2] bg-white text-[10.5px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                              <th className="py-2 px-4">Date</th>
                              <th className="py-2 px-4">Party & Raw Statement</th>
                              <th className="py-2 px-4">Source</th>
                              <th className="py-2 px-4">Category</th>
                              <th className="py-2 px-4">
                                ClassificationProvenance
                              </th>
                              <th className="py-2 px-4 text-right">Amount</th>
                              <th className="py-2 px-4 text-right">Balance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EAEDF2] text-xs">
                            {grp.items.map((t: any) => {
                              const meta =
                                AI_SOURCE_META[t.ai_source] ||
                                AI_SOURCE_META.none;
                              const isReview = t.status === "needs_review";
                              runningBal += Math.abs(t.amount || 0);
                              return (
                                <tr
                                  key={t.id}
                                  className={`kira-row-hover transition ${
                                    isReview ? "bg-[#fb902f]/8" : ""
                                  }`}
                                >
                                  <td className="py-2.5 px-4 font-mono text-[#7080A5] whitespace-nowrap">
                                    {t.date}
                                  </td>
                                  <td
                                    onClick={() => onInspectTxn(t.id)}
                                    className="py-2.5 px-4 cursor-pointer group"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <span
                                        className="w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                                        style={{
                                          backgroundColor:
                                            t.party?.color || catColor.hex,
                                        }}
                                      >
                                        {(t.description || "?").slice(0, 1)}
                                      </span>
                                      <div>
                                        <div className="font-bold text-[#182429] group-hover:text-[#00A69C] flex items-center gap-2">
                                          {t.description}
                                          {t.flags?.includes("duplicate") && (
                                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#DA576E]/15 text-[#DA576E] border border-[#DA576E]/35 font-mono">
                                              DUPLICATE?
                                            </span>
                                          )}
                                        </div>
                                        <div className="font-mono text-[11px] text-[#7080A5] truncate max-w-xs">
                                          {t.raw_description}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-4 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded bg-[#F5F6F9] text-[#32497f] border border-[#EAEDF2] text-[11px] font-semibold">
                                      {t.source_account?.name}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-4">
                                    <select
                                      value={t.category?.id || ""}
                                      onChange={(e) =>
                                        handleQuickCategoryChange(
                                          t.id,
                                          Number(e.target.value)
                                        )
                                      }
                                      className={`bg-white border rounded-md px-2 py-1 text-xs font-semibold focus:outline-none focus:border-[#223358] ${
                                        isReview
                                          ? "border-[#fb902f] text-[#DC812D] bg-[#fb902f]/10"
                                          : "border-[#C1C8D9] text-[#32497f]"
                                      }`}
                                    >
                                      <option value="">
                                        Uncategorized (Suspense)…
                                      </option>
                                      {accounts
                                        .filter((a) => a.subtype !== "suspense")
                                        .map((a) => (
                                          <option key={a.id} value={a.id}>
                                            {a.code} · {a.name}
                                          </option>
                                        ))}
                                    </select>
                                  </td>
                                  <td
                                    onClick={() => onInspectTxn(t.id)}
                                    className="py-2.5 px-4 cursor-pointer whitespace-nowrap"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`text-[11px] px-2 py-0.5 rounded-full border font-bold flex items-center gap-1.5 ${meta.badge}`}
                                      >
                                        <Sparkles className="w-2.5 h-2.5" />
                                        {meta.label}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#7080A5] tabular-nums">
                                        {Math.round(t.confidence * 100)}%
                                      </span>
                                    </div>
                                  </td>
                                  <td
                                    className="py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap tabular-nums"
                                    style={{
                                      color:
                                        t.amount > 0 ? "#2C9D80" : "#182429",
                                    }}
                                  >
                                    {t.amount > 0 ? "+" : ""}
                                    {fmtCurrency(t.amount)}
                                  </td>
                                  <td className="py-2.5 px-4 text-right font-mono text-[#7080A5] whitespace-nowrap tabular-nums">
                                    {fmtCurrency(runningBal)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Flat Stream Table (used for Checklist & Banks & Cards modes) */
            <div className="rounded-xl bg-white border border-[#E4EBF2] overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EAEDF2] bg-[#F5F6F9]/80 text-[11px] font-extrabold uppercase tracking-wider text-[#7080A5]">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Party & Raw Statement</th>
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4">Category (GL Account)</th>
                      <th className="py-2.5 px-4">ClassificationProvenance</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAEDF2] text-xs">
                    {data.items.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-12 text-center text-[#7080A5]"
                        >
                          No transactions match this filter.
                        </td>
                      </tr>
                    ) : (
                      data.items.map((t: any) => {
                        const meta =
                          AI_SOURCE_META[t.ai_source] || AI_SOURCE_META.none;
                        const isReview = t.status === "needs_review";
                        return (
                          <tr
                            key={t.id}
                            className={`kira-row-hover transition ${
                              isReview ? "bg-[#fb902f]/8" : ""
                            }`}
                          >
                            <td className="py-2.5 px-4 font-mono text-[#7080A5] whitespace-nowrap">
                              {t.date}
                            </td>
                            <td
                              onClick={() => onInspectTxn(t.id)}
                              className="py-2.5 px-4 cursor-pointer group"
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                                  style={{
                                    backgroundColor:
                                      t.party?.color || "#00A69C",
                                  }}
                                >
                                  {(t.description || "?").slice(0, 1)}
                                </span>
                                <div>
                                  <div className="font-bold text-[#182429] group-hover:text-[#00A69C] flex items-center gap-2">
                                    {t.description}
                                    {t.flags?.includes("duplicate") && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#DA576E]/15 text-[#DA576E] border border-[#DA576E]/35 font-mono">
                                        DUPLICATE?
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[11px] text-[#7080A5] truncate max-w-xs">
                                    {t.raw_description}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-[#F5F6F9] text-[#32497f] border border-[#EAEDF2] text-[11px] font-semibold">
                                {t.source_account?.name}
                              </span>
                            </td>
                            <td className="py-2.5 px-4">
                              <select
                                value={t.category?.id || ""}
                                onChange={(e) =>
                                  handleQuickCategoryChange(
                                    t.id,
                                    Number(e.target.value)
                                  )
                                }
                                className={`bg-white border rounded-md px-2.5 py-1 text-xs font-semibold focus:outline-none focus:border-[#223358] ${
                                  isReview
                                    ? "border-[#fb902f] text-[#DC812D] bg-[#fb902f]/10"
                                    : "border-[#C1C8D9] text-[#32497f]"
                                }`}
                              >
                                <option value="">
                                  Uncategorized (Suspense)…
                                </option>
                                {accounts
                                  .filter((a) => a.subtype !== "suspense")
                                  .map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.code} · {a.name}
                                    </option>
                                  ))}
                              </select>
                            </td>
                            <td
                              onClick={() => onInspectTxn(t.id)}
                              className="py-2.5 px-4 cursor-pointer whitespace-nowrap"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-[11px] px-2 py-0.5 rounded-full border font-bold flex items-center gap-1.5 ${meta.badge}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${meta.dot}`}
                                  />
                                  {meta.label}
                                </span>
                                <span className="font-mono text-[11px] text-[#7080A5] tabular-nums">
                                  {Math.round(t.confidence * 100)}%
                                </span>
                              </div>
                            </td>
                            <td
                              className="py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap tabular-nums"
                              style={{
                                color: t.amount > 0 ? "#2C9D80" : "#182429",
                              }}
                            >
                              {t.amount > 0 ? "+" : ""}
                              {fmtCurrency(t.amount)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {t.status !== "confirmed" && t.category?.id && (
                                  <button
                                    onClick={() =>
                                      handleQuickCategoryChange(
                                        t.id,
                                        t.category.id
                                      )
                                    }
                                    title="Confirm AI Category"
                                    className="px-2.5 py-1 rounded-md bg-[#00A69C]/12 hover:bg-[#00A69C] text-[#00746d] hover:text-white border border-[#00A69C]/35 text-[11px] font-bold flex items-center gap-1 transition"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    Confirm
                                  </button>
                                )}
                                <button
                                  onClick={() => onInspectTxn(t.id)}
                                  title="Inspect ClassificationProvenance & Journal"
                                  className="p-1.5 rounded-md bg-[#F5F6F9] hover:bg-[#223358] text-[#32497f] hover:text-white transition"
                                >
                                  <Cpu className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Transaction / CSV Import Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#040911]/35 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-[#C1C8D9] p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#223358]">
                Add Transaction / Import CSV Statement
              </h3>
              <button
                onClick={() => setShowNewModal(false)}
                className="text-[#7080A5] hover:text-[#223358] text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateSingle} className="space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#00A69C]">
                Option 1: Ingest Single Raw Bank Descriptor
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#32497f] mb-1">
                  Raw Bank / Card Statement Descriptor
                </label>
                <input
                  type="text"
                  required
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="e.g. POS DEBIT GITHUB INC SAN FRANCISCO CA"
                  className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3.5 py-2 text-sm text-[#182429]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#32497f] mb-1">
                    Amount MYR (- out, + in)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={newAmt}
                    onChange={(e) => setNewAmt(e.target.value)}
                    className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3.5 py-2 text-sm text-[#182429] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#32497f] mb-1">
                    Source Account
                  </label>
                  <select
                    value={newSrc}
                    onChange={(e) => setNewSrc(e.target.value)}
                    className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3.5 py-2 text-sm text-[#182429]"
                  >
                    <option value="1000">1000 · Mercury Checking</option>
                    <option value="1010">1010 · Mercury Treasury</option>
                    <option value="2000">2000 · Brex Card</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold transition"
              >
                Run Through Autonomous Categorizer
              </button>
            </form>

            <div className="border-t border-[#EAEDF2] pt-4 space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#5E5BE9] flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                Option 2: Batch CSV Import (date,description,amount, plus optional department,location)
              </div>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={`date,description,amount\n2026-11-01,AMAZON WEB SERVICES,-1850.00\n2026-11-02,FIGMA MONTHLY,-360.00`}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg p-3 font-mono text-xs text-[#182429]"
              />
              <button
                type="button"
                onClick={handleImportCsv}
                disabled={!csvText.trim()}
                className="w-full py-2 rounded-lg bg-[#EAEDF2] hover:bg-[#C1C8D9] disabled:opacity-40 text-[#223358] text-xs font-extrabold transition"
              >
                Import CSV Batch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
