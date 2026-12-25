// A bill on a page of its own, after Kira' bill page (recorded 2026-11-14 in the user's account at 1600x1000).
// In review: the document (zoom, pages) beside "New Bill" (vendor, NEW + Complete Vendor Profile, invoice number,
// reference, dates, memo, items Basic / Split N Items, Bill Amount vs Items Amount) and a sidebar rail; Approve ▾
// (Approve and Close, Mark as Paid…, Save Draft & Close), ⋮ (Download, Delete…).
// Approved: View / Edit; View shows the vendor and invoice box, the amount and due date, Bill Details with
// View as basic / detailed / journal; the sidebar has Payment Details (Pay With, Delivery), Vendor (monthly
// spend, Recent Bills), Comments and Activity; Pay ▾ (Mark as Paid…), ⋮ (Void Bill…).
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DSvgAlertCircle,
  DSvgAlertTriangleSolid,
  DSvgAttachment01,
  DSvgDownload01,
  DSvgMessageChatSquare,
  DSvgSearchSm,
  DSvgSend03Solid,
  DSvgArrowNarrowLeft,
  DSvgBank,
  DSvgBuilding02,
  DSvgBuilding07,
  DSvgCalendar,
  DSvgCheck,
  DSvgChevronDown,
  DSvgChevronRight,
  DSvgClock,
  DSvgClockFastForward,
  DSvgCreditCardAngle,
  DSvgCurrencyDollar,
  DSvgDetectedInputStars,
  DSvgDotsVerticalSolid,
  DSvgEdit02,
  DSvgExpand05,
  DSvgEye,
  DSvgInvoicing,
  DSvgMarkerPin02,
  DSvgMaximize01,
  DSvgMessageSquare02,
  DSvgMinimize01,
  DSvgMinus,
  DSvgMoneyMove,
  DSvgPlus,
  DSvgRows03,
  DSvgRowsSingle,
  DSvgSlashCircle01,
  DSvgTable,
  DSvgTag01,
  DSvgTrash01,
} from "../components/KiraPageIcons";
import {
  addBillDocument,
  approveBill,
  commentOnBill,
  createBillDraft,
  fileToBase64,
  setBillApprover,
  completeBillVendor,
  deleteBill,
  deleteBillDraft,
  getBill,
  returnBillToReview,
  submitBillForApproval,
  updateBill,
  updateBillDraft,
  voidBill,
  type BillDetail,
  type BillDraft,
} from "../graphql/bills";
import { listBills, listParties, listTeam, payBill } from "../graphql/books";
import { AddConnectionDialog } from "../components/AddConnectionDialog";
import { AlertModal } from "../components/KiraUI";
import { RingLogo } from "../components/RingLogo";
import { SkeletonPageCard } from "../components/Skeleton";
import { ThreadPanel } from "../components/Threads";
import { WORKSPACE_SLUG } from "../routing";
import "../bill-page.css";
import "../bill-detail.css";

