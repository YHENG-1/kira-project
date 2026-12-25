import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Building02,
  Calendar,
  CheckCircle,
  Clock,
  Dataflow04,
  Home02,
  MarkerPin01,
  Paperclip,
  Plus,
  Send01,
  XClose,
} from "@untitled-ui/icons-react";
import { ApiError, fmtCurrency } from "../api";
import { SkeletonListRows, SkeletonPageCard } from "../components/Skeleton";
import {
  DSvgArrowRight,
  DSvgBank,
  DSvgBookEdit,
  DSvgCalendarPlus01,
  DSvgClock,
  DSvgCoinsHand,
  DSvgCoinsHand02,
  DSvgCopy03,
  DSvgDotpoints01,
  DSvgDownload01,
  DSvgEdit02,
  DSvgEdit05,
  DSvgEye,
  DSvgFlag01,
  DSvgLightbulb05,
  DSvgLock01,
  DSvgMessageSquare02,
  DSvgMinimize01,
  DSvgPlus,
  DSvgReverseLeft,
  DSvgSwitchHorizontal01,
  DSvgTrash01,
} from "../components/KiraPageIcons";
import { ConfirmDialog, GROUP, Picker, TypeIcon, csvCell, glyphFor, groupOf, type CategoryAccount, type PickOption } from "./CategoriesView";
import { dimensionOptions, useDimensions, type Dimension, type DimensionKind } from "./DimensionsView";
import "../categories.css";
import {
  addJournalComment,
  copyJournalEntry,
  createJournalEntry,
  deleteJournalEntry,
  getJournalEntry,
  listJournalComments,
  listParties,
  replaceJournalEntry,
} from "../graphql/books";
import { uploadToVault } from "../graphql/statements";

type Kind = "journal" | "pay_in" | "pay_out" | "transfer";
type Mode = "view" | "edit";
type RailTab = "comments" | "insights" | "proposals" | "activity";

