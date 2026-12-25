import React, { useEffect, useState } from "react";
import {
  Receipt,
  FileText,
  BookOpen,
  Scale,
  BrainCircuit,
  Plus,
  CheckCircle2,
  Trash2,
  Link2,
  ShieldCheck,
  Sparkles,
  Search,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Pencil,
  Eye,
  Check,
  Copy,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  fmtCurrency,
  getCategoryColor,
} from "../api";
import { KiraCheckbox } from "../components/KiraUI";
import { createCategory } from "../graphql/categories";
import { SkeletonListRows } from "../components/Skeleton";
import {
  applyRule,
  createRule,
  deleteRule,
  listBills,
  listInvoices,
  listJournal,
  listParties,
  listRules,
  payInvoice,
  updateRule,
} from "../graphql/books";
import { parseKiraEntityMentions } from "../core";
import { fileToBase64, uploadBill } from "../graphql/bills";
import { InvoicesBoardView } from "./InvoicesBoardView";
import { BillsBoardView } from "./BillsBoardView";
import { WORKSPACE_SLUG } from "../routing";

export type OpsSubTab =
  | "invoices"
  | "bills"
  | "coa"
  | "journal"
  | "rules"
  | "connections";

interface OperationsProps {
  accounts: any[];
  today?: string;
  initialSubTab?: OpsSubTab;
  onDrilldown: (accountId: number, label?: string) => void;
  onChanged: (msg?: string) => void;
  /** Opens a bill's page. */
  onOpenBill?: (id: number) => void;
  /** Create Bill: Kira' unsaved bill page. */
  onCreateBill?: () => void;
  /** Opens Create Invoice (/invoice/draft/create) or an invoice's page (/transactions/invoice/<id>). */
  onOpenInvoice?: (target: "new" | number) => void;
}

const CONNECTION_SECTIONS = [
  { id: "all", label: "My Connections" },
  { id: "banks-and-cards", label: "Banks & Cards" },
  { id: "bills-and-expenses", label: "Bills & Expenses" },
  { id: "payroll", label: "Payroll" },
  { id: "reporting", label: "Reporting" },
  { id: "ecommerce", label: "Revenue" },
] as const;

const CONNECTIONS_DATA = [
  {
    name: "Mercury Bank & Treasury",
    category: "Plaid Direct Feed",
    section: "banks-and-cards",
    status: "Connected · Synced 2m ago",
    accounts: "Checking ••4821, Treasury ••9910",
  },
  {
    name: "Brex Corporate Card",
    category: "Direct API Integration",
    section: "bills-and-expenses",
    status: "Connected · Synced 2m ago",
    accounts: "Brex Card ••3044",
  },
  {
    name: "Stripe Billing & Payouts",
    category: "Revenue & Merchant Subledger",
    section: "ecommerce",
    status: "Connected · Real-time Webhooks",
    accounts: "Enterprise & Cloud Subscriptions",
  },
  {
    name: "Rippling Payroll & HRIS",
    category: "Payroll Journal Connector",
    section: "payroll",
    status: "Connected · Bi-weekly Auto-Post",
    accounts: "Salaries, Payroll Taxes & Benefits",
  },
  {
    name: "QuickBooks Online (Bi-Directional)",
    category: "Legacy Migration Sync",
    section: "reporting",
    status: "Synced · Zero Discrepancies",
    accounts: "Historical GL Archive",
  },
];