const money = (v: number) => `${v < 0 ? "-" : ""}RM ${Math.abs(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const letter = (name: string) => (name.trim().charAt(0) || "?").toUpperCase();
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const ago = (iso: string) => {
  const t = Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  const s = Math.max(0, (Date.now() - t) / 1000);
  for (const [n, u] of [[31536000, "year"], [2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]] as const) {
    const v = Math.floor(s / n);
    if (v >= 1) return v === 1 ? `${u === "hour" ? "an" : "a"} ${u} ago` : `${v} ${u}s ago`;
  }
  return "just now";
};
const AV = ["#c2410c", "#7597e8", "#96895a", "#00a69c", "#5e5be9", "#806954"];
const avatar = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AV[h % AV.length];
};

type Tab = "payment" | "vendor" | "comments" | "activity";

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const lineSum = (lines: { qty: number; price: number }[]) => Math.round(lines.reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.price) || 0), 0) * 100) / 100;

/** Kira' Create Bill page starts empty: today's invoice date, due in 30 days, one line on Uncategorized Expense. */
function blankBill(expense: any[], approver: BillDetail["approver"]): BillDetail {
  const today = isoToday();
  const cat = expense.find((a) => /uncategori[sz]ed/i.test(a.name)) || expense[0];
  return {
    id: 0,
    status: "review",
    source: "manual",
    number: "",
    reference: "",
    vendor: "",
    party_id: 0,
    vendor_email: "",
    vendor_new: false,
    bill_date: today,
    due_date: addDays(today, 30),
    days_overdue: 0,
    memo: "",
    amount: 0,
    items_amount: 0,
    lines: [{ description: "", qty: 1, price: 0, account_id: cat?.id ?? null, account_name: cat?.name ?? "" }],
    read_fields: [],
    document_id: null,
    document_name: "",
    document_pages: 0,
    paid_date: null,
    void_date: null,
    void_reason: "",
    documents: [],
    approver,
    activity: [],
    journal_lines: [],
    vendor_month_label: "",
    vendor_month_total: 0,
    vendor_series: [],
    vendor_recent: [],
  };
}

/** Kira lays a bill out "narrow" up to 1280px wide: the sidebar stays a rail and opens over the page. */
function useNarrow() {
  const q = "(max-width: 1280px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

function Read({ on }: { on: boolean }) {
  return on ? (
    <span className="kbx-read" aria-label="Read from the document" title="Read from the document">
      <DSvgDetectedInputStars size={16} />
    </span>
  ) : null;
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);
  return ref;
}

export function BillPage({
  billId,
  accounts,
  billApprover,
  onBack,
  onChanged,
  onError,
  onOpenBill,
  onOpenVendor,
  onOpenConnections,
  currentUserId,
  onCreated,
}: {
  /** A bill's id, or "draft" for Create Bill (nothing is stored until it's saved or approved). */
  billId: number | "draft";
  /** Create Bill saved the bill: it now has an id (the page moves to its address). */
  onCreated?: (id: number) => void;
  accounts: any[];
  /** The Settings › Bills approver; the bill itself now says who approves it (bill.approver). */
  billApprover?: { id: number; name: string; email: string } | null;
  onOpenConnections?: () => void;
  currentUserId?: number;
  onBack: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
  onOpenBill?: (id: number) => void;
  onOpenVendor?: (partyId: number) => void;
}) {
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [split, setSplit] = useState(false);
  const [approveMenu, setApproveMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [profile, setProfile] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sidebar, setSidebar] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("payment");
  const [viewAs, setViewAs] = useState<"basic" | "detailed" | "journal">("detailed");
  const [zoom, setZoom] = useState(1);
  const [docOpen, setDocOpen] = useState(true);
  const [team, setTeam] = useState<Person[]>([]);
  const [approverOpen, setApproverOpen] = useState(false);
  const [docIdx, setDocIdx] = useState(0);
  const [docMenu, setDocMenu] = useState<number | null>(null);
  const [connOpen, setConnOpen] = useState(false);
  const addDocRef = useRef<HTMLInputElement>(null);
  const isNew = billId === "draft";
  const narrow = useNarrow();
  const [dirty, setDirty] = useState(false);
  const [approverTouched, setApproverTouched] = useState(false);
  const [newVendor, setNewVendor] = useState<{ kind: "business" | "individual"; email: string } | null>(null);
  const [vendorOpen, setVendorOpen] = useState(false);
  const [vendorQuery, setVendorQuery] = useState("");
  const [parties, setParties] = useState<{ id: number; name: string; email?: string }[]>([]);
  const [addVendorName, setAddVendorName] = useState<string | null>(null);
  const vendorRef = useOutside(vendorOpen, () => setVendorOpen(false));
  const approverRef = useOutside(approverOpen, () => setApproverOpen(false));
  const approveRef = useOutside(approveMenu, () => setApproveMenu(false));
  const moreRef = useOutside(moreMenu, () => setMoreMenu(false));
  const expense = useMemo(() => accounts.filter((a) => a.type === "expense" && a.active !== false), [accounts]);
  const cashAccounts = useMemo(() => accounts.filter((a) => (a.subtype === "bank" || a.subtype === "credit_card") && a.active !== false), [accounts]);

  useEffect(() => {
    listTeam().then(setTeam, () => setTeam([]));
  }, []);
  useEffect(() => {
    if (docMenu === null) return;
    const down = (e: MouseEvent) => !(e.target as HTMLElement).closest?.(".kbx-thumb-wrap") && setDocMenu(null);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [docMenu]);

  useEffect(() => {
    if (!isNew) return;
    // Kira' "Lookup vendor…" lists every vendor, including ones that so far only have bills.
    Promise.all([listParties("all").catch(() => []), listBills().catch(() => [])]).then(([rows, bills]: [any[], any[]]) => {
      const byName = new Map<string, { id: number; name: string; email?: string }>();
      for (const r of rows) byName.set(r.name, { id: r.id, name: r.name, email: r.email || "" });
      for (const b of bills) if (b.vendor && !byName.has(b.vendor)) byName.set(b.vendor, { id: b.party_id, name: b.vendor, email: "" });
      setParties([...byName.values()].sort((a, b) => a.name.localeCompare(b.name)));
    });
  }, [isNew]);

  useEffect(() => {
    setDocIdx(0);
    setDirty(false);
    setApproverTouched(false);
    setNewVendor(null);
    if (billId === "draft") {
      setBill(blankBill(expense, billApprover ? { id: billApprover.id, name: billApprover.name, email: billApprover.email } : null));
      setMode("view");
      setSidebar(null);
      return;
    }
    getBill(billId).then(
      (b) => {
        setBill(b);
        setMode("view");
        setSidebar(null);
      },
      (e) => onError(e.message || "That bill couldn't be loaded.")
    );
  }, [billId]);

  if (!bill) {
    return (
      <div className="kbx-page" aria-busy="true">
        <SkeletonPageCard rows={5} />
      </div>
    );
  }
  const review = bill.status === "review";
  const pending = bill.status === "pending_approval";
  const draft = review || pending;
  const posted = !draft;
  const openBill = bill.status === "open";
  const voided = bill.status === "voided";
  const editing = draft || mode === "edit";
  const editable = (review || (openBill && mode === "edit"));
  const read = (f: string) => bill.read_fields.includes(f);
  // Kira opens a bill in review with the sidebar folded to its rail, an approved bill with it open.
  // Narrow (Kira: up to 1280px) keeps the rail; a rail button opens the sidebar over the page.
  const sideOpen = narrow ? false : sidebar ?? posted;
  const overlayOpen = narrow && sidebar === true;
  const manual = isNew || (draft && bill.source === "manual");
  const blocked = bill.vendor_new
    ? "Complete the vendor profile before approving."
    : isNew && !bill.vendor
    ? "Add the vendor before approving."
    : isNew && bill.amount <= 0
    ? "The bill amount has to be more than zero."
    : "";
  const approver = bill.approver;
  // Kira: when you are the bill's approver you approve it yourself; anyone else gets Send for Approval.
  const requiresApprover = review && Boolean(approver) && approver!.id !== currentUserId;
  const pickApprover = (userId: number | null) => {
    if (isNew) {
      const who = userId === null ? null : team.find((p) => p.id === userId);
      setBill({ ...bill, approver: who ? { id: who.id, name: who.name, email: who.email || "" } : null });
      setApproverTouched(true);
      setApproverOpen(false);
      setDirty(true);
      return;
    }
    return run("Updating approver…", async () => {
      setApproverOpen(false);
      setBill(await setBillApprover(bill.id, userId));
    });
  };
  // Create Bill: store the typed-in bill (In Review); the page then moves to its address.
  const persist = async (): Promise<BillDetail> => {
    const made = await createBillDraft({
      vendor_name: bill.vendor || null,
      vendor_kind: newVendor?.kind ?? null,
      vendor_email: newVendor?.email || bill.vendor_email || null,
      number: bill.number,
      reference: bill.reference,
      bill_date: bill.bill_date,
      due_date: bill.due_date,
      memo: bill.memo,
      lines: bill.lines.map((l) => ({ description: l.description, qty: Number(l.qty) || 0, price: Number(l.price) || 0, account_id: l.account_id })),
      approver_set: approverTouched,
      approver_id: approverTouched ? bill.approver?.id ?? null : null,
    });
    setDirty(false);
    return made;
  };
  const saveNew = (close: boolean) =>
    run("Saving bill…", async () => {
      const made = await persist();
      onChanged(made.number ? `Saved bill ${made.number}. It's In Review.` : "Saved the bill. It's In Review.");
      if (close) onBack();
      else onCreated?.(made.id);
    });
  const pickVendor = (name: string, email: string, profile: { kind: "business" | "individual"; email: string } | null) => {
    setVendorOpen(false);
    setVendorQuery("");
    setNewVendor(profile);
    setBill({ ...bill, vendor: name, vendor_email: email });
    setDirty(true);
  };
  const addDocuments = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    run(list.length === 1 ? "Adding document…" : "Adding documents…", async () => {
      let next = bill;
      for (const f of list) next = await addBillDocument(bill.id, f.name, await fileToBase64(f));
      setBill(next);
      setDocIdx(next.documents.length - 1);
      onChanged(list.length === 1 ? `Added ${list[0].name} to the bill.` : `Added ${list.length} documents to the bill.`);
    });
  };

  async function save(input: BillDraft) {
    if (!bill || !editable) return;
    if (isNew) {
      const next = { ...bill, ...(input as Partial<BillDetail>) } as BillDetail;
      if (input.lines) {
        next.lines = input.lines.map((l) => ({ ...l, account_name: expense.find((a) => a.id === l.account_id)?.name || "" }));
        next.amount = next.items_amount = lineSum(next.lines);
      }
      setBill(next);
      setDirty(true);
      return;
    }
    try {
      setBill(openBill ? await updateBill(bill.id, input) : await updateBillDraft(bill.id, input));
      if (openBill) onChanged(`Updated bill ${bill.number || ""}.`);
    } catch (e: any) {
      onError(e.message);
    }
  }
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setApproveMenu(false);
    setMoreMenu(false);
    try {
      await fn();
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(null);
    }
  }
  const approve = (close: boolean, thenPay = false) =>
    run("Approving bill…", async () => {
      const id = isNew ? (await persist()).id : bill.id;
      const done = await approveBill(id);
      setBill(done);
      if (isNew && !close) onCreated?.(id);
      setSidebar(null);
      onChanged(`Bill ${done.number || ""} approved — awaiting payment.`);
      if (thenPay) setPayOpen(true);
      else if (close) onBack();
    });
  const sendForApproval = (close: boolean) =>
    run(approver ? `Sending to ${approver.name}…` : "Sending for approval…", async () => {
      const id = isNew ? (await persist()).id : bill.id;
      const next = await submitBillForApproval(id);
      setBill(next);
      if (isNew && !close) onCreated?.(id);
      onChanged(approver ? `Bill ${next.number || ""} sent to ${approver.name} for approval.` : `Bill ${next.number || ""} submitted for approval.`);
      if (close) onBack();
    });
  const backToReview = () =>
    run("Returning bill to review…", async () => {
      const next = await returnBillToReview(bill.id);
      setBill(next);
      onChanged(`Bill ${next.number || ""} returned to In Review.`);
    });
  const remove = () =>
    run("Deleting bill…", async () => {
      if (isNew) {
        setConfirmDelete(false);
        onBack();
        return;
      }
      if (openBill) await deleteBill(bill.id);
      else await deleteBillDraft(bill.id);
      onChanged(openBill ? `Bill ${bill.number || ""} deleted.` : "Draft bill deleted.");
      setConfirmDelete(false);
      onBack();
    });

  const lines = bill.lines;
  // A bill typed in by hand (Create Bill) is the sum of its lines; an uploaded one keeps its read Bill Amount.
  const setLines = (next: typeof lines) => {
    const clean = next.map((l) => ({ description: l.description, qty: Number(l.qty) || 0, price: Number(l.price) || 0, account_id: l.account_id }));
    return save(manual && !isNew ? { lines: clean, amount: lineSum(clean) } : { lines: clean });
  };
  const categorySelect = (value: number | null, onChange: (id: number) => void) => (
    <label className="kbx-cat">
      <span>Category</span>
      <div className="kbx-select">
        <span className="kbx-select-ic">
          <DSvgTag01 size={14} />
        </span>
        <select value={value ?? ""} disabled={!editable} onChange={(e) => onChange(Number(e.target.value))}>
          {expense.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <DSvgChevronDown size={14} />
      </div>
    </label>
  );

  // ------------------------------------------------------------------ top bar
  const top = (
    <header className={`kbx-top ${draft ? "wide" : ""}`}>
      <button type="button" className="kbx-back" onClick={onBack}>
        <DSvgArrowNarrowLeft size={18} />
        Back
      </button>
      {posted && !voided && (
        <div className="kbx-mode" role="radiogroup" aria-label="View or edit">
          <button type="button" role="radio" aria-checked={mode === "view"} className={mode === "view" ? "on" : ""} onClick={() => setMode("view")}>
            <DSvgEye size={16} />
            View
          </button>
          <button type="button" role="radio" aria-checked={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => setMode("edit")} disabled={!openBill}>
            <DSvgEdit02 size={16} />
            Edit
          </button>
        </div>
      )}
      <div className="kbx-actions">
        {draft && (
          <button type="button" className="kbx-cancel" onClick={onBack}>
            Cancel
          </button>
        )}
        {draft && (
          <div className="kbx-split" ref={approveRef}>
            <button
              type="button"
              className="main"
              disabled={!!blocked || !!busy}
              title={blocked}
              onClick={() => (requiresApprover ? sendForApproval(false) : approve(false))}
            >
              {requiresApprover ? "Send for Approval" : "Approve"}
            </button>
            <button type="button" className="caret" aria-label="More approval actions" aria-expanded={approveMenu} onClick={() => setApproveMenu((v) => !v)}>
              <DSvgChevronDown size={16} />
            </button>
            {approveMenu && (
              <div className="kbx-menu" role="menu">
                <button type="button" role="menuitem" disabled={!!blocked || !!busy} title={blocked} onClick={() => approve(true)}>
                  <DSvgCheck size={18} />
                  Approve and Close
                </button>
                <button type="button" role="menuitem" disabled={!!blocked || !!busy} title={blocked} onClick={() => approve(false, true)}>
                  <DSvgCurrencyDollar size={18} />
                  Mark as Paid…
                </button>
                {review && !requiresApprover && !isNew && (
                  <button type="button" role="menuitem" disabled={!!blocked || !!busy} onClick={() => sendForApproval(false)}>
                    <DSvgClockFastForward size={18} />
                    Send for Approval
                  </button>
                )}
                {pending && (
                  <button type="button" role="menuitem" onClick={backToReview}>
                    <DSvgEdit02 size={18} />
                    Return to Review
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {openBill && mode === "view" && (
          <div className="kbx-split pay" ref={approveRef}>
            <span className="kbx-tip-wrap">
              <button type="button" className="main" disabled aria-describedby="kbx-pay-tip">
                Pay
              </button>
              <span id="kbx-pay-tip" role="tooltip" className="kbx-tip">
                Choose a payment destination and a funding bank account before paying.
              </span>
            </span>
            <button type="button" className="caret" aria-label="More payment actions" aria-expanded={approveMenu} onClick={() => setApproveMenu((v) => !v)}>
              <DSvgChevronDown size={16} />
            </button>
            {approveMenu && (
              <div className="kbx-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setApproveMenu(false); setPayOpen(true); }}>
                  <DSvgCheck size={18} />
                  Mark as Paid…
                </button>
              </div>
            )}
          </div>
        )}
        {openBill && mode === "edit" && (
          <button type="button" className="kbx-green" onClick={() => setMode("view")}>
            Done
          </button>
        )}
        {(draft || openBill || bill.document_id) && (
          <div className="kbx-more-wrap" ref={moreRef}>
            <button type="button" aria-label="More Actions" className="kbx-more" onClick={() => setMoreMenu((v) => !v)}>
              <DSvgDotsVerticalSolid size={20} />
            </button>
            {moreMenu && (
              <div className="kbx-menu" role="menu">
                {bill.document_id && (
                  <a role="menuitem" href={`/api/vault/${bill.document_id}/file`} download={bill.document_name}>
                    <DSvgInvoicing size={18} />
                    Download
                  </a>
                )}
                {draft && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!isNew || !dirty || !!busy}
                    onClick={() => saveNew(false)}
                  >
                    <DSvgCheck size={18} />
                    Save
                  </button>
                )}
                {draft && (
                  <button type="button" role="menuitem" disabled={!!busy} onClick={() => (isNew ? saveNew(true) : (setMoreMenu(false), onBack()))}>
                    <DSvgInvoicing size={18} />
                    Save Draft &amp; Close
                  </button>
                )}
                {draft && (
                  <button type="button" role="menuitem" onClick={() => { setMoreMenu(false); setConfirmDelete(true); }}>
                    <DSvgTrash01 size={18} />
                    Delete…
                  </button>
                )}
                {openBill && (
                  <button type="button" role="menuitem" onClick={() => { setMoreMenu(false); setVoidOpen(true); }}>
                    <DSvgSlashCircle01 size={18} />
                    Void Bill…
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );

  const banner =
    bill.days_overdue > 0 && !voided && bill.status !== "paid" ? (
      <div className="kbx-banner">
        <DSvgAlertCircle size={20} />
        <b>Overdue</b>
        <span>
          {bill.days_overdue} {bill.days_overdue === 1 ? "day" : "days"} overdue
        </span>
      </div>
    ) : voided ? (
      <div className="kbx-banner void">
        <DSvgSlashCircle01 size={20} />
        <b>Voided</b>
        <span>{bill.void_date ? `on ${shortDate(bill.void_date)}` : ""}</span>
      </div>
    ) : bill.status === "paid" ? (
      <div className="kbx-banner paid">
        <DSvgCheck size={20} />
        <b>Paid</b>
        <span>{bill.paid_date ? `on ${shortDate(bill.paid_date)}` : ""}</span>
      </div>
    ) : null;

  // ------------------------------------------------------------------ the editable form (review, or Edit)
  const form = (
    <div className="kbx-form">
      {banner}
      <section className="kbx-sheet">
        <div className="kbx-sheet-head">
          <span className="kbx-title">
            {draft ? <DSvgCreditCardAngle size={24} /> : <DSvgMoneyMove size={24} />}
            {draft ? "New Bill" : `Bill ${bill.number}`}
          </span>
          <div className="kbx-approver-wrap" ref={approverRef}>
            <button
              type="button"
              className={`kbx-approver ${approverOpen ? "open" : ""}`}
              aria-label={`Approver: ${approver ? approver.name : "No approver"}`}
              aria-expanded={approverOpen}
              disabled={!draft || !!busy}
              onClick={() => setApproverOpen((v) => !v)}
            >
              {approver ? (
                <span className="kbx-av" style={{ background: avatar(approver.name) }}>
                  {letter(approver.name)}
                </span>
              ) : (
                <span className="kbx-av none" />
              )}
              <span className="kbx-approver-text">
                <small>Approver</small>
                <b>{approver ? `${approver.name}${approver.id === currentUserId ? " (You)" : ""}` : "No approver"}</b>
              </span>
              <DSvgChevronDown size={16} />
            </button>
            {approverOpen && (
              <PersonPicker
                team={team}
                currentUserId={currentUserId}
                selected={approver?.id ?? null}
                noneLabel="No approver"
                onPick={pickApprover}
              />
            )}
          </div>
        </div>
        <div className="kbx-card kbx-head-card">
          {isNew ? (
            <div className="kbx-vendor-wrap" ref={vendorRef}>
              {bill.vendor ? (
                <button type="button" className="kbx-vendor kbx-vendor-pick" aria-label={`Vendor: ${bill.vendor}`} onClick={() => setVendorOpen((v) => !v)}>
                  <span className="kbx-vendor-row">
                    <span className="kbx-av sq" style={{ background: "#96895a" }}>
                      {letter(bill.vendor)}
                    </span>
                    <span className="kbx-vendor-text">
                      <b title={bill.vendor}>{bill.vendor}</b>
                      {bill.vendor_email && <span>{bill.vendor_email}</span>}
                    </span>
                  </span>
                </button>
              ) : (
                <div className="kbx-vendor kbx-payto">
                  <span className="kbx-payto-title">
                    <DSvgBuilding07 size={20} />
                    Pay To
                  </span>
                  <button type="button" className="kbx-payto-add" aria-expanded={vendorOpen} onClick={() => setVendorOpen((v) => !v)}>
                    <DSvgPlus size={16} />
                    Add Vendor Info
                  </button>
                </div>
              )}
              {vendorOpen && (
                <div className="kbx-vendor-pop" role="dialog" aria-label="Choose a vendor">
                  <label className="kbx-vendor-search">
                    <DSvgSearchSm size={16} />
                    <input autoFocus placeholder="Lookup vendor…" value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)} />
                  </label>
                  <div className="kbx-vendor-list" role="listbox">
                    {parties
                      .filter((p) => !vendorQuery.trim() || p.name.toLowerCase().includes(vendorQuery.trim().toLowerCase()))
                      .map((p) => (
                        <button key={p.id} type="button" role="option" aria-selected={bill.vendor === p.name} onClick={() => pickVendor(p.name, p.email || "", null)}>
                          <span className="kbx-av" style={{ background: avatar(p.name) }}>
                            {letter(p.name)}
                          </span>
                          <span>{p.name}</span>
                        </button>
                      ))}
                  </div>
                  <button
                    type="button"
                    className="kbx-vendor-new"
                    onClick={() => {
                      setVendorOpen(false);
                      setAddVendorName(vendorQuery.trim());
                    }}
                  >
                    <i>
                      <DSvgPlus size={14} />
                    </i>
                    Add New Vendor
                  </button>
                </div>
              )}
            </div>
          ) : (
          <div className={`kbx-vendor ${bill.vendor_new ? "new" : ""}`}>
            <div className="kbx-vendor-row">
              <span className="kbx-av sq" style={{ background: "#96895a" }}>
                {letter(bill.vendor)}
              </span>
              <div className="kbx-vendor-text">
                <b title={bill.vendor}>{bill.vendor}</b>
                {bill.vendor_email && <span>{bill.vendor_email}</span>}
              </div>
              {bill.vendor_new && (
                <span className="kbx-new">
                  <DSvgDetectedInputStars size={12} />
                  NEW
                </span>
              )}
            </div>
            {bill.vendor_new && review && (
              <button type="button" className="kbx-complete" onClick={() => setProfile(true)}>
                Complete Vendor Profile
              </button>
            )}
          </div>
          )}
          <div className="kbx-fields">
            <label>
              <span>Invoice Number</span>
              <div className="kbx-input">
                <input defaultValue={bill.number} placeholder="#000000" disabled={!editable} onBlur={(e) => e.target.value !== bill.number && save({ number: e.target.value })} />
                <Read on={read("number")} />
              </div>
            </label>
            <label>
              <span>Reference Number</span>
              <div className="kbx-input">
                <input defaultValue={bill.reference} placeholder="e.g. PO #1234" disabled={!editable} onBlur={(e) => e.target.value !== bill.reference && save({ reference: e.target.value })} />
              </div>
            </label>
            <div className="kbx-dates">
              <label>
                <span>Invoice Date</span>
                <div className="kbx-input date">
                  <span className="kbx-date-text">{shortDate(bill.bill_date)}</span>
                  <DSvgCalendar size={18} />
                  <input type="date" aria-label="Invoice Date" value={bill.bill_date} disabled={!editable} onChange={(e) => e.target.value && save({ bill_date: e.target.value })} />
                </div>
              </label>
              <label>
                <span>Due Date</span>
                <div className="kbx-input date">
                  <span className="kbx-date-text">{shortDate(bill.due_date)}</span>
                  <DSvgCalendar size={18} />
                  <input type="date" aria-label="Due Date" value={bill.due_date} disabled={!editable} onChange={(e) => e.target.value && save({ due_date: e.target.value })} />
                </div>
              </label>
            </div>
          </div>
        </div>
        <div className="kbx-card">
          <label className="kbx-memo">
            <span>Memo</span>
            <input defaultValue={bill.memo} disabled={!editable} onBlur={(e) => e.target.value !== bill.memo && save({ memo: e.target.value })} />
          </label>
        </div>
        <div className="kbx-card kbx-items">
          {lines.length > 1 && !manual && (
            <div className="kbx-seg" role="radiogroup" aria-label="Items view">
              <button type="button" role="radio" aria-checked={!split} className={!split ? "on" : ""} onClick={() => setSplit(false)}>
                Basic
              </button>
              <button type="button" role="radio" aria-checked={split} className={split ? "on" : ""} onClick={() => setSplit(true)}>
                Split {lines.length} Items
              </button>
            </div>
          )}
          <div className="kbx-items-head">
            <span>Item</span>
            <span>Qty</span>
            <span>Price</span>
            <span>Total</span>
          </div>
          {!manual && (!split || lines.length <= 1) ? (
            <div className="kbx-line">
              <span className="kbx-n">1</span>
              <input
                className="kbx-desc"
                defaultValue={lines.length > 1 ? `${bill.vendor} - ${bill.number}` : lines[0]?.description || ""}
                readOnly={lines.length > 1 || !editable}
                onBlur={(e) => editable && lines.length <= 1 && e.target.value !== (lines[0]?.description || "") && setLines([{ ...lines[0], description: e.target.value }])}
              />
              <input className="kbx-num" value={1} readOnly />
              <input className="kbx-num" value={bill.items_amount.toFixed(2)} readOnly />
              <b>{money(bill.items_amount)}</b>
              {categorySelect(lines[0]?.account_id ?? null, (id) => setLines(lines.map((l) => ({ ...l, account_id: id }))))}
            </div>
          ) : (
            lines.map((l, i) => (
              <div className="kbx-line" key={i}>
                <span className="kbx-n">{i + 1}</span>
                <input className="kbx-desc" defaultValue={l.description} disabled={!editable} onBlur={(e) => e.target.value !== l.description && setLines(lines.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))} />
                <input className="kbx-num" defaultValue={l.qty} disabled={!editable} onBlur={(e) => Number(e.target.value) !== l.qty && setLines(lines.map((x, k) => (k === i ? { ...x, qty: Number(e.target.value) } : x)))} />
                <input className="kbx-num" defaultValue={l.price.toFixed(2)} disabled={!editable} onBlur={(e) => Number(e.target.value) !== l.price && setLines(lines.map((x, k) => (k === i ? { ...x, price: Number(e.target.value) } : x)))} />
                <b>{money(l.qty * l.price)}</b>
                {categorySelect(l.account_id, (id) => setLines(lines.map((x, k) => (k === i ? { ...x, account_id: id } : x))))}
                {editable && lines.length > 1 && (
                  <button type="button" className="kbx-remove" aria-label="Remove Item" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                    <DSvgTrash01 size={16} />
                  </button>
                )}
              </div>
            ))
          )}
          {editable && (
            <button
              type="button"
              className="kbx-add"
              onClick={() => {
                setSplit(true);
                setLines([...lines, { description: "", qty: 1, price: 0, account_id: lines[0]?.account_id ?? null, account_name: "" }]);
              }}
            >
              <DSvgPlus size={14} />
              Add Line Item
            </button>
          )}
          {manual ? (
            <div className="kbx-bill-total">
              <small>Bill Total</small>
              <b>{money(bill.items_amount)}</b>
            </div>
          ) : (
          <div className="kbx-totals">
            <label>
              <span>Bill Amount</span>
              <div className="kbx-input money">
                <i>RM</i>
                <input defaultValue={bill.amount.toFixed(2)} disabled={!editable} onBlur={(e) => Number(e.target.value) !== bill.amount && save({ amount: Number(e.target.value) })} />
                <Read on={read("total")} />
              </div>
            </label>
            <div>
              <span>Items Amount</span>
              <b>{money(bill.items_amount)}</b>
            </div>
          </div>
          )}
        </div>
      </section>
    </div>
  );

  // ------------------------------------------------------------------ the approved bill's View
  const jl = bill.journal_lines;
  const view = (
    <div className="kbx-form">
      {banner}
      <section className="kbx-sheet view">
        <div className="kbx-hero">
          <div className="kbx-hero-vendor">
            <span className="kbx-av hero" style={{ background: "#7597e8" }}>
              {letter(bill.vendor)}
            </span>
            <b>{bill.vendor}</b>
          </div>
          <div className="kbx-hero-date">
            <b>{longDate(bill.bill_date)}</b>
            <span>
              Invoice&nbsp;&nbsp;<b>#{bill.number}</b>
            </span>
          </div>
        </div>
        <div className="kbx-card kbx-summary">
          <div>
            <div className="kbx-amount">{money(bill.amount)}</div>
            <div className="kbx-due">
              <DSvgClock size={16} />
              Due {longDate(bill.due_date)}
            </div>
          </div>
          <div className="kbx-summary-vendor">
            <span className="kbx-av" style={{ background: "#7597e8" }}>
              {letter(bill.vendor)}
            </span>
            {bill.vendor}
          </div>
        </div>
        <div className="kbx-card kbx-details">
          <div className="kbx-details-head">
            <b>Bill Details</b>
            <div className="kbx-viewas">
              <span>View as</span>
              <div className="kbx-viewas-seg">
                {(
                  [
                    ["basic", "Show basic line item view", DSvgRowsSingle],
                    ["detailed", "Show detailed line item view", DSvgRows03],
                    ["journal", "Show journal line item view", DSvgTable],
                  ] as const
                ).map(([k, label, I]) => (
                  <button key={k} type="button" aria-label={label} aria-pressed={viewAs === k} className={viewAs === k ? "on" : ""} onClick={() => setViewAs(k)}>
                    <I size={18} />
                  </button>
                ))}
              </div>
            </div>
          </div>
          {viewAs === "journal" ? (
            <>
              <div className="kbx-dt-head journal">
                <span>Item</span>
                <span>Debit</span>
                <span>Credit</span>
              </div>
              {jl.map((j, i) => (
                <div key={i} className="kbx-dt-row journal">
                  <div className="kbx-dt-main">
                    <span className="kbx-n">{i + 1}</span>
                    <b>{j.debit > 0 ? lines.find((l) => l.account_id === j.account_id)?.description || j.account_name : "Accounts Payable"}</b>
                    <span className={j.debit ? "strong" : "muted"}>{money(j.debit)}</span>
                    <span className={j.credit ? "strong" : "muted"}>{money(j.credit)}</span>
                  </div>
                  <div className="kbx-dt-dims indent">
                    <span>
                      <DSvgTag01 size={14} />
                      {j.account_name}
                    </span>
                    <span className="muted">
                      <DSvgBuilding02 size={14} />
                      Department
                    </span>
                    <span className="muted">
                      <DSvgMarkerPin02 size={14} />
                      Location
                    </span>
                  </div>
                </div>
              ))}
              <div className="kbx-dt-jtotal">
                <span className={Math.abs(jl.reduce((t, j) => t + j.debit - j.credit, 0)) < 0.005 ? "ok" : "off"}>
                  <DSvgCheck size={14} />
                  {money(Math.round(jl.reduce((t, j) => t + j.debit - j.credit, 0) * 100) / 100)}
                </span>
                <span>
                  <small>Debit</small>
                  {money(jl.reduce((t, j) => t + j.debit, 0))}
                </span>
                <span>
                  <small>Credit</small>
                  {money(jl.reduce((t, j) => t + j.credit, 0))}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="kbx-dt-head">
                <span>Item</span>
                <span>Qty</span>
                <span>Price</span>
                <span>Total</span>
              </div>
              {lines.map((l, i) => (
                <div key={i} className="kbx-dt-row">
                  <div className="kbx-dt-main">
                    <b>{l.description || "Line item"}</b>
                    <span className="muted">{l.qty}</span>
                    <span className="muted">{money(l.price)}</span>
                    <span className="strong">{money(l.qty * l.price)}</span>
                  </div>
                  {viewAs === "detailed" && (
                    <div className="kbx-dt-dims">
                      <span>
                        <DSvgInvoicing size={14} />
                        {l.account_name || "Category"}
                      </span>
                    </div>
                  )}
                </div>
              ))}
              <div className="kbx-dt-total">
                <span>Total</span>
                <b>{money(bill.amount)}</b>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );

  // ------------------------------------------------------------------ sidebar
  const maxBar = Math.max(1, ...bill.vendor_series.map((p) => p.amount));
  // Kira' axis: five steps from $0 to a round top
  const step = (() => {
    const raw = maxBar / 5;
    const mag = 10 ** Math.floor(Math.log10(raw));
    return ([1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) || raw);
  })();
  const chartTop = step * 5;
  const ticks = [0, 1, 2, 3, 4, 5].map((k) => k * step);
  const axisMoney = (v: number) => (v >= 10000 ? `RM ${Math.round(v / 1000)}K` : `RM ${v.toLocaleString("en-US")}`);
  const sidePanel = (
    <aside className="kbx-side">
      <div className="kbx-side-head">
        {(
          [
            ["payment", "Payment Details", DSvgMoneyMove],
            ["vendor", "Vendor", DSvgInvoicing],
            ["comments", "Comments", DSvgMessageSquare02],
            ["activity", "Activity", DSvgClockFastForward],
          ] as const
        ).map(([k, label, I]) => (
          <button key={k} type="button" aria-label={label} className={`kbx-side-tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            <I size={24} />
          </button>
        ))}
        <button type="button" aria-label="Collapse sidebar" className="kbx-side-collapse" onClick={() => setSidebar(false)}>
          <DSvgMinimize01 size={16} />
        </button>
      </div>
      <div className="kbx-side-body">
        {tab === "payment" && (
          <>
            {posted && (
              <button type="button" className="kbx-side-card kbx-side-vendor" onClick={() => onOpenVendor?.(bill.party_id)}>
                <span className="kbx-av" style={{ background: "#7597e8" }}>
                  {letter(bill.vendor)}
                </span>
                {bill.vendor}
              </button>
            )}
            <div className="kbx-side-card">
              <h3>
                <DSvgCurrencyDollar size={18} />
                Pay With
              </h3>
              {posted && !voided && bill.status !== "paid" && (
                <div className="kbx-warn">
                  <DSvgAlertTriangleSolid size={16} />
                  <span>Add a funding bank account before paying.</span>
                </div>
              )}
              <button type="button" className="kbx-bank" onClick={() => setConnOpen(true)}>
                <DSvgBank size={20} />
                <span>Add New Bank Account</span>
                <i>
                  <DSvgPlus size={14} />
                </i>
              </button>
              {draft && <p className="kbx-side-text">Approve now and record the payment with Mark as Paid… once you&rsquo;ve paid it.</p>}
              <div className="kbx-sum-row">
                <span>Bill Amount</span>
                <span>{money(bill.amount)}</span>
              </div>
              <div className="kbx-sum-row total">
                <span>Total</span>
                <span>{money(bill.amount)}</span>
              </div>
            </div>
            <div className="kbx-side-card">
              <h3>
                <DSvgCalendar size={18} />
                Delivery
              </h3>
              <div className="kbx-deliv">
                <div className="top">
                  <span>{bill.status === "paid" ? "Paid" : "Estimated Delivery"}</span>
                  <span>{bill.status === "paid" && bill.paid_date ? longDate(bill.paid_date) : "TBD"}</span>
                </div>
                <div className="bottom">
                  <span>Due Date</span>
                  <span>{longDate(bill.due_date)}</span>
                </div>
              </div>
            </div>
          </>
        )}
        {tab === "vendor" && (
          <>
            <button type="button" className="kbx-side-card kbx-side-vendor big" onClick={() => onOpenVendor?.(bill.party_id)}>
              <span className="kbx-av hero sm" style={{ background: "#7597e8" }}>
                {letter(bill.vendor)}
              </span>
              <span>{bill.vendor}</span>
              <i>
                <DSvgChevronRight size={14} />
              </i>
            </button>
            <div className="kbx-side-card">
              <div className="kbx-chart-head">
                <div>
                  <b>{bill.vendor}</b>
                  <small>{bill.vendor_month_label}</small>
                </div>
                <b>{money(bill.vendor_month_total)}</b>
              </div>
              <div className="kbx-chart-wrap" role="img" aria-label={`${bill.vendor} bills by month`}>
                <div className="kbx-axis">
                  {ticks.slice().reverse().map((t) => (
                    <span key={t}>{axisMoney(t)}</span>
                  ))}
                </div>
                <div className="kbx-chart">
                  {ticks.map((t) => (
                    <i key={t} className="kbx-grid" style={{ bottom: `${(t / chartTop) * 100}%` }} />
                  ))}
                  {bill.vendor_series.map((p, i) => (
                    <div key={p.label} className="kbx-bar-col" title={`${p.label}: ${money(p.amount)}`}>
                      <div className={`kbx-bar ${i === bill.vendor_series.length - 1 ? "now" : ""}`} style={{ height: `${(p.amount / chartTop) * 100}%` }} />
                      <span>
                        {i === 0 || p.label.startsWith("Jan") ? (
                          <>
                            {p.label.slice(0, 3).toUpperCase()}
                            <br />
                            &rsquo;{p.label.slice(-2)}
                          </>
                        ) : i % 2 === 0 ? (
                          p.label.slice(0, 3).toUpperCase()
                        ) : (
                          ""
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="kbx-side-card">
              <h3>Recent Bills</h3>
              {bill.vendor_recent.length ? (
                bill.vendor_recent.map((r) => (
                  <button key={r.id} type="button" className="kbx-recent" onClick={() => onOpenBill?.(r.id)}>
                    <span>{monthDay(r.date)}</span>
                    <span className="kbx-av" style={{ background: "#7597e8" }}>
                      {letter(bill.vendor)}
                    </span>
                    <b>{bill.vendor}</b>
                    <span>{money(r.amount)}</span>
                    <DSvgChevronRight size={14} />
                  </button>
                ))
              ) : (
                <div className="kbx-none">No other bills from this vendor.</div>
              )}
            </div>
          </>
        )}
        {tab === "comments" && (
isNew ? (
            <div className="kbx-side-card">
              <div className="kbx-none">Save the bill to comment on it.</div>
            </div>
          ) : (
            <BillComments bill={bill} team={team} currentUserId={currentUserId} onBill={setBill} onError={onError} onAttach={addDocuments} />
          )
        )}
        {tab === "activity" && (
          <div className="kbx-side-card">
            <h3>Activity Log</h3>
            <div className="kbx-log">
              {[...bill.activity].reverse().map((a, i) => (
                <div key={i} className="kbx-log-row">
                  <span className="kbx-av" style={{ background: avatar(a.by) }}>
                    {letter(a.by)}
                  </span>
                  <div>
                    <div>
                      <b>{a.by}</b> <small>{ago(a.at)}</small>
                    </div>
                    <div>{a.text}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
  const rail = (
    <aside className="kbx-rail" aria-label="Sidebar">
      <button type="button" aria-label="Expand sidebar" onClick={() => setSidebar(true)}>
        <DSvgMaximize01 size={20} />
      </button>
      {(
        [
          ["payment", "Payment Details", DSvgMoneyMove],
          ["vendor", "Vendor", DSvgInvoicing],
          ["comments", "Comments", DSvgMessageSquare02],
          ["activity", "Activity", DSvgClockFastForward],
        ] as const
      ).map(([k, label, I]) => (
        <button key={k} type="button" aria-label={label} onClick={() => { setTab(k); setSidebar(true); }}>
          <I size={24} />
        </button>
      ))}
    </aside>
  );

  // ------------------------------------------------------------------ the document (bills in review)
  // Pages are shown as images (Kira shows its page renderings), never the raw PDF.
  const docs = bill.documents.length ? bill.documents : bill.document_id ? [{ id: bill.document_id, name: bill.document_name, pages: bill.document_pages }] : [];
  const current = docs.length ? docs[Math.min(docIdx, docs.length - 1)] : null;
  const pagesOf = (d: { id: number; pages: number }) => Array.from({ length: Math.max(1, d.pages || 0) }, (_, i) => `/api/vault/${d.id}/page/${i + 1}`);
  const pages = current ? pagesOf(current) : [];
  const thumbs = (small: boolean) => (
    <>
      {docs.map((d, i) => (
        <div key={d.id} className={`kbx-thumb-wrap ${small ? "small" : ""} ${d.id === current?.id ? "on" : ""}`}>
          <button
            type="button"
            className={`kbx-thumb ${small ? "small" : ""}`}
            aria-label={`Document ${i + 1}, ${Math.max(1, d.pages)} page${d.pages > 1 ? "s" : ""}`}
            onClick={() => {
              setDocIdx(i);
              setSidebar(false);
              setDocOpen(true);
            }}
          >
            <img src={pagesOf(d)[0]} alt="" />
          </button>
          <button type="button" aria-label="Document actions" aria-expanded={docMenu === d.id} className="kbx-thumb-more" onClick={() => setDocMenu(docMenu === d.id ? null : d.id)}>
            <DSvgDotsVerticalSolid size={14} />
          </button>
          {docMenu === d.id && (
            <div className="kbx-thumb-menu" role="menu">
              <a role="menuitem" href={`/api/vault/${d.id}/file`} download={d.name} onClick={() => setDocMenu(null)}>
                <DSvgDownload01 size={14} />
                Download
              </a>
            </div>
          )}
        </div>
      ))}
      <button type="button" aria-label="Add document" className="kbx-add-doc" disabled={!!busy} onClick={() => addDocRef.current?.click()}>
        <DSvgPlus size={20} />
      </button>
      <input
        ref={addDocRef}
        type="file"
        hidden
        multiple
        accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
        onChange={(e) => {
          addDocuments(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
  const docView = current ? (
    sideOpen || narrow || !docOpen ? (
      <div className="kbx-doc-thumbs">{thumbs(false)}</div>
    ) : (
      <div className="kbx-doc">
        <div className="kbx-zoom">
          <button type="button" aria-label="Zoom in document" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}>
            <DSvgPlus size={18} />
          </button>
          <button type="button" aria-label="Reset document zoom" onClick={() => setZoom(1)}>
            <DSvgExpand05 size={16} />
          </button>
          <button type="button" aria-label="Zoom out document" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}>
            <DSvgMinus size={18} />
          </button>
        </div>
        <div className="kbx-doc-pages">{thumbs(true)}</div>
        <div className="kbx-doc-frame">
          <button type="button" aria-label="Collapse document" className="kbx-doc-collapse" onClick={() => setDocOpen(false)}>
            <DSvgMinimize01 size={16} />
          </button>
          <div className="kbx-doc-scale" style={{ width: `${zoom * 100}%` }}>
            {pages.map((src, i) => (
              <img key={src} src={src} alt={`${current.name} page ${i + 1}`} />
            ))}
          </div>
        </div>
      </div>
    )
  ) : null;

  const body = editing ? form : view;
  return (
    <div className="kbx-page">
      {busy && <RingLogo position="AbsoluteCenter" delay="PageLoad" statusText={busy} />}
      {top}
      <div className={`kbx-stage ${draft && current ? (sideOpen || narrow || !docOpen ? "doc-thumbs" : "doc") : "plain"} ${sideOpen ? "side" : "rail"}`}>
        {draft && docView}
        <main className="kbx-main">{body}</main>
        {sideOpen ? sidePanel : rail}
      </div>
      {overlayOpen && (
        <>
          <div className="kbx-side-backdrop" aria-hidden="true" onClick={() => setSidebar(false)} />
          <div className="kbx-side-overlay">{sidePanel}</div>
        </>
      )}
      {addVendorName !== null && (
        <VendorProfile
          bill={{ ...bill, vendor: addVendorName, vendor_email: "" }}
          title="Add New Vendor"
          onClose={() => setAddVendorName(null)}
          onSave={(name, kind, email) => {
            setAddVendorName(null);
            pickVendor(name.trim(), email.trim(), { kind, email: email.trim() });
          }}
        />
      )}

      {profile && (
        <VendorProfile
          bill={bill}
          onClose={() => setProfile(false)}
          onSave={async (name, kind, email) => {
            try {
              setBill(await completeBillVendor(bill.id, name, kind, email));
              setProfile(false);
              onChanged("Vendor profile completed.");
            } catch (e: any) {
              onError(e.message);
            }
          }}
        />
      )}
      {payOpen && (
        <PayDialog
          bill={bill}
          cashAccounts={cashAccounts}
          busy={!!busy}
          onClose={() => setPayOpen(false)}
          onPay={(input) =>
            run("Recording payment…", async () => {
              await payBill(bill.id, input);
              setPayOpen(false);
              setBill(await getBill(bill.id));
              onChanged(`Marked bill ${bill.number || ""} as paid.`);
            })
          }
        />
      )}
      {connOpen && (
        <AddConnectionDialog
          onClose={() => setConnOpen(false)}
          onNewConnection={() => {
            setConnOpen(false);
            onOpenConnections?.();
          }}
        />
      )}
      {voidOpen && (
        <VoidDialog
          bill={bill}
          busy={!!busy}
          onClose={() => setVoidOpen(false)}
          onVoid={(date, memo) =>
            run("Voiding bill…", async () => {
              setBill(await voidBill(bill.id, date, memo));
              setVoidOpen(false);
              onChanged(`Voided bill ${bill.number || ""}.`);
            })
          }
        />
      )}
      <AlertModal
        open={confirmDelete}
        title={`Delete ${draft ? "this draft bill" : `Bill ${bill.number}`}?`}
        confirmLabel="Delete"
        confirmVariant="error"
        loading={!!busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      >
        <p className="text-xs text-[#5b6d99]">This removes the bill. Its document stays in the Vault.</p>
      </AlertModal>
    </div>
  );
}

type Person = { id: number; name: string; email?: string };

/** Kira' team picker: "Find a team member…", an optional "No approver" row, then everyone ("(You)" + email). */
function PersonPicker({
  team,
  currentUserId,
  selected,
  noneLabel,
  onPick,
  className = "",
}: {
  team: Person[];
  currentUserId?: number;
  selected: number | null;
  noneLabel?: string;
  onPick: (id: number | null) => void;
  className?: string;
}) {
  const [q, setQ] = useState("");
  const shown = team.filter((p) => !q.trim() || `${p.name} ${p.email || ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className={`kbx-picker ${className}`} role="dialog" aria-label="Choose a team member">
      <label className="kbx-picker-search">
        <DSvgSearchSm size={16} />
        <input autoFocus placeholder="Find a team member…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="kbx-picker-list" role="listbox">
        {noneLabel && !q.trim() && (
          <button type="button" role="option" aria-selected={selected === null} className={selected === null ? "on" : ""} onClick={() => onPick(null)}>
            <span className="kbx-av none" />
            <span className="kbx-picker-name">{noneLabel}</span>
          </button>
        )}
        {shown.map((p) => (
          <button key={p.id} type="button" role="option" aria-selected={selected === p.id} className={selected === p.id ? "on" : ""} onClick={() => onPick(p.id)}>
            <span className="kbx-av" style={{ background: avatar(p.name) }}>
              {letter(p.name)}
            </span>
            <span className="kbx-picker-name">
              <span>
                {p.name}
                {p.id === currentUserId && <em> (You)</em>}
              </span>
              {p.email && <small>{p.email}</small>}
            </span>
          </button>
        ))}
        {shown.length === 0 && <div className="kbx-picker-empty">No team members found</div>}
      </div>
    </div>
  );
}

/** Kira' Comments tab: full comment threads with attachments, @mentions, reactions, Resolve, and "Assign to". */
function BillComments({
  bill,
  onError,
}: {
  bill: BillDetail;
  team?: Person[];
  currentUserId?: number;
  onBill?: (b: BillDetail) => void;
  onError: (m: string) => void;
  onAttach?: (files: FileList | null) => void;
}) {
  const legacy = bill.activity.filter((a) => a.kind === "comment");
  const label = `Bill ${bill.number || `#${bill.id}`}${bill.vendor ? ` · ${bill.vendor}` : ""}`;
  return (
    <div className="kbx-side-card kbx-comments">
      {legacy.length > 0 && (
        <div className="kbx-log">
          {legacy.map((c, i) => (
            <div key={i} className="kbx-log-row">
              <span className="kbx-av" style={{ background: avatar(c.by) }}>
                {letter(c.by)}
              </span>
              <div>
                <div>
                  <b>{c.by}</b> <small>{ago(c.at)}</small>
                </div>
                <div>{c.text}</div>
                {c.assignee && <small className="kbx-assigned">Assigned to {c.assignee}</small>}
              </div>
            </div>
          ))}
        </div>
      )}
      <ThreadPanel kind="bill" objectId={String(bill.id)} objectName={label} link={`/@${WORKSPACE_SLUG}/bill/${bill.id}`} onError={onError} />
    </div>
  );
}

function PayDialog({
  bill,
  cashAccounts,
  busy,
  onClose,
  onPay,
}: {
  bill: BillDetail;
  cashAccounts: any[];
  busy: boolean;
  onClose: () => void;
  onPay: (input: { paid_date: string | null; source_account_id: number | null; reference: string; memo: string }) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(bill.bill_date > today ? bill.bill_date : today);
  const [acct, setAcct] = useState(cashAccounts[0] ? String(cashAccounts[0].id) : "");
  const [ref, setRef] = useState("");
  const [memo, setMemo] = useState("");
  return (
    <div className="kid-overlay" role="presentation" onClick={() => !busy && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Mark as Paid"
        className="kid-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onPay({ paid_date: date || null, source_account_id: acct ? Number(acct) : null, reference: ref, memo });
        }}
      >
        <div className="kid-head">
          <DSvgCheck size={22} />
          <span>Mark as Paid</span>
        </div>
        <div className="kid-card">
          <label className="kid-field">
            <span>Payment Date</span>
            <input type="date" required min={bill.bill_date} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="kid-field">
            <span>Pay From Category</span>
            <select value={acct} onChange={(e) => setAcct(e.target.value)}>
              {cashAccounts.length === 0 && <option value="">Default bank account</option>}
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="kid-field">
            <span>
              Reference No. <em>(Optional)</em>
            </span>
            <input placeholder="e.g. Check #1234" value={ref} onChange={(e) => setRef(e.target.value)} />
          </label>
          <label className="kid-field">
            <span>
              Internal Memo <em>(Optional)</em>
            </span>
            <textarea rows={3} placeholder="Add a note…" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </label>
        </div>
        <div className="kid-note">
          <DSvgAlertCircle size={18} />
          <span>
            By selecting “Mark as Paid” you are confirming that this bill was paid outside of Kira. This action cannot be undone.
          </span>
        </div>
        <div className="kid-foot">
          <button type="button" className="kid-cancel" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="kid-confirm paid" disabled={busy || !date}>
            Mark as Paid
          </button>
        </div>
      </form>
    </div>
  );
}

function VoidDialog({ bill, busy, onClose, onVoid }: { bill: BillDetail; busy: boolean; onClose: () => void; onVoid: (date: string, memo: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState("");
  const none = bill.bill_date > today;
  return (
    <div className="kid-overlay" role="presentation" onClick={() => !busy && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Void Bill"
        className="kid-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onVoid(date, memo);
        }}
      >
        <div className="kid-head">
          <DSvgSlashCircle01 size={22} />
          <span>Void Bill</span>
        </div>
        <div className="kid-card">
          <label className={`kid-field ${none ? "invalid" : ""}`}>
            <span>Void Date</span>
            <span className="kid-date-wrap">
              <input type="date" min={bill.bill_date} max={today} disabled={none} value={date} onChange={(e) => setDate(e.target.value)} />
              {date === today && <span className="kid-today">TODAY</span>}
            </span>
          </label>
          {none && <div className="kid-error">No eligible void dates are available.</div>}
          <label className="kid-field">
            <span>
              Internal Memo <em>(Optional)</em>
            </span>
            <textarea rows={3} placeholder="Add a note…" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </label>
        </div>
        <div className="kid-note">
          <DSvgAlertCircle size={18} />
          <span>
            By selecting “Void Bill” you are canceling this bill and confirming that it should no longer be paid. This action cannot be undone.
          </span>
        </div>
        <div className="kid-foot">
          <button type="button" className="kid-cancel" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="kid-confirm void" disabled={busy || none || !date}>
            Void Bill
          </button>
        </div>
      </form>
    </div>
  );
}

/** Kira' Complete Vendor Profile, without its Payments tab: Kira pays nothing itself. */
function VendorProfile({
  bill,
  title = "Complete Vendor Profile",
  onClose,
  onSave,
}: {
  bill: BillDetail;
  title?: string;
  onClose: () => void;
  onSave: (name: string, kind: "business" | "individual", email: string) => void;
}) {
  const [name, setName] = useState(bill.vendor === "Unknown Vendor" ? "" : bill.vendor);
  const [kind, setKind] = useState<"business" | "individual">("business");
  const [email, setEmail] = useState(bill.vendor_email);
  return (
    <div className="kbp-modal" role="dialog" aria-label={title}>
      <div className="kbp-modal-card">
        <header>
          <DSvgMoneyMove size={26} /> <h2>{title}</h2>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(name, kind, email);
          }}
        >
          <h3>Vendor Identity</h3>
          <div className="kbp-modal-row">
            <label>
              <span>
                Business Name <em>*</em>
              </span>
              <input value={name} required onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span>
                Type <em>*</em>
              </span>
              <select value={kind} onChange={(e) => setKind(e.target.value as "business" | "individual")}>
                <option value="business">Business</option>
                <option value="individual">Individual</option>
              </select>
            </label>
          </div>
          <h3>Contact</h3>
          <label>
            <span>Primary Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <footer>
            <button type="button" className="kbp-cancel" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="kbp-save">
              Save
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