const KINDS: { key: Kind; label: string; Icon: React.FC<{ size?: number }> }[] = [
  { key: "journal", label: "Journal", Icon: DSvgBookEdit },
  { key: "pay_in", label: "Pay In", Icon: DSvgCoinsHand },
  { key: "pay_out", label: "Pay Out", Icon: DSvgCoinsHand02 },
  { key: "transfer", label: "Transfer", Icon: DSvgSwitchHorizontal01 },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

interface Item {
  id: number;
  description: string;
  debit: string;
  credit: string;
  account: string;
  party: string;
  department: string;
  location: string;
}

interface SavedLine {
  id: number;
  account_id: number;
  debit: number;
  credit: number;
  description: string;
  party: string | null;
  department_id: number | null;
  location_id: number | null;
}
interface SavedEntry {
  id: number;
  date: string;
  memo: string;
  reference: string;
  kind: Kind;
  source: string;
  created_by: string;
  locked: boolean;
  lines: SavedLine[];
}
interface Comment {
  id: number;
  by: string;
  at: string;
  text: string;
}

/** Everything the form holds, so an edit can be compared with what's saved and undone. */
interface Form {
  kind: Kind;
  date: string;
  party: string;
  reference: string;
  memo: string;
  cash: string;
  toCash: string;
  transferAmount: string;
  items: Item[];
  journal: Item[];
}

let nextId = 1;
const blank = (): Item => ({ id: nextId++, description: "", debit: "", credit: "", account: "", party: "", department: "", location: "" });
const tagOf = (v: number | null) => (v ? String(v) : "");
const num = (s: string) => {
  const n = Number(String(s).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const money = (n: number) => (n ? n.toFixed(2) : "");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const longDate = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

const emptyForm = (): Form => ({
  kind: "pay_out",
  date: today(),
  party: "",
  reference: "",
  memo: "",
  cash: "",
  toCash: "",
  transferAmount: "",
  items: [blank()],
  journal: [blank(), blank()],
});

/** Lays a saved entry back out the way it was entered, or as plain journal lines if it no longer fits. */
function formFromEntry(e: SavedEntry, accounts: CategoryAccount[]): Form {
  const isCash = (id: number) => {
    const a = accounts.find((x) => x.id === id);
    return Boolean(a && (a.subtype === "bank" || a.subtype === "credit_card"));
  };
  const base = { ...emptyForm(), date: e.date, reference: e.reference, memo: e.memo };
  const asItem = (l: SavedLine, amount: number): Item => ({
    ...blank(),
    description: l.description,
    debit: money(amount),
    account: String(l.account_id),
    party: l.party || "",
    department: tagOf(l.department_id),
    location: tagOf(l.location_id),
  });
  const journal = (): Form => ({
    ...base,
    kind: "journal",
    journal: e.lines.map((l) => ({
      ...blank(),
      description: l.description,
      debit: money(l.debit),
      credit: money(l.credit),
      account: String(l.account_id),
      party: l.party || "",
      department: tagOf(l.department_id),
      location: tagOf(l.location_id),
    })),
  });
  const party = e.lines.find((l) => l.party)?.party || "";
  if (e.kind === "pay_out" || e.kind === "pay_in") {
    const out = e.kind === "pay_out";
    const cash = e.lines.filter((l) => isCash(l.account_id) && (out ? l.credit > 0 && !l.debit : l.debit > 0 && !l.credit));
    const rest = e.lines.filter((l) => l !== cash[0]);
    if (cash.length !== 1 || rest.some((l) => (out ? l.credit : l.debit))) return journal();
    return { ...base, kind: e.kind, party, cash: String(cash[0].account_id), items: rest.map((l) => asItem(l, out ? l.debit : l.credit)) };
  }
  if (e.kind === "transfer" && e.lines.length === 2) {
    const from = e.lines.find((l) => l.credit > 0);
    const to = e.lines.find((l) => l.debit > 0);
    if (from && to) return { ...base, kind: "transfer", cash: String(from.account_id), toCash: String(to.account_id), transferAmount: money(to.debit) };
  }
  return journal();
}

const snapshot = (f: Form) =>
  JSON.stringify({ ...f, items: f.items.map(({ id, ...r }) => r), journal: f.journal.map(({ id, ...r }) => r) });

interface Props {
  accounts: CategoryAccount[];
  userName: string;
  canApprove?: boolean;
  /** An existing hand-made transaction to show; without it the page adds a new one. */
  entryId?: number;
  backLabel?: string;
  onCancel: () => void;
  onSaved: (message: string) => void;
  onHome?: () => void;
  onOpenEntry?: (id: number, message: string) => void;
  onCreateSchedule?: (draft: { transaction?: number; kind: string; specialization: string }) => void;
  onError: (message: string) => void;
}

/** A transaction entered by hand: a journal, money in, money out, or a move between accounts. */
export function NewTransactionPage({
  accounts,
  userName,
  canApprove = true,
  entryId,
  backLabel,
  onCancel,
  onSaved,
  onHome,
  onOpenEntry,
  onCreateSchedule,
  onError,
}: Props) {
  const existing = entryId !== undefined;
  const [form, setForm] = useState<Form>(emptyForm);
  const [saved, setSaved] = useState<{ entry: SavedEntry; form: Form } | null>(null);
  const [mode, setMode] = useState<Mode>(existing ? "view" : "edit");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lockedConfirmOpen, setLockedConfirmOpen] = useState(false);
  const [lockedEditConfirmed, setLockedEditConfirmed] = useState(false);
  const [parties, setParties] = useState<string[]>([]);
  const [rail, setRail] = useState<RailTab | null>(existing ? null : "activity");
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [docs, setDocs] = useState<{ id: number; filename: string }[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const { kind, date, party, reference, memo, cash, toCash, transferAmount, items, journal } = form;
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    listParties()
      .then((rows: { name: string }[]) => setParties(rows.map((r) => r.name).sort((a, b) => a.localeCompare(b))))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!existing || !accounts.length) return;
    let live = true;
    setLockedConfirmOpen(false);
    setLockedEditConfirmed(false);
    getJournalEntry(entryId)
      .then((e: SavedEntry) => {
        if (!live) return;
        const f = formFromEntry(e, accounts);
        setSaved({ entry: e, form: f });
        setForm(f);
        setMode("view");
      })
      .catch((e) => onError(e instanceof Error ? e.message : "Couldn't open that transaction."));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, accounts.length]);
  useEffect(() => {
    if (rail !== "comments" || !existing) return;
    listJournalComments(entryId)
      .then(setComments)
      .catch(() => setComments([]));
  }, [rail, entryId, existing]);

  const locked = Boolean(saved?.entry.locked);
  const editable = mode === "edit" && (!locked || lockedEditConfirmed);
  const dirty = existing ? Boolean(saved) && snapshot(form) !== snapshot(saved!.form) : true;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".cm-pick-list, .cm-modal, .lp-modal")) return;
      if (existing && dirty) cancelEdit();
      else onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const option = (a: CategoryAccount): PickOption => {
    const g = GROUP[groupOf(a)];
    return { value: String(a.id), label: a.name, sub: `${a.code} - ${g.name}`, icon: <TypeIcon color={g.color} Icon={glyphFor(a)} size={24} glyph={16} /> };
  };
  const active = useMemo(
    () => accounts.filter((a) => a.active !== false).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
    [accounts]
  );
  const allOptions = useMemo(() => active.map(option), [active]);
  // Money moves through a bank account or a card.
  const cashOptions = useMemo(() => active.filter((a) => a.subtype === "bank" || a.subtype === "credit_card").map(option), [active]);

  const itemsTotal = items.reduce((s, i) => s + num(i.debit), 0);
  const debits = journal.reduce((s, i) => s + num(i.debit), 0);
  const credits = journal.reduce((s, i) => s + num(i.credit), 0);
  const gap = Math.round((debits - credits) * 100) / 100;
  const total = kind === "journal" ? debits : kind === "transfer" ? num(transferAmount) : itemsTotal;

  const setItem = (key: "items" | "journal", id: number, patch: Partial<Item>) =>
    setForm((f) => ({ ...f, [key]: f[key].map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  // With two journal lines, typing one side fills the other side of the other line, as on Kira.
  function setJournalAmount(id: number, side: "debit" | "credit", value: string) {
    setForm((f) => {
      let next = f.journal.map((i) => (i.id === id ? { ...i, [side]: value, ...(value ? { [side === "debit" ? "credit" : "debit"]: "" } : {}) } : i));
      if (next.length === 2) {
        const other = next.find((i) => i.id !== id)!;
        if (other.debit === "" && other.credit === "") {
          next = next.map((i) => (i.id === other.id ? { ...i, debit: side === "credit" ? value : "", credit: side === "debit" ? value : "" } : i));
        }
      }
      return { ...f, journal: next };
    });
  }

  function payload() {
    const description = (i: Item) => i.description.trim();
    const tags = (i: Item) => ({ department_id: i.department ? Number(i.department) : null, location_id: i.location ? Number(i.location) : null });
    if (kind === "journal") {
      return journal
        .filter((i) => num(i.debit) || num(i.credit))
        .map((i) => ({ account_id: Number(i.account), debit: num(i.debit), credit: num(i.credit), description: description(i), party_name: i.party || null, ...tags(i) }));
    }
    if (kind === "transfer") {
      const amt = num(transferAmount);
      return [
        { account_id: Number(toCash), debit: amt, credit: 0 },
        { account_id: Number(cash), debit: 0, credit: amt },
      ];
    }
    const lines = items
      .filter((i) => num(i.debit))
      .map((i) => ({
        account_id: Number(i.account),
        debit: kind === "pay_out" ? num(i.debit) : 0,
        credit: kind === "pay_in" ? num(i.debit) : 0,
        description: description(i),
        party_name: party || null,
        ...tags(i),
      }));
    lines.push({
      account_id: Number(cash),
      debit: kind === "pay_in" ? itemsTotal : 0,
      credit: kind === "pay_out" ? itemsTotal : 0,
      description: "",
      party_name: party || null,
      department_id: null,
      location_id: null,
    });
    return lines;
  }

  const problem = (() => {
    if (!date) return "Choose a date.";
    if (kind === "journal") {
      const used = journal.filter((i) => num(i.debit) || num(i.credit));
      if (!used.length) return "Enter an amount.";
      if (used.some((i) => !i.account)) return "Choose a category for each line with an amount.";
      if (gap !== 0) return "Debits and credits must add up to the same amount.";
      return "";
    }
    if (kind === "transfer") {
      if (!cash || !toCash) return "Choose both accounts.";
      if (cash === toCash) return "Choose two different accounts.";
      if (!num(transferAmount)) return "Enter an amount.";
      return "";
    }
    if (!cash) return kind === "pay_out" ? "Choose what it was paid from." : "Choose where it was paid in.";
    const used = items.filter((i) => num(i.debit));
    if (!used.length) return "Enter an amount.";
    if (used.some((i) => !i.account)) return "Choose a category for each line with an amount.";
    return "";
  })();

  function requestEdit() {
    if (mode === "edit") return;
    if (locked && !lockedEditConfirmed) {
      setLockedConfirmOpen(true);
      return;
    }
    setMode("edit");
  }

  async function save() {
    if (problem) {
      onError(problem);
      return;
    }
    setSaving(true);
    try {
      const entry = { date, memo, reference, kind, lines: payload() };
      if (existing) {
        await replaceJournalEntry(entryId, entry, Boolean(locked && canApprove && lockedEditConfirmed));
      } else {
        await createJournalEntry(entry);
      }
      onSaved(locked && !canApprove ? "Proposal submitted" : "Transaction saved");
    } catch (e) {
      if (e instanceof ApiError && e.silent) {
        if (locked && !canApprove) {
          setMode("view");
          setRail("proposals");
        }
        return;
      }
      onError(e instanceof Error ? e.message : "Couldn't save the transaction.");
    } finally {
      setSaving(false);
    }
  }
  // As on Kira, Cancel puts back what's saved and returns to View.
  function cancelEdit() {
    if (saved) setForm(saved.form);
    setMode("view");
  }
  async function copyAs(action: "duplicate" | "reverse") {
    try {
      const r = await copyJournalEntry(entryId, action);
      onOpenEntry?.(r.id, action === "duplicate" ? "Transaction duplicated" : "Reversing transaction added");
    } catch (e) {
      if (e instanceof ApiError && e.silent) return;
      onError(e instanceof Error ? e.message : "Couldn't do that.");
    }
  }
  async function remove() {
    setSaving(true);
    try {
      await deleteJournalEntry(entryId);
      setDeleting(false);
      onSaved("Transaction deleted");
    } catch (e) {
      setDeleting(false);
      if (e instanceof ApiError && e.silent) return;
      onError(e instanceof Error ? e.message : "Couldn't delete the transaction.");
    } finally {
      setSaving(false);
    }
  }
  function download() {
    const name = (id: string) => accounts.find((a) => String(a.id) === id)?.name || "";
    const rows = [["Date", "Memo", "Reference", "Description", "Category", "Party", "Debit", "Credit"]];
    for (const l of payload()) {
      rows.push([
        date,
        memo,
        reference,
        "description" in l ? (l as { description: string }).description : "",
        name(String(l.account_id)),
        ("party_name" in l && (l as { party_name: string | null }).party_name) || "",
        l.debit ? l.debit.toFixed(2) : "",
        l.credit ? l.credit.toFixed(2) : "",
      ]);
    }
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `Transaction ${date}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function postComment() {
    const text = draft.trim();
    if (!text) return;
    try {
      const c: Comment = await addJournalComment(entryId, { text });
      setComments((cs) => [...(cs || []), c]);
      setDraft("");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't post the comment.");
    }
  }
  async function onUploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setUploadingDoc(true);
    try {
      const b64 = await fileToBase64(f);
      const doc = await uploadToVault({ filename: f.name, file_base64: b64 });
      setDocs((prev) => [...prev, { id: doc.id, filename: doc.filename || f.name }]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't upload document.");
    } finally {
      setUploadingDoc(false);
    }
  }
  function handleCreateSchedule(acctId: string) {
    if (locked) {
      onError("This transaction is in a locked period and can't be the source of a new schedule. Update your lock date to proceed.");
      return;
    }
    const acct = accounts.find((a) => String(a.id) === acctId);
    const isFixed = acct?.subtype === "fixed";
    onCreateSchedule?.({
      kind: isFixed ? "fixed_asset" : "prepaid_expense",
      specialization: "",
    });
  }

  const kindInfo = KINDS.find((k) => k.key === kind)!;
  const pays = kind === "pay_in" || kind === "pay_out";
  // The heading is the party, else the memo, else the kind of transaction, greyed out.
  const heading = (pays && party) || memo || "";
  const partyField = (value: string, onChange: (v: string) => void, label: string, big = false) => (
    <input
      className={big ? "nt-party" : "cm-input nt-line-party"}
      list="nt-parties"
      value={value}
      placeholder={label}
      aria-label={label}
      maxLength={160}
      disabled={!editable}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  const accountName = (id: string) => accounts.find((a) => String(a.id) === id)?.name || "";
  // Department and Location for a line, shown once any have been set up, as on Kira.
  const tagFields = (key: "items" | "journal", i: Item, n: number) =>
    (["department", "location"] as DimensionKind[])
      .filter((k) => (k === "department" ? departments : locations).length > 0)
      .map((k) => {
        const rows: Dimension[] = k === "department" ? departments : locations;
        const Icon = k === "department" ? Dataflow04 : MarkerPin01;
        const label = k === "department" ? "Department" : "Location";
        return editable ? (
          <Picker
            key={k}
            label={`${label} for line ${n + 1}`}
            value={i[k]}
            options={dimensionOptions(rows, k, undefined, { keep: i[k] })}
            placeholder={label}
            onChange={(v) => setItem(key, i.id, { [k]: v } as Partial<Item>)}
          />
        ) : (
          <span className="nt-chip" key={k}>
            <Icon width={16} height={16} /> {rows.find((r) => String(r.id) === i[k])?.name || `No ${label}`}
          </span>
        );
      });

  if (existing && !saved) {
    return (
      <div className="cm-page nt-page" aria-busy="true">
        <SkeletonPageCard rows={5} />
      </div>
    );
  }

  const tools = existing && (
    <div className="nt-tools">
      <button type="button" className="cp-round nt-round" data-tip="Duplicate" aria-label="Duplicate" onClick={() => copyAs("duplicate")}>
        <DSvgCopy03 size={18} />
      </button>
      <button type="button" className="cp-round nt-round" data-tip="Reverse" aria-label="Reverse" onClick={() => copyAs("reverse")}>
        <DSvgReverseLeft size={18} />
      </button>
      {mode === "edit" && (
        <button type="button" className="cp-round nt-round" data-tip="Delete" aria-label="Delete" onClick={() => setDeleting(true)}>
          <DSvgTrash01 size={18} />
        </button>
      )}
      <button type="button" className="cp-round nt-round" data-tip="Download" aria-label="Download" onClick={download}>
        <DSvgDownload01 size={18} />
      </button>
    </div>
  );

  const railTabs: { id: RailTab; title: string; Icon: React.FC<{ size?: number }> }[] = [
    { id: "comments", title: "Comments", Icon: DSvgMessageSquare02 },
    { id: "insights", title: "Insights", Icon: DSvgLightbulb05 },
    { id: "proposals", title: "Locked period proposals", Icon: DSvgFlag01 },
    { id: "activity", title: "Activity", Icon: DSvgClock },
  ];

  return (
    <div className={`cm-page nt-page ${editable ? "" : "nt-view"}`}>
      <input ref={docInputRef} type="file" hidden onChange={onUploadDoc} />
      {lockedConfirmOpen &&
        createPortal(
          <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setLockedConfirmOpen(false)}>
            <div className="lp-modal lpc-modal" role="alertdialog" aria-modal="true" aria-label="Edit locked period transaction?">
              <div className="lp-head">
                <DSvgLock01 size={22} />
                <b>{canApprove ? "Edit locked period transaction?" : "Propose changes to locked period transaction?"}</b>
              </div>
              <div className="lp-body">
                <div className="lp-card lpc-card" role="note">
                  <p className="lpc-copy">
                    {canApprove
                      ? "This action affects a locked period and may change its balances and reports."
                      : "This transaction falls within a locked period. Your changes will be submitted as a proposal for an approver to review before they take effect."}
                  </p>
                </div>
              </div>
              <div className="lp-foot">
                <span />
                <button type="button" className="lp-btn grey" onClick={() => setLockedConfirmOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="lp-btn teal"
                  onClick={() => {
                    setLockedConfirmOpen(false);
                    setLockedEditConfirmed(true);
                    setMode("edit");
                  }}
                >
                  {canApprove ? "Continue editing" : "Continue & Propose"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      <header className="cm-topbar">
        <div className="cm-topbar-inner nt-top">
          {existing && !dirty ? (
            <div className="nt-back">
              <button type="button" className="cm-back" onClick={onCancel}>
                <ArrowLeft width={20} height={20} /> {backLabel || "Back to Ledger"}
              </button>
              <button type="button" className="cm-back nt-home" aria-label="Dashboard" onClick={onHome}>
                <Home02 width={18} height={18} />
              </button>
            </div>
          ) : (
            <span />
          )}
          {existing && (
            <div className="cp-toggle nt-toggle" role="group" aria-label="Mode">
              <button type="button" aria-pressed={mode === "view"} onClick={() => (dirty ? cancelEdit() : setMode("view"))}>
                <DSvgEye size={18} /> View
              </button>
              <button type="button" aria-pressed={mode === "edit"} onClick={requestEdit}>
                <DSvgEdit02 size={16} /> Edit
              </button>
            </div>
          )}
          <div className="nt-top-actions">
            {tools}
            {dirty && (
              <>
                <button type="button" className="cm-btn-ghost" onClick={existing ? cancelEdit : onCancel}>
                  Cancel
                </button>
                <button type="button" className="cm-btn-primary" disabled={saving} onClick={save}>
                  {saving ? "Saving…" : locked && !canApprove ? "Submit Proposal" : "Save & Close"}
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      <datalist id="nt-parties">
        {parties.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {existing && locked && (
        <div className="tx-locked-banner nt-locked-banner" role="status">
          <DSvgLock01 size={20} />
          <b>This transaction falls within a locked period</b>
          <span>{new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
        </div>
      )}

      <div className={`nt-stage ${existing ? "existing" : ""} ${existing && rail ? "rail-open" : ""}`}>
        {editable ? (
          <nav className="nt-kinds" aria-label="Transaction type">
            {KINDS.map((k) => (
              <button type="button" key={k.key} className="nt-kind" aria-pressed={kind === k.key} onClick={() => set({ kind: k.key })}>
                <k.Icon size={24} />
                <span>{k.label}</span>
              </button>
            ))}
          </nav>
        ) : (
          <aside className="nt-doc-rail" aria-label="Transaction documents">
            <button
              type="button"
              className="tx-add-doc-btn"
              aria-label="Add Document"
              title="Add Document"
              disabled={uploadingDoc}
              onClick={() => docInputRef.current?.click()}
            >
              <DSvgPlus size={18} />
            </button>
            {docs.map((d) => (
              <a key={d.id} className="tx-doc-pill" href={`/api/vault/${d.id}/download`} target="_blank" rel="noreferrer" title={d.filename}>
                <Paperclip width={13} height={13} />
                <span>{d.filename}</span>
              </a>
            ))}
          </aside>
        )}

        <form
          className="nt-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (editable) save();
          }}
        >
          <div className="nt-head">
            <span className="nt-logo">
              <Building02 width={36} height={36} />
            </span>
            <div className="nt-who">
              {pays && editable ? (
                partyField(party, (v) => set({ party: v }), "Select Party", true)
              ) : (
                <div className={`nt-title ${heading ? "set" : ""}`}>{heading || kindInfo.label}</div>
              )}
              {editable ? (
                <input
                  className="nt-ref"
                  value={reference}
                  maxLength={120}
                  placeholder="Reference Number"
                  aria-label="Reference Number"
                  onChange={(e) => set({ reference: e.target.value })}
                />
              ) : (
                reference && <div className="nt-ref-text">#{reference}</div>
              )}
            </div>
            <div className="nt-sum">
              <b>{fmtCurrency(total)}</b>
              {editable ? (
                <label className="nt-date">
                  <input type="date" value={date} aria-label="Date" onChange={(e) => set({ date: e.target.value })} />
                  <Calendar width={18} height={18} />
                </label>
              ) : (
                <span className="nt-date-text">{longDate(date)}</span>
              )}
              <span className="nt-badge">
                <kindInfo.Icon size={15} /> {kindInfo.label}
              </span>
            </div>
          </div>

          <fieldset className="nt-body" disabled={!editable}>
            <section className="nt-section">
              <h3>
                <DSvgEdit05 size={16} /> Memo
              </h3>
              <div className="nt-box">
                {editable ? (
                  <textarea
                    className="cm-input"
                    rows={1}
                    value={memo}
                    maxLength={300}
                    placeholder="Add Memo…"
                    aria-label="Memo"
                    onChange={(e) => set({ memo: e.target.value })}
                  />
                ) : (
                  <p className={`nt-text ${memo ? "" : "empty"}`}>{memo || "No memo"}</p>
                )}
              </div>
            </section>

            {pays && (
              <>
                <section className="nt-section">
                  <h3>
                    <DSvgBank size={16} /> {kind === "pay_out" ? "Pay Out Category" : "Pay In Category"}
                  </h3>
                  <div className="nt-box">
                    <Picker
                      label={kind === "pay_out" ? "Pay Out Category" : "Pay In Category"}
                      value={cash}
                      options={cashOptions}
                      placeholder="Category…"
                      disabled={!editable}
                      onChange={(v) => set({ cash: v })}
                    />
                  </div>
                </section>
                <section className="nt-section">
                  <h3>
                    <DSvgDotpoints01 size={16} /> Pay For
                    <span className="nt-col">{kind === "pay_out" ? "Debit" : "Credit"}</span>
                  </h3>
                  <div className="nt-box nt-lines">
                    {items.map((i, n) => (
                      <div className="nt-line nt-line-hoverable" key={i.id}>
                        <span className="nt-num">{n + 1}</span>
                        <input
                          className="cm-input"
                          value={i.description}
                          maxLength={300}
                          placeholder={editable ? "Add description for this item…" : "No description"}
                          aria-label={`Description for item ${n + 1}`}
                          onChange={(e) => setItem("items", i.id, { description: e.target.value })}
                        />
                        <input
                          className="cm-input nt-amt"
                          inputMode="decimal"
                          value={i.debit}
                          placeholder="RM 0.00"
                          aria-label={`Amount for item ${n + 1}`}
                          onChange={(e) => setItem("items", i.id, { debit: e.target.value })}
                        />
                        <div className="nt-line-edge">
                          {editable && items.length > 1 ? (
                            <button
                              type="button"
                              className="nt-remove"
                              aria-label={`Remove item ${n + 1}`}
                              onClick={() => set({ items: items.filter((x) => x.id !== i.id) })}
                            >
                              <XClose width={16} height={16} />
                            </button>
                          ) : (
                            onCreateSchedule && (
                              <button
                                type="button"
                                className="nt-sched-btn"
                                title="Create schedule"
                                aria-label={`Create schedule for item ${n + 1}`}
                                onClick={() => handleCreateSchedule(i.account)}
                              >
                                <DSvgCalendarPlus01 size={15} />
                              </button>
                            )
                          )}
                        </div>
                        <div className="nt-line-pick">
                          <Picker
                            label={`Category for item ${n + 1}`}
                            value={i.account}
                            options={allOptions}
                            placeholder="Category"
                            disabled={!editable}
                            onChange={(v) => setItem("items", i.id, { account: v })}
                          />
                          {tagFields("items", i, n)}
                        </div>
                      </div>
                    ))}
                    {editable && (
                      <button type="button" className="nt-add" onClick={() => set({ items: [...items, blank()] })}>
                        <Plus width={16} height={16} /> Add line
                      </button>
                    )}
                  </div>
                </section>
              </>
            )}

            {kind === "transfer" && (
              <section className="nt-section">
                <div className="nt-transfer-split">
                  <div className="nt-transfer-col">
                    <h3>
                      <DSvgBank size={16} /> Transfer From
                    </h3>
                    <div className="nt-box">
                      <Picker label="Transfer from" value={cash} options={cashOptions} placeholder="Category…" disabled={!editable} onChange={(v) => set({ cash: v })} />
                    </div>
                  </div>
                  <span className="nt-transfer-arrow" aria-hidden="true">
                    <DSvgArrowRight size={20} />
                  </span>
                  <div className="nt-transfer-col">
                    <h3>
                      <DSvgBank size={16} /> Transfer To
                    </h3>
                    <div className="nt-box">
                      <Picker label="Transfer to" value={toCash} options={cashOptions} placeholder="Category…" disabled={!editable} onChange={(v) => set({ toCash: v })} />
                    </div>
                  </div>
                </div>
                <div className="nt-transfer-amt-row">
                  <label>
                    <span className="cm-label">Amount</span>
                    <input
                      className="cm-input nt-amt"
                      inputMode="decimal"
                      value={transferAmount}
                      placeholder="RM 0.00"
                      onChange={(e) => set({ transferAmount: e.target.value })}
                    />
                  </label>
                </div>
              </section>
            )}

            {kind === "journal" && (
              <section className="nt-section">
                <h3>
                  <DSvgDotpoints01 size={16} /> Lines
                  <span className="nt-col">Debit</span>
                  <span className="nt-col">Credit</span>
                </h3>
                <div className="nt-box nt-lines">
                  {journal.map((i, n) => (
                    <div className="nt-line journal nt-line-hoverable" key={i.id}>
                      <span className="nt-num">{n + 1}</span>
                      <input
                        className="cm-input"
                        value={i.description}
                        maxLength={300}
                        placeholder={editable ? "Add description for this item…" : "No description"}
                        aria-label={`Description for line ${n + 1}`}
                        onChange={(e) => setItem("journal", i.id, { description: e.target.value })}
                      />
                      <input
                        className="cm-input nt-amt"
                        inputMode="decimal"
                        value={i.debit}
                        placeholder="RM 0.00"
                        aria-label={`Debit for line ${n + 1}`}
                        onChange={(e) => setJournalAmount(i.id, "debit", e.target.value)}
                      />
                      <input
                        className="cm-input nt-amt"
                        inputMode="decimal"
                        value={i.credit}
                        placeholder="RM 0.00"
                        aria-label={`Credit for line ${n + 1}`}
                        onChange={(e) => setJournalAmount(i.id, "credit", e.target.value)}
                      />
                      <div className="nt-line-edge">
                        {editable && journal.length > 2 ? (
                          <button
                            type="button"
                            className="nt-remove"
                            aria-label={`Remove line ${n + 1}`}
                            onClick={() => set({ journal: journal.filter((x) => x.id !== i.id) })}
                          >
                            <XClose width={16} height={16} />
                          </button>
                        ) : (
                          onCreateSchedule && (
                            <button
                              type="button"
                              className="nt-sched-btn"
                              title="Create schedule"
                              aria-label={`Create schedule for line ${n + 1}`}
                              onClick={() => handleCreateSchedule(i.account)}
                            >
                              <DSvgCalendarPlus01 size={15} />
                            </button>
                          )
                        )}
                      </div>
                      <div className="nt-line-pick">
                        {editable ? (
                          <Picker
                            label={`Category for line ${n + 1}`}
                            value={i.account}
                            options={allOptions}
                            placeholder="Category"
                            onChange={(v) => setItem("journal", i.id, { account: v })}
                          />
                        ) : (
                          <span className="nt-chip">{accountName(i.account) || "No category"}</span>
                        )}
                        {editable ? (
                          partyField(i.party, (v) => setItem("journal", i.id, { party: v }), "Party")
                        ) : (
                          <span className="nt-chip">
                            <Building02 width={16} height={16} /> {i.party || "No Party"}
                          </span>
                        )}
                        {tagFields("journal", i, n)}
                      </div>
                    </div>
                  ))}
                  {editable && (
                    <button type="button" className="nt-add" onClick={() => set({ journal: [...journal, blank()] })}>
                      <Plus width={16} height={16} /> Add line
                    </button>
                  )}
                </div>
                <div className="nt-totals">
                  <span className={`nt-gap ${gap === 0 ? "ok" : ""}`}>
                    {gap === 0 && <CheckCircle width={16} height={16} />}
                    {fmtCurrency(Math.abs(gap))}
                  </span>
                  <span>
                    <small>Debit</small>
                    <b>{fmtCurrency(debits)}</b>
                  </span>
                  <span>
                    <small>Credit</small>
                    <b>{fmtCurrency(credits)}</b>
                  </span>
                </div>
              </section>
            )}
            <button type="submit" hidden />
          </fieldset>
        </form>

        {existing ? (
          rail ? (
            <aside className="nt-side-expanded" aria-label="Transaction panels">
              <div className="nt-side-head">
                <button
                  type="button"
                  className="tx-panel-collapse"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                  onClick={() => setRail(null)}
                >
                  <DSvgMinimize01 size={15} />
                </button>
                <div className="tx-panel-tabs" role="tablist" aria-label="Transaction details">
                  {railTabs.map(({ id, title, Icon }) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rail === id}
                      key={id}
                      title={title}
                      aria-label={title}
                      className={rail === id ? "active" : ""}
                      onClick={() => setRail(id)}
                    >
                      <Icon size={20} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="nt-side-body">
                {rail === "comments" && (
                  <div className="nt-log-card cp-comments">
                    <h3>Comments</h3>
                    {comments === null ? (
                      <div className="py-2" aria-busy="true">
                        <SkeletonListRows rows={2} />
                      </div>
                    ) : comments.length === 0 ? (
                      <div className="cp-menu-note">No comments yet.</div>
                    ) : (
                      <ul>
                        {comments.map((c) => (
                          <li key={c.id}>
                            <div className="cp-comment-meta">
                              <b>{c.by}</b>
                              <span>
                                {new Date(c.at.endsWith("Z") ? c.at : `${c.at}Z`).toLocaleString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            <p>{c.text}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    <form
                      className="cp-comment-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        postComment();
                      }}
                    >
                      <textarea
                        value={draft}
                        rows={2}
                        maxLength={2000}
                        placeholder="Write a comment…"
                        aria-label="Write a comment"
                        onChange={(e) => setDraft(e.target.value)}
                      />
                      <button type="submit" aria-label="Post comment" disabled={!draft.trim()}>
                        <Send01 width={18} height={18} />
                      </button>
                    </form>
                  </div>
                )}
                {rail === "insights" && (
                  <div className="nt-log-card">
                    <h3>Journal Entry #{saved!.entry.id}</h3>
                    <div className="nt-insights-lines">
                      {saved!.entry.lines.map((l) => (
                        <div className="nt-insight-row" key={l.id}>
                          <span>{accountName(String(l.account_id)) || `Account #${l.account_id}`}</span>
                          <b>{l.debit > 0 ? `Dr ${fmtCurrency(l.debit)}` : `Cr ${fmtCurrency(l.credit)}`}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {rail === "proposals" && (
                  <div className="nt-log-card">
                    <h3>Locked period proposals</h3>
                    <p className="tx-proposals-none">No pending proposals</p>
                  </div>
                )}
                {rail === "activity" && (
                  <div className="nt-log-card">
                    <h3>Activity Log</h3>
                    <div className="nt-log-row">
                      <span className="cp-src person">{(saved!.entry.created_by || "?").charAt(0).toUpperCase()}</span>
                      <div>
                        <b>{saved!.entry.created_by || "Someone"}</b>
                        <p>Added this transaction by hand.</p>
                      </div>
                    </div>
                    {saved!.entry.locked && <p className="nt-locked">This transaction falls within a locked period.</p>}
                  </div>
                )}
              </div>
            </aside>
          ) : (
            <nav className="nt-rail-collapsed" aria-label="Transaction panels">
              {railTabs.map(({ id, title, Icon }) => (
                <button type="button" key={id} data-tip={title} title={title} aria-label={title} onClick={() => setRail(id)}>
                  <Icon size={20} />
                </button>
              ))}
            </nav>
          )
        ) : (
          <aside className="nt-log" aria-label="Activity Log">
            <div className="nt-log-head">
              <span className="cm-head-pill">
                <Clock width={20} height={20} />
              </span>
            </div>
            <div className="nt-log-card">
              <h3>Activity Log</h3>
              <div className="nt-log-row">
                <span className="cp-src person">{(userName || "?").charAt(0).toUpperCase()}</span>
                <div>
                  <b>{userName}</b> <small>Just now</small>
                  <p>Creating transaction.</p>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title="Delete this transaction?"
          body="It will be removed from the books for good."
          confirmLabel="Delete"
          busy={saving}
          onCancel={() => setDeleting(false)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