function renderInstructionEntities(text: string) {
  const segs = parseKiraEntityMentions(text || "");
  return segs.map((seg, idx) =>
    seg.type === "entity" ? (
      <span
        key={idx}
        className="inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 rounded-md bg-[#e8eefb] text-[#223358] font-bold text-xs border border-[#c1c8d9]"
      >
        {seg.text}
      </span>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

export const OperationsView: React.FC<OperationsProps> = ({
  accounts,
  today,
  initialSubTab,
  onDrilldown,
  onChanged,
  onOpenBill,
  onCreateBill,
  onOpenInvoice,
}) => {
  const [subTab, setSubTab] = useState<OpsSubTab>(
    initialSubTab || "invoices"
  );
  const [invoices, setInvoices] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [journal, setJournal] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [parties, setParties] = useState<any[]>([]);

  // Bills & Invoices filter search + Kanban filters state
  const [invoiceFilter, setInvoiceFilter] = useState("");
  // Kira remembers "Show Voided Invoices" in this browser, like the Bills board's Voided & Refunded.
  const voidedInvoicesKey = `kira.invoices.showVoided.${WORKSPACE_SLUG}`;
  const [showVoidedInvoices, setShowVoidedInvoices] = useState(() => {
    try {
      return window.localStorage.getItem(voidedInvoicesKey) === "1";
    } catch {
      return false;
    }
  });
  const [invCustomerFilter, setInvCustomerFilter] = useState<string[]>([]);
  const [invMinAmount, setInvMinAmount] = useState("");
  const [invMaxAmount, setInvMaxAmount] = useState("");
  const [invIssueFrom, setInvIssueFrom] = useState("");
  const [invIssueTo, setInvIssueTo] = useState("");
  const [invDueFrom, setInvDueFrom] = useState("");
  const [invDueTo, setInvDueTo] = useState("");
  // Kira opens the Paid column on "Past 30 Days".
  const [paidWindow, setPaidWindow] = useState<"30" | "90" | "180" | "365" | "all">("30");

  // Connections section state
  const [connSection, setConnSection] = useState<string>("all");

  // PolicyEditorApplication state (from PolicyEditorApplication-CTM3tbKm.js)
  const [qcGroups, setQcGroups] = useState<any[]>([]);
  const [checkSearch, setCheckSearch] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [selectedCheckId, setSelectedCheckId] = useState<string>("qc-duplicate-charges");
  const [editingInstruction, setEditingInstruction] = useState(false);
  const [draftInstruction, setDraftInstruction] = useState("");
  const [tagPickerKind, setTagPickerKind] = useState<null | "Category" | "Customer" | "Vendor">(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<any>(null);

  // New Account form
  const [acctCode, setAcctCode] = useState("");
  const [acctName, setAcctName] = useState("");
  const [acctType, setAcctType] = useState("expense");

  // Quick Record Payment modal state
  const [payingInv, setPayingInv] = useState<any | null>(null);

  // Rule Create / Edit modal state
  const [ruleModal, setRuleModal] = useState<{
    id?: number;
    pattern: string;
    party_name: string;
    account_id: string;
  } | null>(null);
  const cashAccounts = accounts.filter((a) => (a.subtype === "bank" || a.subtype === "credit_card") && a.active !== false);
  const bookableAccounts = accounts.filter((a) => a.active !== false);

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  async function loadQualityChecks() {
    try {
      const res = await api<any>("/api/quality-checks");
      const groups = res.groups || [];
      setQcGroups(groups);
      setExpandedGroups((prev) => {
        const next = { ...prev };
        for (const g of groups) {
          if (next[g.name] === undefined) next[g.name] = true;
        }
        return next;
      });
    } catch {
      // ignore
    }
  }

  async function loadAll() {
    const [i, b, j, r, p] = await Promise.all([
      listInvoices(),
      listBills(),
      listJournal("limit=60"),
      listRules(),
      listParties("all").catch(() => []),
    ]);
    setInvoices(i);
    setBills(b);
    setJournal(j);
    setRules(r);
    setParties(p);
    if (subTab === "rules") {
      await loadQualityChecks();
    }
  }

  useEffect(() => {
    loadAll();
  }, [subTab]);

  const allChecks = qcGroups.flatMap((g) =>
    (g.checks || []).map((c: any) => ({ ...c, groupName: g.name }))
  );
  const selectedCheck =
    allChecks.find((c) => c.id === selectedCheckId) || allChecks[0] || null;

  useEffect(() => {
    if (selectedCheck && !editingInstruction) {
      setDraftInstruction(selectedCheck.instruction?.userInstruction || "");
    }
  }, [selectedCheckId, selectedCheck?.instruction?.userInstruction, editingInstruction]);

  async function handleToggleCheckEnabled(chk: any) {
    const nextEnabled = !chk.enabled;
    await api(`/api/quality-checks/${chk.id}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: nextEnabled }),
    });
    await loadQualityChecks();
    onChanged(
      `${chk.name} ${nextEnabled ? "enabled" : "disabled"}.`
    );
  }

  async function handleResetInstruction() {
    if (!selectedCheck) return;
    await api(`/api/quality-checks/${selectedCheck.id}/reset`, {
      method: "POST",
    });
    setEditingInstruction(false);
    await loadQualityChecks();
    onChanged(`Reset Agent Instructions for ${selectedCheck.name}.`);
  }

  async function handlePreviewInstruction() {
    if (!selectedCheck) return;
    setPreviewModalOpen(true);
    setPreviewLoading(true);
    try {
      const res = await api<any>(
        `/api/quality-checks/${selectedCheck.id}/dry-run`,
        {
          method: "POST",
          body: JSON.stringify({ userInstruction: draftInstruction }),
        }
      );
      setDryRunResult(res);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSaveAndRunInstruction() {
    if (!selectedCheck) return;
    await api(`/api/quality-checks/${selectedCheck.id}/instructions`, {
      method: "POST",
      body: JSON.stringify({ userInstruction: draftInstruction }),
    });
    setPreviewModalOpen(false);
    setEditingInstruction(false);
    await loadQualityChecks();
    onChanged(`Saved & ran Agent Instructions for ${selectedCheck.name}.`);
  }

  function insertEntityTag(kind: "Category" | "Customer" | "Vendor", id: string | number, name: string) {
    const tag = `<kira-entity data-id="${id}" data-decorator="${kind}" title="${name}">@${name}</kira-entity>`;
    setDraftInstruction((prev) => `${prev.trim()} ${tag} `.trimStart());
    setTagPickerKind(null);
  }

  function insertOperatorToken(token: string) {
    setDraftInstruction((prev) => `${prev.trim()} ${token}`.trimStart());
  }

  async function handleConfirmPayInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInv) return;
    await payInvoice(payingInv.id, {
      paid_date: payingInv.paid_date || null,
      source_account_id: payingInv.source_account_id ? Number(payingInv.source_account_id) : null,
      reference: payingInv.reference || "",
    });
    const num = payingInv.number;
    setPayingInv(null);
    onChanged(`Recorded wire payment for ${num} (Dr Cash / Cr Accounts Receivable).`);
    loadAll();
  }

  // Upload Bill (Kira: up to 10 files at a time; each is read into a bill In Review while the board shows
  // a "Loading bill" card for it; the board stays open).
  const [uploading, setUploading] = useState<string[]>([]);
  async function handleUploadBills(files: FileList | null) {
    if (!files || !files.length) return;
    const list = Array.from(files);
    if (list.length > 10) {
      onChanged("Please select a maximum of 10 PDFs or images at a time");
      return;
    }
    setUploading(list.map((f) => f.name));
    let made = 0;
    try {
      for (const file of list) {
        await uploadBill(file.name, await fileToBase64(file));
        made += 1;
        setUploading((u) => u.slice(1));
      }
      onChanged(made === 1 ? "Bill read — it's In Review." : `${made} bills read — they're In Review.`);
    } catch (e: any) {
      onChanged(e.message || "That bill couldn't be uploaded.");
    } finally {
      setUploading([]);
      setBills(await listBills());
    }
  }


  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!acctCode.trim() || !acctName.trim()) return;
    await createCategory({
      code: acctCode,
      name: acctName,
      type: acctType,
      subtype: acctType === "expense" ? "opex" : "operating",
    });
    setAcctCode("");
    setAcctName("");
    onChanged(`Added category ${acctCode} — ${acctName} to Chart of Accounts.`);
  }

  async function handleDeleteRule(id: number) {
    await deleteRule(id);
    onChanged("Removed AgentPlaybook rule.");
    loadAll();
  }

  async function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleModal || !ruleModal.pattern.trim() || !ruleModal.account_id) return;
    const payload = {
      pattern: ruleModal.pattern.trim(),
      account_id: Number(ruleModal.account_id),
      party_name: ruleModal.party_name.trim(),
    };
    if (ruleModal.id) {
      await updateRule(ruleModal.id, payload);
      onChanged(`Updated rule "${payload.pattern}".`);
    } else {
      await createRule(payload);
      onChanged(`Created rule "${payload.pattern}".`);
    }
    setRuleModal(null);
    loadAll();
  }

  async function handleApplyRule(r: any) {
    const res = await applyRule(r.id);
    onChanged(
      `Applied "${r.pattern}" to ${res.applied} unconfirmed transaction${res.applied === 1 ? "" : "s"}${
        res.skipped_locked ? ` (${res.skipped_locked} in locked month skipped)` : ""
      }.`
    );
    loadAll();
  }

  const refTodayIso = today || new Date().toISOString().slice(0, 10);
  const filteredInvoices = invoices.filter((i) => {
    if (!showVoidedInvoices && i.status === "voided") return false;
    if (
      invoiceFilter.trim() &&
      !`${i.number} ${i.customer} ${i.status} ${i.memo || ""} ${i.reference || ""}`
        .toLowerCase()
        .includes(invoiceFilter.toLowerCase())
    ) {
      return false;
    }
    if (invCustomerFilter.length && !invCustomerFilter.includes(i.customer)) return false;
    if (invMinAmount !== "" && Number(i.amount || 0) < Number(invMinAmount)) return false;
    if (invMaxAmount !== "" && Number(i.amount || 0) > Number(invMaxAmount)) return false;
    if (invIssueFrom && (i.issue_date || "") < invIssueFrom) return false;
    if (invIssueTo && (i.issue_date || "") > invIssueTo) return false;
    if (invDueFrom && (i.due_date || "") < invDueFrom) return false;
    if (invDueTo && (i.due_date || "") > invDueTo) return false;
    return true;
  });

  const paidFilterCutoff = (() => {
    if (paidWindow === "all") return "";
    const [y, m, d] = refTodayIso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - Number(paidWindow)));
    return dt.toISOString().slice(0, 10);
  })();

  const invoiceColumns = [
    {
      key: "draft",
      title: "Draft",
      items: filteredInvoices.filter((i) => i.status === "draft"),
    },
    {
      key: "approved",
      title: "Approved",
      items: filteredInvoices.filter((i) => i.status === "approved"),
    },
    {
      key: "sent",
      title: "Sent",
      items: filteredInvoices.filter((i) => i.status === "sent"),
    },
    // Kira shows Overdue only while some invoice is overdue (a search or filter doesn't hide it).
    ...(invoices.some((i) => i.status === "overdue")
      ? [
          {
            key: "overdue",
            title: "Overdue",
            items: filteredInvoices.filter((i) => i.status === "overdue"),
          },
        ]
      : []),
    {
      key: "paid",
      title: "Paid",
      items: filteredInvoices.filter((i) => {
        if (i.status !== "paid") return false;
        if (!paidFilterCutoff) return true;
        return (i.paid_date || i.issue_date || "") >= paidFilterCutoff;
      }),
    },
    ...(showVoidedInvoices
      ? [
          {
            key: "voided",
            title: "Void",
            items: filteredInvoices.filter((i) => i.status === "voided"),
          },
        ]
      : []),
  ];
  const uniqueInvoiceCustomers = Array.from(new Set(invoices.map((i) => i.customer).filter(Boolean))).sort();
  const activeInvFiltersCount = [
    invCustomerFilter.length ? "customer" : "",
    invMinAmount,
    invMaxAmount,
    invIssueFrom,
    invIssueTo,
    invDueFrom,
    invDueTo,
  ].filter(Boolean).length;

  const filteredGroups = qcGroups
    .map((g) => ({
      ...g,
      checks: (g.checks || []).filter(
        (c: any) =>
          !checkSearch.trim() ||
          c.name.toLowerCase().includes(checkSearch.toLowerCase()) ||
          c.description.toLowerCase().includes(checkSearch.toLowerCase())
      ),
    }))
    .filter((g) => g.checks.length > 0);

  return (
    <div className={subTab === "bills" || subTab === "invoices" ? "space-y-5" : "space-y-5 pb-20"}>
      {/* 2. INVOICES (AR) — Kira Invoices Header + Filters + 4-Column Kanban Workflow Board */}
      {subTab === "invoices" && (
        <InvoicesBoardView
          columns={invoiceColumns}
          showVoided={showVoidedInvoices}
          onToggleVoided={() =>
            setShowVoidedInvoices((v) => {
              try {
                window.localStorage.setItem(voidedInvoicesKey, v ? "0" : "1");
              } catch {
                /* no storage in this browser; the toggle still works for this visit */
              }
              return !v;
            })
          }
          paidWindow={paidWindow}
          onChangePaidWindow={(next) => setPaidWindow(next)}
          search={invoiceFilter}
          onChangeSearch={(next) => setInvoiceFilter(next)}
          uniqueCustomers={uniqueInvoiceCustomers}
          customerFilter={invCustomerFilter}
          onChangeCustomerFilter={(next) => setInvCustomerFilter(next)}
          minAmount={invMinAmount}
          onChangeMinAmount={(next) => setInvMinAmount(next)}
          maxAmount={invMaxAmount}
          onChangeMaxAmount={(next) => setInvMaxAmount(next)}
          issueFrom={invIssueFrom}
          onChangeIssueFrom={(next) => setInvIssueFrom(next)}
          issueTo={invIssueTo}
          onChangeIssueTo={(next) => setInvIssueTo(next)}
          dueFrom={invDueFrom}
          onChangeDueFrom={(next) => setInvDueFrom(next)}
          dueTo={invDueTo}
          onChangeDueTo={(next) => setInvDueTo(next)}
          activeFilterCount={activeInvFiltersCount}
          onClearFilters={() => {
            setInvCustomerFilter([]);
            setInvMinAmount("");
            setInvMaxAmount("");
            setInvIssueFrom("");
            setInvIssueTo("");
            setInvDueFrom("");
            setInvDueTo("");
          }}
          onOpenInvoice={onOpenInvoice}
          todayIso={refTodayIso}
        />
      )}

      {/* 3. BILLS (AP): Kira' Bills board. A card opens the bill's own page. */}
      {subTab === "bills" && (
        <BillsBoardView
          bills={bills}
          todayIso={refTodayIso}
          uploading={uploading}
          onUpload={handleUploadBills}
          onCreateBill={() => onCreateBill?.()}
          onOpenBill={(id) => onOpenBill?.(id)}
        />
      )}

      {/* 4. CATEGORIES / CHART OF ACCOUNTS */}
      {subTab === "coa" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-xl bg-white border border-[#E4EBF2] overflow-hidden shadow-2xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F6F9] text-[#7080A5] uppercase text-[10.5px] font-extrabold border-b border-[#EAEDF2]">
                <tr>
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Category Name</th>
                  <th className="py-3 px-4">Category Type</th>
                  <th className="py-3 px-4 text-right">Journal Lines</th>
                  <th className="py-3 px-4 text-right">Current Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEDF2]">
                {accounts.map((a) => {
                  const catColor = getCategoryColor(a.type, a.subtype);
                  return (
                    <tr
                      key={a.id}
                      onClick={() => onDrilldown(a.id, `${a.code} ${a.name}`)}
                      className="kira-row-hover cursor-pointer transition"
                    >
                      <td className="py-2.5 px-4 font-mono text-[#7080A5]">
                        {a.code}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-[#223358]">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: catColor.hex }}
                          />
                          {a.name}
                        </div>
                        <div className="text-[11px] text-[#7080A5] font-normal pl-4">
                          {a.description}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className="px-2 py-0.5 rounded font-mono text-[10.5px] font-bold uppercase"
                          style={{
                            backgroundColor: catColor.badgeBg,
                            color: catColor.hex,
                          }}
                        >
                          {catColor.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-[#7080A5]">
                        {a.line_count}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-[#182429] tabular-nums">
                        {fmtCurrency(a.balance)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleCreateAccount}
            className="lg:col-span-4 rounded-xl bg-white border border-[#E4EBF2] p-5 space-y-4 h-fit shadow-2xs"
          >
            <h3 className="text-sm font-extrabold text-[#223358] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#00A69C]" />
              Add Category to Chart of Accounts
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#32497f] mb-1">
                  GL Code
                </label>
                <input
                  type="text"
                  required
                  value={acctCode}
                  onChange={(e) => setAcctCode(e.target.value)}
                  placeholder="6250"
                  className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3.5 py-2 text-sm text-[#182429] font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#32497f] mb-1">
                  Type
                </label>
                <select
                  value={acctType}
                  onChange={(e) => setAcctType(e.target.value)}
                  className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-sm text-[#182429]"
                >
                  <option value="expense">Expenses (#FA8072)</option>
                  <option value="revenue">Income (#33BDD0)</option>
                  <option value="asset">Assets (#2C9D80)</option>
                  <option value="liability">Liabilities (#F9A455)</option>
                  <option value="equity">Equity (#7B82D0)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">
                Category Name
              </label>
              <input
                type="text"
                required
                value={acctName}
                onChange={(e) => setAcctName(e.target.value)}
                placeholder="AI & GPU Compute"
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3.5 py-2 text-sm text-[#182429]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold transition"
            >
              Create Category
            </button>
          </form>
        </div>
      )}

      {/* 5. DOUBLE-ENTRY JOURNAL */}
      {subTab === "journal" && (
        <div className="space-y-3">
          {journal.map((je) => (
            <div
              key={je.id}
              className="rounded-xl bg-white border border-[#E4EBF2] p-4 shadow-2xs"
            >
              <div className="flex items-center justify-between border-b border-[#EAEDF2] pb-2.5 mb-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[#223358] font-bold">
                    JE #{je.id}
                  </span>
                  <span className="font-mono text-[#7080A5]">{je.date}</span>
                  <span className="uppercase font-mono text-[10px] px-2 py-0.5 rounded bg-[#F5F6F9] text-[#32497f] border border-[#C1C8D9] font-bold">
                    {je.source}
                  </span>
                  <span className="text-[#182429] font-bold">{je.memo}</span>
                </div>
                <span className="text-[11px] font-mono text-[#00746d] font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#00A69C]" /> Balanced
                </span>
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-[#F5F6F9]">
                  {je.lines.map((l: any, idx: number) => (
                    <tr key={idx}>
                      <td className="py-1 text-[#32497f] font-medium">
                        <span className="font-mono text-[#7080A5] mr-2">
                          {l.account_code}
                        </span>
                        {l.account_name}
                      </td>
                      <td className="py-1 text-right font-mono text-[#182429] w-32 tabular-nums">
                        {l.debit > 0 ? `Dr ${fmtCurrency(l.debit)}` : ""}
                      </td>
                      <td className="py-1 text-right font-mono text-[#182429] w-32 tabular-nums">
                        {l.credit > 0 ? `Cr ${fmtCurrency(l.credit)}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* 6. AGENT INSTRUCTIONS / QUALITY CHECKS (`PolicyEditorApplication-CTM3tbKm.js`) + PLAYBOOKS */}
      {subTab === "rules" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Sidebar: Filter checks… + Collapsible Policy Groups */}
            <aside className="lg:col-span-4 rounded-xl bg-white border border-[#E4EBF2] shadow-2xs flex flex-col overflow-hidden">
              <div className="p-3.5 border-b border-[#EAEDF2] bg-[#F5F6F9]/70">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#7080A5] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={checkSearch}
                    onChange={(e) => setCheckSearch(e.target.value)}
                    placeholder="Filter checks…"
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-[#C1C8D9] text-xs text-[#182429] placeholder-[#7080A5] focus:outline-none focus:border-[#223358]"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#EAEDF2]">
                {filteredGroups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#7080A5]">
                    No matching checks found.
                  </div>
                ) : (
                  filteredGroups.map((g) => {
                    const isOpen = expandedGroups[g.name] !== false;
                    return (
                      <div key={g.name}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [g.name]: !isOpen,
                            }))
                          }
                          className="w-full px-4 py-2.5 bg-[#F5F6F9]/50 hover:bg-[#F5F6F9] flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#7080A5]"
                        >
                          <span>{g.name}</span>
                          {isOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isOpen && (
                          <div className="divide-y divide-[#F5F6F9]">
                            {g.checks.map((chk: any) => {
                              const active = selectedCheck?.id === chk.id;
                              return (
                                <button
                                  key={chk.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCheckId(chk.id);
                                    setEditingInstruction(false);
                                  }}
                                  className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition ${
                                    active
                                      ? "bg-[#7597E8]/15 border-l-3 border-[#223358]"
                                      : "hover:bg-[#F5F6F9]/70"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-[#223358] truncate">
                                      {chk.name}
                                    </div>
                                    <div className="text-[11px] text-[#7080A5] truncate mt-0.5">
                                      {chk.objectKind} · {chk.owner}
                                    </div>
                                  </div>
                                  <span
                                    data-enabled={chk.enabled}
                                    title={chk.enabled ? "Enabled" : "Disabled"}
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      chk.enabled ? "bg-[#00A69C]" : "bg-[#C1C8D9]"
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Detail Panel: Policy Header + Enable Toggle + Agent Instructions Editor */}
            <div className="lg:col-span-8 space-y-5">
              {selectedCheck && (
                <div className="rounded-xl bg-white border border-[#E4EBF2] p-6 shadow-2xs space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAEDF2] pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-5 h-5 text-[#00A69C]" />
                        <h2 className="text-base font-black text-[#223358]">
                          {selectedCheck.name}
                        </h2>
                      </div>
                      <p className="text-xs text-[#7080A5] mt-1">
                        {selectedCheck.description}
                      </p>
                      <div className="text-[11px] font-mono text-[#7080A5] mt-1.5">
                        Items refreshed just now · Scope: {selectedCheck.objectKind}
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <span className="text-xs font-bold text-[#32497f]">
                        Enable policy check
                      </span>
                      <KiraCheckbox
                        aria-label="Enable policy check"
                        checked={Boolean(selectedCheck.enabled)}
                        onChange={() => handleToggleCheckEnabled(selectedCheck)}
                      />
                    </label>
                  </div>

                  {/* Agent Instructions Section (`mn` in PolicyEditorApplication-CTM3tbKm.js) */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#223358] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#5E5BE9]" />
                        Agent Instructions
                      </h3>
                      <div className="flex items-center gap-2">
                        {!editingInstruction ? (
                          <>
                            <button
                              type="button"
                              onClick={handleResetInstruction}
                              className="px-3 py-1 rounded-md bg-[#F5F6F9] hover:bg-[#EAEDF2] text-[#32497f] border border-[#C1C8D9] text-xs font-bold flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> Reset
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDraftInstruction(
                                  selectedCheck.instruction?.userInstruction || ""
                                );
                                setEditingInstruction(true);
                              }}
                              className="px-3 py-1 rounded-md bg-[#223358] hover:bg-[#32497f] text-white text-xs font-bold flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingInstruction(false);
                                setTagPickerKind(null);
                              }}
                              className="px-3 py-1 rounded-md bg-[#F5F6F9] hover:bg-[#EAEDF2] text-[#32497f] border border-[#C1C8D9] text-xs font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={handlePreviewInstruction}
                              className="px-3.5 py-1 rounded-md bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> Preview
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {!editingInstruction ? (
                      <div className="rounded-xl bg-[#F5F6F9] border border-[#EAEDF2] p-4 space-y-3">
                        <div className="text-xs text-[#182429] leading-relaxed">
                          {renderInstructionEntities(
                            selectedCheck.instruction?.userInstruction || ""
                          )}
                        </div>
                        {selectedCheck.summaryBullets?.length > 0 && (
                          <ol className="list-decimal list-inside space-y-1 text-xs text-[#32497f] border-t border-[#EAEDF2] pt-2.5">
                            {selectedCheck.summaryBullets.map(
                              (b: string, idx: number) => (
                                <li key={idx}>{b}</li>
                              )
                            )}
                          </ol>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#F5F6F9] border border-[#32497f] p-4 space-y-3">
                        {/* Quick-insert Entity & Threshold Chip Bar (`Hi`/`ki`) */}
                        <div className="flex flex-wrap items-center gap-1.5 relative">
                          {(["Category", "Customer", "Vendor"] as const).map(
                            (kind) => (
                              <button
                                key={kind}
                                type="button"
                                onClick={() =>
                                  setTagPickerKind(
                                    tagPickerKind === kind ? null : kind
                                  )
                                }
                                className="px-2.5 py-1 rounded-md bg-white hover:bg-[#e8eefb] text-[#223358] border border-[#C1C8D9] text-xs font-bold"
                              >
                                @{kind}
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            onClick={() => insertOperatorToken("> $")}
                            className="px-2.5 py-1 rounded-md bg-white hover:bg-[#e8eefb] text-[#223358] border border-[#C1C8D9] text-xs font-mono font-bold"
                          >
                            &gt; $
                          </button>
                          <button
                            type="button"
                            onClick={() => insertOperatorToken("< $")}
                            className="px-2.5 py-1 rounded-md bg-white hover:bg-[#e8eefb] text-[#223358] border border-[#C1C8D9] text-xs font-mono font-bold"
                          >
                            &lt; $
                          </button>

                          {tagPickerKind && (
                            <div className="absolute top-9 left-0 z-20 w-64 max-h-48 overflow-y-auto rounded-xl bg-white border border-[#C1C8D9] shadow-xl p-1.5 space-y-0.5">
                              {tagPickerKind === "Category"
                                ? accounts.slice(0, 20).map((a) => (
                                    <button
                                      key={a.id}
                                      type="button"
                                      onClick={() =>
                                        insertEntityTag("Category", a.id, a.name)
                                      }
                                      className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-[#F5F6F9] rounded-md text-[#223358] font-semibold truncate"
                                    >
                                      {a.code} · {a.name}
                                    </button>
                                  ))
                                : parties
                                    .filter((p) =>
                                      tagPickerKind === "Customer"
                                        ? p.kind === "customer"
                                        : p.kind === "vendor"
                                    )
                                    .slice(0, 20)
                                    .map((p) => (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() =>
                                          insertEntityTag(
                                            tagPickerKind,
                                            p.id,
                                            p.name
                                          )
                                        }
                                        className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-[#F5F6F9] rounded-md text-[#223358] font-semibold truncate"
                                      >
                                        {p.name}
                                      </button>
                                    ))}
                            </div>
                          )}
                        </div>

                        <textarea
                          rows={3}
                          value={draftInstruction}
                          onChange={(e) => setDraftInstruction(e.target.value)}
                          placeholder="Describe when Kira should flag transactions for review…"
                          className="w-full rounded-lg bg-white border border-[#C1C8D9] p-3 text-xs text-[#182429] font-medium focus:outline-none focus:border-[#223358]"
                        />
                        <div className="text-[11px] text-[#7080A5]">
                          Live preview: {renderInstructionEntities(draftInstruction)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Classic Learned AgentPlaybook & AgentUserMemory Table */}
              <div className="rounded-xl bg-white border border-[#E4EBF2] p-6 shadow-2xs">
                <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#223358]">
                      Kira AgentPlaybook & AgentUserMemory Rules
                    </h3>
                    <p className="text-xs text-[#7080A5] mt-0.5">
                      Create explicit pattern rules or review Layer-1 rules learned from your ledger corrections.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRuleModal({
                        pattern: "",
                        party_name: "",
                        account_id: String(bookableAccounts.find((a) => a.type === "expense")?.id || bookableAccounts[0]?.id || ""),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#223358] hover:bg-[#32497f] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Rule
                  </button>
                </div>
                {rules.length === 0 ? (
                  <div className="p-8 text-center text-[#7080A5] text-xs border border-dashed border-[#C1C8D9] rounded-xl">
                    No custom playbooks learned yet — go to the Ledger tab, change any
                    transaction's category, and watch Kira learn a rule
                    automatically!
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="text-[#7080A5] uppercase text-[10.5px] font-extrabold border-b border-[#EAEDF2]">
                      <tr>
                        <th className="py-2.5 px-3">Fingerprint Pattern</th>
                        <th className="py-2.5 px-3">Party</th>
                        <th className="py-2.5 px-3">Target Category</th>
                        <th className="py-2.5 px-3 text-right">Auto-Matches</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAEDF2]">
                      {rules.map((r) => (
                        <tr key={r.id} className="kira-row-hover">
                          <td className="py-2.5 px-3 font-mono text-[#00746d] font-bold">
                            "{r.pattern}"
                          </td>
                          <td className="py-2.5 px-3 text-[#223358] font-semibold">
                            {r.party || "Any"}
                          </td>
                          <td className="py-2.5 px-3 text-[#182429]">
                            <span className="font-mono text-[#7080A5] mr-1.5">
                              {r.account?.code}
                            </span>
                            {r.account?.name}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#32497f]">
                            {r.hits}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Apply rule to unconfirmed transactions"
                                onClick={() => handleApplyRule(r)}
                                className="px-2 py-1 rounded-md bg-[#00A69C]/12 hover:bg-[#00A69C] text-[#00746d] hover:text-white text-[11px] font-bold transition"
                              >
                                Apply
                              </button>
                              <button
                                type="button"
                                title="Edit rule"
                                onClick={() =>
                                  setRuleModal({
                                    id: r.id,
                                    pattern: r.pattern || "",
                                    party_name: r.party || "",
                                    account_id: String(r.account?.id || ""),
                                  })
                                }
                                className="p-1.5 rounded-md text-[#7080A5] hover:text-[#223358] hover:bg-[#F5F6F9]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete rule"
                                onClick={() => handleDeleteRule(r.id)}
                                className="p-1.5 rounded-md text-[#7080A5] hover:text-[#DA576E] hover:bg-[#F5F6F9]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {/* Dry-Run Preview & Save Modal (`xr` in PolicyEditorApplication-CTM3tbKm.js) */}
          {previewModalOpen && (
            <div
              role="dialog"
              aria-label="Draft policy preview"
              className="fixed inset-0 z-50 bg-[#040911]/40 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="w-full max-w-xl rounded-2xl bg-white border border-[#E4EBF2] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
                <div className="px-6 py-4 border-b border-[#EAEDF2] flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-black text-[#223358]">
                      {previewLoading ? "Drafting…" : "Draft"}
                    </h3>
                    <p className="text-xs text-[#7080A5]">
                      Kira generated this summary, edit it or save to create new items.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewModalOpen(false)}
                    className="p-1 rounded-full text-[#7080A5] hover:bg-[#F5F6F9]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-4">
                  {dryRunResult?.summaryBullets && (
                    <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#223358] font-semibold bg-[#F5F6F9] p-4 rounded-xl border border-[#EAEDF2]">
                      {dryRunResult.summaryBullets.map((b: string, i: number) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ol>
                  )}

                  <div className="space-y-2">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#7080A5]">
                      Preview
                    </div>
                    {previewLoading ? (
                      <div className="p-4" aria-busy="true">
                        <SkeletonListRows rows={4} />
                      </div>
                    ) : (dryRunResult?.flaggedCount || 0) === 0 ? (
                      <div className="p-4 rounded-xl bg-[#F5F6F9] text-xs text-[#7080A5]">
                        0 items were flagged on current history. To find existing examples, broaden your instructions.
                      </div>
                    ) : (
                      <>
                        <div className="text-xs font-bold text-[#223358]">
                          {dryRunResult.flaggedCount} items were flagged. Here is the preview:
                        </div>
                        <div className="rounded-xl border border-[#EAEDF2] divide-y divide-[#EAEDF2] max-h-56 overflow-y-auto">
                          {(dryRunResult.flaggedTransactions || []).map(
                            (t: any) => (
                              <div
                                key={t.id}
                                className="px-4 py-2.5 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <div className="font-bold text-[#223358]">
                                    {t.description}
                                  </div>
                                  <div className="text-[11px] text-[#7080A5]">
                                    {t.date} · {t.categoryName}
                                  </div>
                                </div>
                                <div className="font-mono font-bold text-[#182429]">
                                  {t.amount?.formatted}
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="px-6 py-4 border-t border-[#EAEDF2] bg-[#F5F6F9]/60 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPreviewModalOpen(false)}
                    className="px-4 py-2 rounded-lg bg-white border border-[#C1C8D9] text-xs font-bold text-[#32497f]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndRunInstruction}
                    className="px-4 py-2 rounded-lg bg-[#223358] hover:bg-[#32497f] text-xs font-extrabold text-white"
                  >
                    Save &amp; Run
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 8. CONNECTIONS — Matches Kira Connections sections navigation + My Connections */}
      {subTab === "connections" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <nav
            aria-label="Connections sections"
            className="lg:col-span-3 rounded-xl bg-white border border-[#E4EBF2] p-3 shadow-2xs h-fit space-y-1"
          >
            <div className="px-3 py-2 text-xs font-extrabold uppercase tracking-wider text-[#7080A5]">
              Connections
            </div>
            {CONNECTION_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setConnSection(s.id)}
                className={`w-full px-3 py-2 rounded-lg text-left text-xs font-bold transition ${
                  connSection === s.id
                    ? "bg-[#223358] text-white"
                    : "text-[#32497f] hover:bg-[#F5F6F9]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </nav>

          <div className="lg:col-span-9 space-y-4">
            <div className="rounded-xl bg-white border border-[#E4EBF2] p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-black text-[#223358]">
                  Seamless Connections in a Snap
                </div>
                <div className="text-xs text-[#7080A5] mt-0.5">
                  Get started by connecting your bank, card, payroll, or revenue provider.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onChanged("All bank & subledger feeds synced with zero discrepancies.")
                }
                className="px-4 py-2 rounded-lg bg-[#223358] hover:bg-[#32497f] text-white text-xs font-extrabold shrink-0"
              >
                Connect My Bank
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {CONNECTIONS_DATA.filter(
                (c) => connSection === "all" || c.section === connSection
              ).map((c, i) => (
                <div
                  key={i}
                  className="p-5 rounded-xl bg-white border border-[#E4EBF2] shadow-2xs space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#7080A5]">
                      {c.category}
                    </span>
                    <span className="w-2.5 h-2.5 rounded-full bg-[#00FCB8]" />
                  </div>
                  <div className="text-sm font-black text-[#223358]">{c.name}</div>
                  <div className="text-xs text-[#32497f] font-medium">
                    {c.accounts}
                  </div>
                  <div className="pt-2 border-t border-[#EAEDF2] text-[11px] font-mono text-[#00746d] font-bold">
                    {c.status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {payingInv && (
        <div role="dialog" aria-label="Record Wire Payment" className="fixed inset-0 z-50 bg-[#040911]/40 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmPayInvoice} className="w-full max-w-md rounded-2xl bg-white border border-[#E4EBF2] shadow-2xl p-6 space-y-4">
            <h3 className="text-sm font-extrabold text-[#223358]">Record Wire Payment · {payingInv.number}</h3>
            <p className="text-xs text-[#7080A5]">Amount: <b>{fmtCurrency(payingInv.amount)}</b></p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#32497f] mb-1">Payment Date</label>
                <input
                  type="date"
                  value={payingInv.paid_date}
                  onChange={(e) => setPayingInv({ ...payingInv, paid_date: e.target.value })}
                  className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#32497f] mb-1">Deposit To</label>
                <select
                  value={payingInv.source_account_id}
                  onChange={(e) => setPayingInv({ ...payingInv, source_account_id: e.target.value })}
                  className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
                >
                  <option value="">Default Cash Account</option>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Wire Reference</label>
              <input
                type="text"
                placeholder="e.g. WIRE-4829"
                value={payingInv.reference}
                onChange={(e) => setPayingInv({ ...payingInv, reference: e.target.value })}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayingInv(null)} className="px-3 py-1.5 rounded-lg border border-[#C1C8D9] text-xs font-bold text-[#32497f]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#00A69C] text-white text-xs font-bold">
                Confirm Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {ruleModal && (
        <div role="dialog" aria-label={ruleModal.id ? "Edit Rule" : "Create Rule"} className="fixed inset-0 z-50 bg-[#040911]/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveRule} className="w-full max-w-md rounded-2xl bg-white border border-[#E4EBF2] shadow-2xl p-6 space-y-4">
            <h3 className="text-sm font-extrabold text-[#223358]">{ruleModal.id ? "Edit Categorization Rule" : "New Categorization Rule"}</h3>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Merchant / Descriptor Pattern</label>
              <input
                type="text"
                required
                placeholder="e.g. CLOUDFLARE or AWS"
                value={ruleModal.pattern}
                onChange={(e) => setRuleModal({ ...ruleModal, pattern: e.target.value })}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Party (optional)</label>
              <input
                type="text"
                placeholder="Leave blank to match pattern for any party"
                value={ruleModal.party_name}
                onChange={(e) => setRuleModal({ ...ruleModal, party_name: e.target.value })}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Target Category</label>
              <select
                required
                value={ruleModal.account_id}
                onChange={(e) => setRuleModal({ ...ruleModal, account_id: e.target.value })}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              >
                {bookableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRuleModal(null)} className="px-3 py-1.5 rounded-lg border border-[#C1C8D9] text-xs font-bold text-[#32497f]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#223358] text-white text-xs font-bold">
                {ruleModal.id ? "Save Rule" : "Create Rule"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
