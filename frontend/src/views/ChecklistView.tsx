import { LockedPeriodsReview } from "./LockedPeriodsReview";
import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  SvgBookEdit,
  SvgBookOpen01,
  SvgCalendar,
  SvgCheck,
  SvgElectrical01,
  SvgFile07,
  SvgGlasses02,
  SvgMessageTextSquare02,
  SvgMoneyMove,
  SvgScales02,
  SvgSettings01,
  SvgShieldLock,
  type KiraIconProps,
} from "../components/KiraIcons";
import { KiraCheckbox } from "../components/KiraUI";
import { api, ClosePeriodPill, fmtCurrency } from "../api";
import { useDimensions } from "./DimensionsView";
import {
  buildRoute,
  comparePeriods,
  convertPeriod,
  currentPeriod,
  Period,
  periodKey,
  periodLabel,
  periodRange,
  monthKeys,
  pillWindow,
  stepPeriod,
} from "../routing";
import {
  listBills,
  listInvoices,
  listTransactions,
  payBill,
  payInvoice,
  updateTransaction,
} from "../graphql/books";
import { listReconciliations } from "../graphql/statements";
import { listParties } from "../graphql/books";
import { assignReviewItems, commentOnReviewItem, dismissReviewItem, dismissReviewItems, listReviewItems, reopenReviewItem, reopenReviewItems, type ReviewItem } from "../graphql/review";
import { commentOnTransaction, listTeam } from "../graphql/books";
import { Ban, Filter as FilterIcon, MessageSquare as CommentIcon, RotateCcw, Search as SearchIcon, Send as SendIcon, X as CloseIcon } from "lucide-react";
import { ReviewItemDetail, ReviewItemList } from "../components/ReviewItems";
import { ConfettiBurst } from "../components/ConfettiBurst";
import { SkeletonListRows } from "../components/Skeleton";
import "../review-checks.css";
import "../review-agent.css";
import { AssignedThread, type Thread } from "../components/Threads";

interface Section {
  tab: string;
  label: string;
  title: string;
  Icon: React.FC<KiraIconProps>;
}

const TOP_SECTIONS: Section[] = [
  { tab: "checklist_Setup", label: "Setup", title: "Setup", Icon: SvgElectrical01 },
  { tab: "checklist_Collaboration", label: "Comments", title: "Comments", Icon: SvgMessageTextSquare02 },
  { tab: "checklist_BillsAndInvoices", label: "Bills & Invoices", title: "Bills & Invoices", Icon: SvgMoneyMove },
  { tab: "checklist_ClosedPeriodRequests", label: "Locked Periods", title: "Locked Periods", Icon: SvgShieldLock },
];
const CLOSE_SECTIONS: Section[] = [
  { tab: "checklist_Book", label: "Book", title: "Book", Icon: SvgBookOpen01 },
  { tab: "checklist_Reconcile", label: "Reconcile", title: "Reconcile", Icon: SvgScales02 },
  { tab: "checklist_Schedule", label: "Schedules", title: "Schedules", Icon: SvgCalendar },
  { tab: "checklist_Review", label: "Review", title: "Review", Icon: SvgGlasses02 },
  { tab: "checklist_Report", label: "Report", title: "Report", Icon: SvgFile07 },
  { tab: "checklist_Close", label: "Lock", title: "Lock", Icon: SvgCalendar },
];

const TAGS = [
  { text: "Setup", x: 55, y: 105, w: 74, deg: 68, bg: "rgba(0,166,156,.2)", c: "rgb(0,166,156)" },
  { text: "Comments", x: 107, y: 101, w: 96, deg: 48, bg: "rgba(117,151,232,.15)", c: "rgb(117,151,232)" },
  { text: "Bills & Invoices", x: 160, y: 97, w: 124, deg: 30, bg: "rgba(98,129,220,.15)", c: "rgb(98,129,220)" },
  { text: "Book", x: 236, y: 96, w: 64, deg: -15, bg: "rgba(123,130,208,.15)", c: "rgb(123,130,208)" },
  { text: "Reconcile", x: 278, y: 86, w: 88, deg: -45, bg: "rgba(211,130,224,.15)", c: "rgb(211,130,224)" },
  { text: "Report", x: 328, y: 107, w: 74, deg: -75, bg: "rgba(0,211,199,.15)", c: "rgb(0,211,199)" },
];

// Sections with a select-all checkbox, as on Kira.
const SELECTABLE = [
  "checklist_Setup",
  "checklist_Collaboration",
  "checklist_BillsAndInvoices",
  "checklist_Reconcile",
];
// Sections whose header carries Edit Agent Instructions (and is 12px taller).
const AGENT_SECTIONS = ["checklist_Book", "checklist_Review"];

type Owner = "all" | "me" | "team" | "done";
const OWNER_LABELS: Record<Owner, string> = {
  all: "All Tasks",
  me: "Assigned to Me",
  team: "Assigned to My Team",
  done: "Done",
};

// Locked months are listed in their section, but they aren't outstanding work.
const OPEN_WORK = (tab: string) => tab !== "checklist_ClosedPeriodRequests";

const RECON_TEXT: Record<string, string> = {
  not_started: "Not started",
  draft: "Draft",
  out_of_balance: "Out of balance",
};

const inRange = (date: string, p: Period) => {
  const { start, end } = periodRange(p);
  return date >= start && date <= end;
};

interface Task {
  key: string;
  /** Checklist → Comments: a thread assigned to the viewer. */
  thread?: Thread;
  title: string;
  sub: string;
  amount?: number;
  txn?: any;
  recon?: any;
  link?: { tab: string; label: string };
  reopen?: ClosePeriodPill;
  detail?: [string, string][];
  review?: ReviewItem;
}

interface Props {
  tab: string;
  period: Period | null;
  periods: ClosePeriodPill[];
  accounts: any[];
  ownerName: string;
  /** The signed-in user: review items assigned to someone else are on "Assigned to My Team". */
  currentUserId: number;
  isAdmin: boolean;
  onOpenReconciliation: (accountId: number, month: string) => void;
  onGo: (tab: string, period?: Period) => void;
  onSetLocked: (keys: string[], locked: boolean, label: string, includeUnfinished?: boolean) => void;
  onInspectTxn: (id: number) => void;
  onChanged: (msg?: string) => void;
  onError?: (msg: string) => void;
  /** Opens a review check's Agent Instructions. */
  onOpenCheck: (check: string, group: string) => void;
  onOpenCategory?: (id: number) => void;
  onOpenParty?: (id: number) => void;
}

export const ChecklistView: React.FC<Props> = ({
  tab,
  period,
  periods,
  accounts,
  ownerName,
  currentUserId,
  isAdmin,
  onOpenReconciliation,
  onGo,
  onSetLocked,
  onInspectTxn,
  onChanged,
  onError,
  onOpenCheck,
  onOpenCategory,
  onOpenParty,
}) => {
  // Book and Review list what the review checks flagged, as on Kira.
  const [checkItems, setCheckItems] = useState<ReviewItem[]>([]);
  const [parties, setParties] = useState<{ id: number; name: string }[]>([]);
  const [team, setTeam] = useState<{ id: number; name: string }[]>([]);
  // Bulk select (Kira: ticking items swaps the top bar for Dismiss / Comment / Reassign).
  const [bulk, setBulk] = useState<Set<string>>(new Set());
  const [bulkComment, setBulkComment] = useState<string | null>(null);
  const [bulkAssign, setBulkAssign] = useState(true);
  const [bulkAssignee, setBulkAssignee] = useState<number | "">("");
  const [reassign, setReassign] = useState<string[] | null>(null);
  const [assigneeQuery, setAssigneeQuery] = useState("");
  // Book's "Filter quality control groups": the checks whose items are shown.
  const [hiddenChecks, setHiddenChecks] = useState<Set<string>>(new Set());
  const [showDismissed, setShowDismissed] = useState(false);
  const [checkFilter, setCheckFilter] = useState(false);
  useEffect(() => {
    listTeam()
      .then((t: any[]) => {
        setTeam(t);
        setBulkAssignee(t[0]?.id ?? "");
      })
      .catch(() => undefined);
  }, []);
  const [review, setReview] = useState<any[]>([]);
  const [assignedThreads, setAssignedThreads] = useState<Thread[]>([]);
  const [booked, setBooked] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [recon, setRecon] = useState<{ accounts: any[]; rows: any[] }>({ accounts: [], rows: [] });
  const [confirmingLock, setConfirmingLock] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [done, setDone] = useState<any[]>([]);
  const [owner, setOwner] = useState<Owner>("me");
  const [ownerMenu, setOwnerMenu] = useState(false);
  const ownerRef = useRef<HTMLDivElement>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [typeMenu, setTypeMenu] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("");
  // Department and Location sit beside Category when reviewing, once any are set up.
  const [department, setDepartment] = useState<string>("");
  const [location, setLocation] = useState<string>("");
  const departments = useDimensions("department");
  const locations = useDimensions("location");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  const section = [...TOP_SECTIONS, ...CLOSE_SECTIONS].find((s) => s.tab === tab) || CLOSE_SECTIONS[0];

  useEffect(() => {
    Promise.all([
      listTransactions("status=needs_review&limit=500"),
      listTransactions("status=categorized&limit=500"),
      listInvoices(),
      listBills(),
      listReconciliations(),
      listReviewItems(undefined, true).catch(() => [] as ReviewItem[]),
      listParties().catch(() => [] as any[]),
      api<{ threads: Thread[] }>("/api/threads/assigned").catch(() => ({ threads: [] as Thread[] })),
    ])
      .then(([r, b, inv, bl, rc, items, ps, th]) => {
        setAssignedThreads(th.threads);
        setCheckItems(items);
        setParties((ps as any[]).map((x: any) => ({ id: x.id, name: x.name })));
        setRecon(rc);
        setReview(r.items || []);
        setBooked(b.items || []);
        setInvoices(inv);
        setBills(bl);
      })
      .catch((e) => onError?.(e instanceof Error ? e.message : "Couldn't load checklist."))
      .finally(() => setLoading(false));
  }, [nonce]);

  useEffect(() => {
    setSelectedKey(null);
    setCategory("");
    setChecked(new Set());
    setConfirmingLock(false);
  }, [tab, period?.type, period?.year, period?.value, owner]);

  // Confirmed transactions are only needed for Done, and can span many pages.
  useEffect(() => {
    if (owner !== "done") return;
    let stale = false;
    (async () => {
      const all: any[] = [];
      for (let offset = 0; ; offset += 500) {
        const res = await listTransactions(`status=confirmed&limit=500&offset=${offset}`);
        all.push(...(res.items || []));
        if (all.length >= res.total || !res.items?.length) break;
      }
      if (!stale) setDone(all);
    })();
    return () => {
      stale = true;
    };
  }, [owner, nonce]);

  useEffect(() => {
    if (!ownerMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!ownerRef.current?.contains(e.target as Node)) setOwnerMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOwnerMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ownerMenu]);

  const money = (t: any) => `${t.date} · ${t.source_account?.name || ""}`;
  const toTxnTask = (t: any): Task => ({
    key: `txn-${t.id}`,
    title: t.description,
    sub: money(t),
    amount: t.amount,
    txn: t,
  });

  // The months a period covers.
  const lockable = (p: Period) => {
    const r = periodRange(p);
    return periods.filter((m) => m.start >= r.start && m.end <= r.end);
  };
  const isClosed = (p: Period) => {
    const months = lockable(p);
    return months.length > 0 && months.every((m) => m.closed);
  };

  const tasksFor = (t: string, p: Period | null): Task[] => {
    switch (t) {
      case "checklist_Book":
      case "checklist_Review":
        return p
          ? checkItems
              .filter((x) => !x.dismissed_at && x.group === (t === "checklist_Book" ? "Book" : "Review") && inRange(x.date, p))
              .map((x) => ({ key: x.key, title: x.check_title, sub: x.reason, review: x }))
          : [];
      case "checklist_Reconcile":
        if (!p) return [];
        return recon.rows
          .filter(
            (r) =>
              RECON_TEXT[r.status] &&
              inRange(`${r.month}-01`, p) &&
              !periods.some((m) => m.key === r.month && m.closed)
          )
          .map((r) => ({
            key: `acct-${r.account_id}-${r.month}`,
            title: `Reconcile ${recon.accounts.find((a) => a.id === r.account_id)?.name || ""}`,
            sub: `${r.month} · ${RECON_TEXT[r.status]}`,
            recon: r,
          }));
      case "checklist_BillsAndInvoices":
        return [
          ...invoices
            .filter((i) => i.status !== "paid")
            .map((i) => ({
              key: `inv-${i.id}`,
              title: `${i.customer} · ${i.number}`,
              sub: `Invoice due ${i.due_date}${i.status === "overdue" ? " · Overdue" : ""}`,
              amount: i.amount,
              link: { tab: "invoices", label: "Open Invoices" },
              detail: [["Issued", i.issue_date], ["Due", i.due_date], ["Status", i.status]] as [string, string][],
            })),
          ...bills
            .filter((b) => b.status === "open" || b.status === "overdue")
            .map((b) => ({
              key: `bill-${b.id}`,
              title: `${b.vendor} · ${b.number}`,
              sub: `Bill due ${b.due_date}${b.status === "overdue" ? " · Overdue" : ""}`,
              amount: b.amount,
              link: { tab: "bills", label: "Open Bills" },
              detail: [["Billed", b.bill_date], ["Due", b.due_date], ["Status", b.status]] as [string, string][],
            })),
        ];
      case "checklist_Collaboration":
        // Kira' Comments: open threads assigned to the viewer, the latest first.
        return assignedThreads.map((t) => {
          const last = [...t.comments].reverse().find((c) => !c.deleted);
          return { key: `thread-${t.id}`, title: t.object_name || "Comment", sub: last ? `${last.author}: ${last.text}` : "Comment", thread: t };
        });
      case "checklist_ClosedPeriodRequests":
        return periods
          .filter((m) => m.closed)
          .reverse()
          .map((m) => ({
            key: `period-${m.key}`,
            title: m.label,
            sub: `${m.start} to ${m.end}`,
            reopen: m,
          }));
      default:
        return [];
    }
  };

  // Review items carry who they are assigned to: unassigned and yours are "Assigned to Me", the rest
  // "Assigned to My Team". Other tasks belong to the one company user.
  const mine = (x: Task) => !x.review || x.review.assignee_id == null || x.review.assignee_id === currentUserId;
  const dismissedFor = (group: "Book" | "Review", p: Period | null): Task[] =>
    p
      ? checkItems
          .filter((x) => Boolean(x.dismissed_at) && x.group === group && inRange(x.date, p))
          .map((x) => ({ key: x.key, title: x.check_title, sub: x.reason, review: x }))
      : [];
  const shownFor = (t: string, p: Period | null, who: Owner = owner): Task[] => {
    const withDismissed = (base: Task[]): Task[] => {
      if (!showDismissed || (t !== "checklist_Book" && t !== "checklist_Review")) return base;
      const group = t === "checklist_Book" ? "Book" : "Review";
      const seen = new Set(base.map((x) => x.key));
      return [...base, ...dismissedFor(group, p).filter((x) => !seen.has(x.key))];
    };
    if (who === "team") return withDismissed(tasksFor(t, p)).filter((x) => x.review && !mine(x));
    if (who === "me") return withDismissed(tasksFor(t, p)).filter(mine);
    if (who === "done") {
      if (t === "checklist_Book") {
        return [...(p ? done.filter((x) => inRange(x.date, p)).map(toTxnTask) : []), ...dismissedFor("Book", p)];
      }
      if (t === "checklist_Review") return dismissedFor("Review", p);
      return [];
    }
    return withDismissed(tasksFor(t, p));
  };

  const tasks = shownFor(tab, period).filter((x) => !(x.review && hiddenChecks.has(x.review.check)));
  const selected = tasks.find((t) => t.key === selectedKey) || null;
  const ALL_SECTIONS = [...TOP_SECTIONS, ...CLOSE_SECTIONS];
  const ownerCount = (who: Owner) => {
    if (who === "done") {
      if (!period) return 0;
      const doneTxns = done.filter((x) => inRange(x.date, period)).length;
      const dismissedCount = checkItems.filter((x) => Boolean(x.dismissed_at) && inRange(x.date, period)).length;
      return doneTxns + dismissedCount;
    }
    return ALL_SECTIONS.reduce((n, s) => n + (OPEN_WORK(s.tab) ? shownFor(s.tab, period, who).length : 0), 0);
  };
  const hasRightPane = true;
  const selectable = SELECTABLE.includes(tab);
  const hasAgentButton = AGENT_SECTIONS.includes(tab);
  const inClose = CLOSE_SECTIONS.some((s) => s.tab === tab);
  const closeCount = CLOSE_SECTIONS.reduce((n, s) => n + shownFor(s.tab, period).length, 0);
  const allChecked = tasks.length > 0 && tasks.every((t) => checked.has(t.key));
  const checkedTasks = tasks.filter((t) => checked.has(t.key));

  function toggleChecked(key: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function markPaid() {
    setSaving(true);
    try {
      for (const t of checkedTasks) {
        const [kind, id] = t.key.split("-");
        await (kind === "inv" ? payInvoice(id) : payBill(id));
      }
      onChanged(`Marked ${checkedTasks.length} as paid.`);
      setChecked(new Set());
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't mark selected items as paid.");
    } finally {
      setSaving(false);
    }
  }

  const label = period ? periodLabel(period).filter(Boolean).join(" ") : "";
  const closed = period ? isClosed(period) : false;
  const lockKeys = period && periods[0] ? monthKeys(period).filter((k) => k >= periods[0].key) : [];
  const canLock = lockKeys.length > 0;
  // Months still running or still to come, which need an extra confirmation.
  const unfinishedKeys = lockKeys.filter((k) => !periods.find((m) => m.key === k)?.ended);
  const isDateLocked = (d: string) =>
    periods.some((m) => m.closed && d >= m.start && d <= m.end);

  // Kira: the Locked Periods item counts the proposals waiting for this approver.
  const [proposals, setProposals] = useState(0);
  useEffect(() => {
    api<{ pending: number }>("/api/closed-period-requests/count").then((d) => setProposals(d.pending), () => setProposals(0));
  }, [nonce, tab]);
  const count = (t: string) => (t === "checklist_ClosedPeriodRequests" ? proposals : shownFor(t, period).length);

  const shortLabel = (p: Period) => {
    const [bold, rest] = periodLabel(p);
    return [p.type === "month" ? bold.slice(0, 3) : bold, rest].filter(Boolean).join(" ");
  };

  async function saveReviewItem(changes: Record<string, any>) {
    const t = selected?.review?.transaction;
    if (!t?.id) return;
    setSaving(true);
    try {
      const res = await updateTransaction(t.id, { ...changes, confirm: true });
      const others = res.propagated_count || 0;
      onChanged(others > 0 ? `Saved. Kira also updated ${others} matching transaction${others > 1 ? "s" : ""}.` : "Saved.");
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't save transaction.");
    } finally {
      setSaving(false);
    }
  }

  async function dismissSelected() {
    if (!selected?.review) return;
    try {
      await dismissReviewItem(selected.review.key);
      onChanged("Dismissed.");
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't dismiss item.");
    }
  }

  async function reopenSelected() {
    if (!selected?.review) return;
    try {
      await reopenReviewItem(selected.review.key);
      onChanged("Reopened.");
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't reopen item.");
    }
  }

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  async function bulkDismiss() {
    const keys = Array.from(bulk);
    try {
      await dismissReviewItems(keys);
      onChanged(`Dismissed ${plural(keys.length, "item")}.`);
      setBulk(new Set());
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't dismiss selected items.");
    }
  }

  async function bulkReopen() {
    const keys = Array.from(bulk);
    try {
      await reopenReviewItems(keys);
      onChanged(`Reopened ${plural(keys.length, "item")}.`);
      setBulk(new Set());
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't reopen selected items.");
    }
  }

  async function bulkSend() {
    const text = (bulkComment || "").trim();
    if (!text) return;
    const to = bulkAssign && bulkAssignee !== "" ? Number(bulkAssignee) : null;
    const keys = Array.from(bulk);
    try {
      for (const key of keys) {
        const it = checkItems.find((x) => x.key === key);
        if (it?.transaction?.id) await commentOnTransaction(it.transaction.id, { text, assignee_id: to });
        else await commentOnReviewItem(key, text, to);
      }
      onChanged(`Sent ${plural(keys.length, "message")}.`);
      setBulkComment(null);
      setBulk(new Set());
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't send comments.");
    }
  }

  async function doReassign(userId: number | null) {
    if (!reassign) return;
    try {
      await assignReviewItems(reassign, userId);
      onChanged(`Reassigned ${plural(reassign.length, "item")}.`);
      setReassign(null);
      setAssigneeQuery("");
      setBulk(new Set());
      setNonce((n) => n + 1);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't reassign items.");
    }
  }

  function selectTask(t: Task) {
    setSelectedKey(t.key);
    setCategory(t.txn?.category?.id ? String(t.txn.category.id) : "");
    setDepartment(t.txn?.department_id ? String(t.txn.department_id) : "");
    setLocation(t.txn?.location_id ? String(t.txn.location_id) : "");
  }

  async function confirmCategory() {
    if (!selected?.txn || !category) return;
    setSaving(true);
    try {
      const res = await updateTransaction(selected.txn.id, {
          category_account_id: Number(category),
          confirm: true,
          ...(departments.length ? { department_id: department ? Number(department) : null } : {}),
          ...(locations.length ? { location_id: location ? Number(location) : null } : {}),
        });
      const others = res.propagated_count || 0;
      onChanged(
        others > 0
          ? `Category saved. Kira also updated ${others} matching transaction${others > 1 ? "s" : ""}.`
          : "Category saved."
      );
      setSelectedKey(null);
      setNonce((n) => n + 1);
    } finally {
      setSaving(false);
    }
  }

  const NavRow = ({ s, nested }: { s: Section; nested?: boolean }) => {
    // Kira counts the Locked Periods proposals waiting for review like any other open work.
    const n = OPEN_WORK(s.tab) || s.tab === "checklist_ClosedPeriodRequests" ? count(s.tab) : 0;
    return (
      <a
        href={buildRoute(s.tab, period).url}
        className={`ck-nav-row ${nested ? "nested" : ""} ${s.tab === tab ? "active" : ""}`}
        onClick={(e) => {
          e.preventDefault();
          onGo(s.tab);
        }}
      >
        <s.Icon size={18} strokeWidth={1.5} />
        <span className="ck-nav-label">{s.label}</span>
        {n > 0 ? (
          <span className="ck-count">{n}</span>
        ) : (
          <span className={`ck-check ${nested ? "done" : ""}`}>
            <SvgCheck size={14} strokeWidth={2.5} />
          </span>
        )}
      </a>
    );
  };

  const Illustration = () => (
    <div className="ck-art" aria-hidden="true">
      {TAGS.map((t) => (
        <span
          key={t.text}
          style={{
            left: t.x - t.w / 2,
            top: t.y - 20,
            width: t.w,
            background: t.bg,
            color: t.c,
            transform: `rotate(${t.deg}deg)`,
          }}
        >
          {t.text}
        </span>
      ))}
    </div>
  );

  // Locking is only offered once nothing in this period still needs a decision.
  const blockers = (
    [
      ["Book", tasksFor("checklist_Book", period).length],
      ["Review", tasksFor("checklist_Review", period).length],
      ["Reconcile", tasksFor("checklist_Reconcile", period).length],
    ] as [string, number][]
  ).filter(([, n]) => n > 0);
  const openDecisions = blockers.length;
  const lockFlowOpen = owner === "me" || owner === "all";
  const showLocked = lockFlowOpen && period && tasks.length === 0 && tab !== "checklist_Close" && closed;
  const lockFlowApplies =
    lockFlowOpen && period && tasks.length === 0 && tab !== "checklist_Close" && canLock && !closed;
  const showAllSet = lockFlowApplies && openDecisions === 0;
  const showBlocked = lockFlowApplies && openDecisions > 0;

  return (
    <div className={`ck-grid ${hasRightPane ? "" : "no-right"}`}>
      <ConfettiBurst active={showConfetti} onDone={() => setShowConfetti(false)} />
      {bulk.size > 0 && (
        <div className="krc-bulkbar" role="toolbar" aria-label="Bulk actions">
          {bulkComment === null ? (
            <>
              {owner === "done" ? (
                <button type="button" className="krc-bulk-btn" onClick={bulkReopen}>
                  <RotateCcw size={16} strokeWidth={1.6} /> Reopen {plural(bulk.size, "item")}
                </button>
              ) : (
                <button type="button" className="krc-bulk-btn" onClick={bulkDismiss}>
                  <Ban size={16} strokeWidth={1.6} /> Dismiss {plural(bulk.size, "item")}
                </button>
              )}
              <button type="button" className="krc-bulk-btn" onClick={() => setBulkComment("")}>
                <CommentIcon size={16} strokeWidth={1.6} /> Comment
              </button>
              <span className="krc-bulk-gap" />
              <button type="button" className="krc-bulk-x" aria-label="Exit bulk select mode" onClick={() => setBulk(new Set())}>
                <CloseIcon size={16} />
              </button>
              <button type="button" className="krc-primary" onClick={() => setReassign(Array.from(bulk))}>
                Reassign {plural(bulk.size, "item")}
              </button>
            </>
          ) : (
            <>
              <input
                className="krc-bulk-input"
                placeholder="Add a comment…"
                autoFocus
                value={bulkComment}
                onChange={(e) => setBulkComment(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && bulkSend()}
              />
              <label className="krc-assign inline">
                <KiraCheckbox checked={bulkAssign} aria-label="Assign to" onChange={(checked) => setBulkAssign(checked)} /> Assign to
                <select value={bulkAssignee} onChange={(e) => setBulkAssignee(e.target.value === "" ? "" : Number(e.target.value))}>
                  {team.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="krc-bulk-gap" />
              <button type="button" className="krc-bulk-x" aria-label="Cancel comment" onClick={() => setBulkComment(null)}>
                <CloseIcon size={16} />
              </button>
              <button type="button" className="krc-primary" disabled={!bulkComment.trim()} onClick={bulkSend}>
                <SendIcon size={15} strokeWidth={1.8} /> Send {plural(bulk.size, "Message")}
              </button>
            </>
          )}
        </div>
      )}
      {reassign && (
        <div className="krc-reassign" role="dialog" aria-label="Reassign">
          <label className="krc-reassign-search">
            <SearchIcon size={15} strokeWidth={1.6} />
            <input placeholder="Find assignee…" autoFocus value={assigneeQuery} onChange={(e) => setAssigneeQuery(e.target.value)} />
            <button type="button" aria-label="Close" onClick={() => setReassign(null)}>
              <CloseIcon size={14} />
            </button>
          </label>
          {[{ id: null as number | null, name: ownerName === "" ? "Everyone" : `${ownerName} (me)` }, ...team.filter((u) => u.id !== currentUserId)]
            .filter((u) => !assigneeQuery || u.name.toLowerCase().includes(assigneeQuery.toLowerCase()))
            .map((u) => (
              <button type="button" key={String(u.id)} onClick={() => doReassign(u.id === null ? currentUserId : u.id)}>
                <span className="krc-avatar" style={{ width: 26, height: 26, background: "#5a4fa3", fontSize: 12 }}>
                  <span>{u.name.charAt(0)}</span>
                </span>
                {u.name}
              </button>
            ))}
        </div>
      )}
      <aside className="ck-pane ck-left">
        <div className="ck-owner-wrap" ref={ownerRef}>
          <button type="button" className="ck-owner" onClick={() => setOwnerMenu((v) => !v)}>
            <span className="ck-owner-avatar">{ownerName.charAt(0)}</span>
            <span className="ck-owner-text">
              <b>{ownerName}</b>
              <small>{OWNER_LABELS[owner]}</small>
            </span>
            <span className="ck-owner-caret" />
          </button>
          {ownerMenu && (
            <div className="ck-owner-menu">
              <div className="ck-owner-user">
                <div>
                  <span className="ck-owner-avatar big">{ownerName.charAt(0)}</span>
                  {ownerName}
                </div>
              </div>
              {(["all", "me", "team"] as Owner[]).map((who) => (
                <button
                  type="button"
                  key={who}
                  className={owner === who ? "active" : ""}
                  onClick={() => {
                    setOwner(who);
                    setOwnerMenu(false);
                  }}
                >
                  {OWNER_LABELS[who]}
                  <i className={owner === who ? "on" : ""}>{ownerCount(who)}</i>
                </button>
              ))}
              <button
                type="button"
                className={`ck-owner-done ${owner === "done" ? "active" : ""}`}
                onClick={() => {
                  setOwner("done");
                  setOwnerMenu(false);
                }}
              >
                Done
              </button>
            </div>
          )}
        </div>
        <nav className="ck-nav">
          {TOP_SECTIONS.map((s) => (
            <NavRow key={s.tab} s={s} />
          ))}
          <div className="ck-close-group">
            <button
              type="button"
              className={`ck-close-head ${inClose ? "" : "collapsed"}`}
              onClick={() => onGo("checklist_Book")}
            >
              <SvgBookEdit size={18} strokeWidth={1.5} />
              <span className="ck-nav-label">Close</span>
              {!inClose &&
                (closeCount > 0 ? (
                  <span className="ck-count">{closeCount}</span>
                ) : (
                  <span className="ck-check done">
                    <SvgCheck size={14} strokeWidth={2.5} />
                  </span>
                ))}
            </button>
            {inClose && (
              <div className="ck-close-body">
                {CLOSE_SECTIONS.map((s) => (
                  <NavRow key={s.tab} s={s} nested />
                ))}
              </div>
            )}
          </div>
        </nav>
      </aside>

      {tab === "checklist_ClosedPeriodRequests" ? (
        <LockedPeriodsReview onChanged={onChanged} onError={(m) => onError?.(m)} onOpenTransaction={onInspectTxn} />
      ) : (
      <>
      <section className="ck-pane ck-center">
        <header className={`ck-center-head ${hasAgentButton ? "tall" : ""}`}>
          <div className="ck-center-title">
            <section.Icon size={20} strokeWidth={1.5} />
            {section.title}
          </div>
          {(tab === "checklist_Book" || tab === "checklist_Review") && (
            <div className="krc-filter-wrap">
              <button type="button" className="krc-funnel" aria-label="Filter quality control groups" onClick={() => setCheckFilter((v) => !v)}>
                <FilterIcon size={18} strokeWidth={1.5} />
              </button>
              {checkFilter && (
                <div className="krc-filter-pop" role="dialog" aria-label="Filter">
                  <header>
                    Filter
                    <button type="button" aria-label="Close filter" onClick={() => setCheckFilter(false)}>
                      <CloseIcon size={16} />
                    </button>
                  </header>
                  <label>
                    <span>
                      Show dismissed
                      <small>Include dismissed items to review or reopen</small>
                    </span>
                    <KiraCheckbox
                      checked={showDismissed}
                      aria-label="Show dismissed"
                      onChange={(v) => setShowDismissed(v)}
                    />
                  </label>
                  {Array.from(new Map(shownFor(tab, period).filter((x) => x.review).map((x) => [x.review!.check, x.review!.check_title])).entries()).map(
                    ([check, title]) => {
                      const n = shownFor(tab, period).filter((x) => x.review?.check === check).length;
                      return (
                        <label key={check}>
                          <span>
                            {title}
                            <small>
                              {n} item{n === 1 ? "" : "s"}
                            </small>
                          </span>
                          <KiraCheckbox
                            checked={!hiddenChecks.has(check)}
                            aria-label={`Toggle ${title}`}
                            onChange={() =>
                              setHiddenChecks((h) => {
                                const next = new Set(h);
                                next.has(check) ? next.delete(check) : next.add(check);
                                return next;
                              })
                            }
                          />
                        </label>
                      );
                    }
                  )}
                  <button
                    type="button"
                    className="krc-clear"
                    disabled={!hiddenChecks.size && !showDismissed}
                    onClick={() => {
                      setHiddenChecks(new Set());
                      setShowDismissed(false);
                    }}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}
          {hasAgentButton && (
            <button
              type="button"
              className="ck-instructions"
              onClick={() => {
                const targetGroup = tab === "checklist_Review" ? "review" : "book";
                const firstCheck =
                  tasks.find((t) => t.review)?.review?.check ||
                  checkItems.find((x) => x.group.toLowerCase() === targetGroup)?.check ||
                  (targetGroup === "review" ? "material_expense" : "uncategorized");
                onOpenCheck(firstCheck, targetGroup);
              }}
            >
              <SvgSettings01 size={18} strokeWidth={1.5} /> Edit Agent Instructions
            </button>
          )}
        </header>

        <div className="ck-center-body">
          {(period || selectable) && (
            <div className="ck-periods">
              {selectable && (
                <label className="ck-select-all">
                  <KiraCheckbox
                    aria-label="Select all tasks"
                    checked={allChecked}
                    indeterminate={!allChecked && checked.size > 0}
                    onChange={() =>
                      setChecked(allChecked ? new Set() : new Set(tasks.map((t) => t.key)))
                    }
                  />
                </label>
              )}
              {!period && <span className="ck-rule" />}
              {period && (
              <>
              <div className="ck-type">
                <button type="button" onClick={() => setTypeMenu((v) => !v)}>
                  {{ month: "Monthly", quarter: "Quarterly", year: "Yearly" }[period.type]}
                  <ChevronDown size={18} strokeWidth={1.7} />
                </button>
                {typeMenu && (
                  <div className="kira-date-menu ck-type-menu">
                    {(
                      [
                        ["month", "Monthly"],
                        ["quarter", "Quarterly"],
                        ["year", "Yearly"],
                      ] as const
                    ).map(([t, text]) => (
                      <button
                        type="button"
                        key={t}
                        onClick={() => {
                          setTypeMenu(false);
                          onGo(tab, convertPeriod(period, t));
                        }}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="ck-pills">
                <button
                  type="button"
                  className="ck-arrow"
                  aria-label="Previous period"
                  onClick={() => onGo(tab, stepPeriod(period, -1))}
                >
                  <ChevronLeft size={20} />
                </button>
                {pillWindow(period, 3).map((p) => (
                  <a
                    key={periodKey(p)}
                    className={`ck-pill ${comparePeriods(p, period) === 0 ? "active" : ""}`}
                    href={buildRoute(tab, p).url}
                    onClick={(e) => {
                      e.preventDefault();
                      onGo(tab, p);
                    }}
                  >
                    <span>{shortLabel(p)}</span>
                    <i>{shownFor(tab, p).length}</i>
                  </a>
                ))}
                <button
                  type="button"
                  className="ck-arrow"
                  aria-label="Next period"
                  disabled={comparePeriods(period, currentPeriod(period.type)) >= 0}
                  onClick={() => onGo(tab, stepPeriod(period, 1))}
                >
                  <ChevronRight size={20} />
                </button>
              </div>
              </>
              )}
            </div>
          )}

          {checkedTasks.length > 0 && (
            <div className="ck-bulk">
              <span>{checkedTasks.length} selected</span>
              {tab === "checklist_BillsAndInvoices" && (
                <button type="button" className="ck-lock small" disabled={saving} onClick={markPaid}>
                  Mark as Paid
                </button>
              )}
              {tab === "checklist_Reconcile" && (
                <button type="button" className="ck-lock small" onClick={() => onGo("reconciliations")}>
                  Open Reconciliations
                </button>
              )}
            </div>
          )}

          {loading && tasks.length === 0 ? (
            <div className="p-5" aria-busy="true">
              <SkeletonListRows rows={6} />
            </div>
          ) : tasks.length > 0 && tasks.every((t) => Boolean(t.review)) ? (
            <ReviewItemList
              items={tasks.map((t) => t.review!)}
              accounts={accounts}
              selectedKey={selectedKey}
              onSelect={(it) => setSelectedKey(it.key)}
              onOpenCheck={(check, group) => onOpenCheck(check, group.toLowerCase())}
              checked={bulk}
              onCheck={(keys, on) =>
                setBulk((b) => {
                  const next = new Set(b);
                  keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
                  return next;
                })
              }
            />
          ) : tasks.length > 0 ? (
            <div className="ck-tasks">
              {tasks.map((t) => (
                <div
                  key={t.key}
                  role="button"
                  tabIndex={hasRightPane ? 0 : -1}
                  className={`ck-task ${selectedKey === t.key ? "active" : ""} ${hasRightPane ? "" : "static"}`}
                  onClick={() => hasRightPane && selectTask(t)}
                  onKeyDown={(e) => {
                    if (hasRightPane && e.key === "Enter") selectTask(t);
                  }}
                >
                  {selectable && (
                    <KiraCheckbox
                      wrapperClassName="ck-task-check"
                      aria-label={`Select ${t.title}`}
                      checked={checked.has(t.key)}
                      onChange={() => toggleChecked(t.key)}
                    />
                  )}
                  <span className="ck-task-text">
                    <b>{t.title}</b>
                    <small>{t.sub}</small>
                  </span>
                  {t.amount !== undefined && (
                    <span className="ck-task-amount">{fmtCurrency(t.amount)}</span>
                  )}
                  {t.reopen && isAdmin && (
                    <button
                      type="button"
                      className="ck-instructions compact"
                      onClick={() =>
                        onSetLocked(
                          [t.reopen!.key],
                          false,
                          new Date(`${t.reopen!.start}T00:00:00`).toLocaleDateString("en-US", {
                            month: "long",
                            year: "numeric",
                          })
                        )
                      }
                    >
                      Reopen Period
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="ck-empty">
              <Illustration />
              {showLocked ? (
                <>
                  <p className="ck-empty-title">{label} is locked</p>
                  {isAdmin ? (
                    <>
                      <p className="ck-empty-text">Its transactions can't be changed unless you reopen it.</p>
                      <button
                        type="button"
                        className="ck-lock"
                        onClick={() => onSetLocked(lockable(period!).map((m) => m.key), false, label)}
                      >
                        Reopen Period
                      </button>
                    </>
                  ) : (
                    <p className="ck-empty-text">Its transactions can't be changed. Ask an admin if it needs reopening.</p>
                  )}
                </>
              ) : showBlocked ? (
                <>
                  <p className="ck-empty-title">Nothing left in {section.title}</p>
                  <p className="ck-empty-text">
                    Before locking {label}, finish{" "}
                    {blockers.map(([name, n]) => `${name} (${n})`).join(", ")}.
                  </p>
                </>
              ) : showAllSet && confirmingLock ? (
                <div className="ck-confirm" role="alertdialog" aria-label="Lock early">
                  <p className="ck-empty-title">{label} isn't over yet</p>
                  <p className="ck-empty-text">
                    Locking now blocks anything new dated in{" "}
                    {unfinishedKeys
                      .map((k) =>
                        new Date(`${k}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })
                      )
                      .join(" and ")}
                    , including bank feed syncs, added transactions and payments, until an admin reopens it.
                  </p>
                  <div className="ck-confirm-actions">
                    <button type="button" className="ck-instructions compact" onClick={() => setConfirmingLock(false)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="ck-lock small"
                      onClick={() => {
                        setConfirmingLock(false);
                        setShowConfetti(true);
                        onSetLocked(lockKeys, true, label, true);
                      }}
                    >
                      Lock Anyway
                    </button>
                  </div>
                </div>
              ) : showAllSet ? (
                <>
                  <p className="ck-empty-title">All set! Ready to lock?</p>
                  <p className="ck-empty-text">Lock {label} so its transactions can't be changed unless it's reopened.</p>
                  <button
                    type="button"
                    className="ck-lock"
                    onClick={() => {
                      if (unfinishedKeys.length > 0) setConfirmingLock(true);
                      else {
                        setShowConfetti(true);
                        onSetLocked(lockKeys, true, label);
                      }
                    }}
                  >
                    Lock Period
                  </button>
                </>
              ) : (
                <>
                  <p className="ck-empty-title">No tasks assigned to you</p>
                  <p className="ck-empty-text">Tasks assigned to you will appear here</p>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {hasRightPane && (
      <aside className={`ck-pane ck-right ${selected?.review ? "krc-right" : ""}`}>
        {selected?.thread ? (
          <AssignedThread
            key={selected.thread.id}
            thread={selected.thread}
            onChanged={() => setNonce((n) => n + 1)}
            onError={(m) => onError?.(m)}
          />
        ) : selected?.review ? (
          <ReviewItemDetail
            key={selected.review.key}
            item={selected.review}
            accounts={accounts}
            parties={parties}
            departments={departments}
            locations={locations}
            locked={selected.review.transaction ? isDateLocked(selected.review.transaction.date) : false}
            saving={saving}
            onSave={saveReviewItem}
            onDismiss={dismissSelected}
            onReopen={selected.review.dismissed_at ? reopenSelected : undefined}
            onOpenTransaction={onInspectTxn}
            onOpenCategory={(id) => onOpenCategory?.(id)}
            onOpenParty={(id) => onOpenParty?.(id)}
            onReassign={() => setReassign([selected.review!.key])}
            team={team}
            userName={ownerName}
            onMessage={(m) => onChanged(m)}
            onRefresh={() => setNonce((n) => n + 1)}
          />
        ) : (
        <>
        <header className={`ck-right-head ${selected ? "selected" : ""}`}>
          <span className="ck-right-icon">
            <section.Icon size={30} strokeWidth={1.4} />
          </span>
          <span className="ck-right-text">
            <b>{selected ? selected.title : section.title}</b>
            <small>{selected ? selected.sub : "Select a task to get started"}</small>
          </span>
        </header>
        <div className="ck-right-body">
          {!selected ? (
            <div className="ck-detail muted">
              {tasks.length === 0 ? "No tasks to display…" : `${tasks.length} task${tasks.length > 1 ? "s" : ""} to review`}
            </div>
          ) : (
            <div className="ck-detail">
              {selected.amount !== undefined && (
                <div className="ck-detail-amount">{fmtCurrency(selected.amount)}</div>
              )}

              {selected.txn && (
                <>
                  <dl className="ck-facts">
                    <dt>Statement</dt>
                    <dd>{selected.txn.raw_description}</dd>
                    {selected.txn.ai_reason && (
                      <>
                        <dt>Why it's here</dt>
                        <dd>{selected.txn.ai_reason}</dd>
                      </>
                    )}
                  </dl>
                  {isDateLocked(selected.txn.date) ? (
                    <p className="ck-locked-note">This transaction is in a locked period.</p>
                  ) : (
                    <>
                      <label className="ck-field">
                        Category
                        <select value={category} onChange={(e) => setCategory(e.target.value)}>
                          <option value="">Choose a category…</option>
                          {accounts
                            .filter((a) => a.subtype !== "suspense")
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} · {a.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      {departments.length > 0 && (
                        <label className="ck-field">
                          Department
                          <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                            <option value="">No Department</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {locations.length > 0 && (
                        <label className="ck-field">
                          Location
                          <select value={location} onChange={(e) => setLocation(e.target.value)}>
                            <option value="">No Location</option>
                            {locations.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <button
                        type="button"
                        className="ck-lock full"
                        disabled={!category || saving}
                        onClick={confirmCategory}
                      >
                        Confirm Category
                      </button>
                    </>
                  )}
                  <button type="button" className="ck-link" onClick={() => onInspectTxn(selected.txn.id)}>
                    View full details
                  </button>
                </>
              )}

              {selected.recon && (
                <>
                  <dl className="ck-facts">
                    <dt>Status</dt>
                    <dd>{RECON_TEXT[selected.recon.status]}</dd>
                    <dt>Ledger balance</dt>
                    <dd>{fmtCurrency(selected.recon.book_balance)}</dd>
                    <dt>Statement</dt>
                    <dd>
                      {selected.recon.statement_balance === null
                        ? "Not entered yet"
                        : fmtCurrency(selected.recon.statement_balance)}
                    </dd>
                  </dl>
                  <button
                    type="button"
                    className="ck-lock full"
                    onClick={() => onOpenReconciliation(selected.recon.account_id, selected.recon.month)}
                  >
                    {selected.recon.status === "not_started" ? "Start Reconciliation" : "Open Reconciliation"}
                  </button>
                </>
              )}

              {selected.detail && (
                <dl className="ck-facts">
                  {selected.detail.map(([k, v]) => (
                    <React.Fragment key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              )}

              {selected.link && (
                <button type="button" className="ck-lock full" onClick={() => onGo(selected.link!.tab)}>
                  {selected.link.label}
                </button>
              )}

            </div>
          )}
        </div>
        </>
        )}
      </aside>
      )}
      </>
      )}
    </div>
  );
};
