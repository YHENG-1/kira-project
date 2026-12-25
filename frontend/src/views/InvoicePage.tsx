import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SvgAlertTriangle,
  SvgAttachment01,
  SvgCalendarCheck01,
  SvgCalendar,
  SvgCheck,
  SvgChevronDown,
  SvgChevronRight,
  SvgClock,
  SvgDollarTransaction,
  SvgDotsVerticalSolid,
  SvgEdit02,
  SvgFilePlus02,
  SvgArrowNarrowLeft,
  SvgHome02,
  SvgInvoicing,
  SvgMessageChatSquare,
  SvgMessageSquare02,
  SvgMessageTextSquare02,
  SvgPalette,
  SvgPlus,
  SvgRefreshCcw02,
  SvgSend01,
  SvgSend03Solid,
  SvgStarsGradient,
  SvgTag01,
  SvgTagDollar,
  SvgTrash01,
  SvgUser01,
  SvgXClose,
} from "../components/KiraIcons";
import "../invoices.css";
import { buildInvoiceRoute } from "../routing";
import { api, fmtCurrency } from "../api";
import {
  approveInvoice,
  commentOnInvoice,
  createInvoice,
  deleteInvoice,
  duplicateInvoice,
  getInvoice,
  listInvoices,
  listParties,
  payInvoice,
  returnInvoiceToDraft,
  sendInvoice,
  updateInvoice,
  voidInvoice,
} from "../graphql/books";
import { AlertModal, KiraButton, ToggleButtons } from "../components/KiraUI";
import { InvoiceProfileModal } from "../components/InvoiceProfileModal";
import { getInvoiceProfile, type InvoiceProfile } from "../graphql/settings";
import { SkeletonPageCard } from "../components/Skeleton";

interface InvoiceLineState {
  item: string;
  /** The Products & Services item this line was picked from; typing a different name drops it. */
  product_id?: number | null;
  description: string;
  qty: string;
  unit_price: string;
  account_id: string;
  discount_type: "" | "percentage" | "fixed";
  discount_value: string;
  discount_label: string;
  showNote?: boolean;
  showCat?: boolean;
  showDisc?: boolean;
}

const AVATAR_PALETTE = [
  "#6685dc",
  "#96895a",
  "#806954",
  "#00a69c",
  "#dc812d",
  "#5e5be9",
];

const BRAND_SWATCHES = [
  { id: "navy", bg: "#0c2a66", css: "#0c2a66" },
  {
    id: "lagoon",
    bg: "#3c7f99",
    css: "linear-gradient(112deg, #b98a90 0%, #8b8fa0 22%, #3c8fa6 44%, #1aa9bd 68%, #158ea3 100%)",
  },
  { id: "royal", bg: "#1d4ed8", css: "#1d4ed8" },
  { id: "indigo", bg: "#5264e8", css: "#5264e8" },
  { id: "magenta", bg: "#a21caf", css: "linear-gradient(135deg, #c026d3 0%, #6366f1 100%)" },
  { id: "espresso", bg: "#574133", css: "linear-gradient(135deg, #785540 0%, #291d16 100%)" },
  { id: "teal", bg: "#0f766e", css: "linear-gradient(135deg, #2dd4bf 0%, #0f4c5c 100%)" },
];

const avatarColor = (name: string) => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
};

const isoOffset = (baseIso: string, days: number) => {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
};

const daysBetween = (startIso: string, endIso: string) => {
  if (!startIso || !endIso) return null;
  const a = Date.parse(`${startIso}T00:00:00Z`);
  const b = Date.parse(`${endIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
};

const fmtMoney2 = (val: number | string) => {
  const n = Number(val || 0);
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `-RM ${abs}` : `RM ${abs}`;
};

const fmtLongDate = (iso: string, longMonth = false) => {
  if (!iso) return "";
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString("en-US", {
    month: longMonth ? "long" : "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
};

const computeLineAmounts = (line: InvoiceLineState) => {
  const q = parseFloat(line.qty || "0") || 0;
  const p = parseFloat(line.unit_price || "0") || 0;
  const gross = Math.round(q * p * 100) / 100;
  const val = Math.max(0, parseFloat(line.discount_value || "0") || 0);
  let lineDisc = 0;
  if (line.discount_type === "percentage" && val > 0) {
    lineDisc = Math.round(gross * (Math.min(100, val) / 100) * 100) / 100;
  } else if (line.discount_type === "fixed" && val > 0) {
    lineDisc = Math.min(gross, Math.round(val * 100) / 100);
  }
  const net = Math.max(0, Math.round((gross - lineDisc) * 100) / 100);
  return { gross, lineDisc, net };
};

// Kira' activity time: "a year ago", "3 days ago", "just now".
const relTime = (iso?: string) => {
  if (!iso) return "";
  // Kira stores activity times in UTC without a zone suffix.
  const t = Date.parse(iso.length <= 10 ? `${iso}T00:00:00Z` : /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(t)) return iso;
  const sec = Math.max(0, (Date.now() - t) / 1000);
  const steps: [number, string][] = [
    [31536000, "year"],
    [2592000, "month"],
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  for (const [n, unit] of steps) {
    const v = Math.floor(sec / n);
    if (v >= 1) return v === 1 ? `${unit === "hour" ? "an" : "a"} ${unit} ago` : `${v} ${unit}s ago`;
  }
  return "just now";
};

const fmtShortDay = (iso: string) => {
  const dt = new Date(`${(iso || "").slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(dt.getTime())
    ? iso
    : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

const emailMemoFor = (customer: string) =>
  `Hi ${customer} ,\n\nHere is your invoice! We appreciate your prompt payment using your preferred method.\n\nThanks for your business!`;

const SvgLightbulb = ({ size = 17 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2v1m-9 9H2m3.5-6.5-.6-.6m14.2.6.6-.6M22 12h-1M10 13.5h4M12 13.5v5M15.5 16.874a6 6 0 1 0-7 0V18.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C10.02 22 10.58 22 11.7 22h.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874c.218-.428.218-.988.218-2.108z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const SvgIcon = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const D_EYE =
  "M2.42 12.713c-.136-.215-.204-.323-.242-.49a1.173 1.173 0 0 1 0-.446c.038-.167.106-.274.242-.49C3.546 9.505 6.895 5 12 5s8.455 4.505 9.58 6.287c.137.215.205.323.243.49.029.125.029.322 0 .446-.038.167-.106.274-.242.49C20.455 14.495 17.105 19 12 19c-5.106 0-8.455-4.505-9.58-6.287M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6";
const D_CHECK_CIRCLE = "m7.5 12 3 3 6-6m5.5 3c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10";
const D_SLASH_CIRCLE = "m4.93 4.93 14.14 14.14M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10";
const D_COPY =
  "M5 15c-.932 0-1.398 0-1.765-.152a2 2 0 0 1-1.083-1.083C2 13.398 2 12.932 2 12V5.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C3.52 2 4.08 2 5.2 2H12c.932 0 1.398 0 1.765.152a2 2 0 0 1 1.083 1.083C15 3.602 15 4.068 15 5m-2.8 17h6.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 20.48 22 19.92 22 18.8v-6.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 9 19.92 9 18.8 9h-6.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C9 10.52 9 11.08 9 12.2v6.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C10.52 22 11.08 22 12.2 22";
const D_LINK =
  "m12.708 18.364-1.415 1.414a5 5 0 1 1-7.07-7.07l1.413-1.415m12.728 1.414 1.414-1.414a5 5 0 0 0-7.07-7.071l-1.415 1.414M8.5 15.5l7-7";
const D_DOWNLOAD = "M21 15v1.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V15m14-5-5 5m0 0-5-5m5 5V3";
const D_INFO = "M12 16v-4m0-4h.01M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10";
const D_COPY_DOC =
  "M16 4c.93 0 1.395 0 1.776.102a3 3 0 0 1 2.122 2.122C20 6.605 20 7.07 20 8v9.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 22 16.88 22 15.2 22H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 19.72 4 18.88 4 17.2V8c0-.93 0-1.395.102-1.776a3 3 0 0 1 2.122-2.122C6.605 4 7.07 4 8 4m1.6 2h4.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C16 5.24 16 4.96 16 4.4v-.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C15.24 2 14.96 2 14.4 2H9.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C8 2.76 8 3.04 8 3.6v.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C8.76 6 9.04 6 9.6 6";
const D_DUPLICATE =
  "M8 8V5.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C9.52 2 10.08 2 11.2 2h7.6c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874C22 3.52 22 4.08 22 5.2v7.6c0 1.12 0 1.68-.218 2.108a2 2 0 0 1-.874.874C20.48 16 19.92 16 18.8 16H16M5.2 22h7.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C16 20.48 16 19.92 16 18.8v-7.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.48 8 13.92 8 12.8 8H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 9.52 2 10.08 2 11.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 22 4.08 22 5.2 22";
const D_ROWS_BASIC = "M3 12h18";
const D_ROWS_DETAIL = "M3 9h18M3 15h18M6.8 3h10.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C22 5.28 22 6.12 22 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C19.72 21 18.88 21 17.2 21H6.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C2 19.72 2 18.88 2 17.2V7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C4.28 3 5.12 3 6.8 3";
const D_ROWS_JOURNAL = "M3 9h18M9 21V9m-2.2 12h10.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 18.72 21 17.88 21 16.2V7.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 3 17.88 3 16.2 3H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 5.28 3 6.12 3 7.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 21 6.12 21 7.8 21";

const SvgBuilding02Inline = () => (
  <SvgIcon
    size={14}
    d="M7.5 11H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 11.76 3 12.04 3 12.6V21m13.5-10h2.9c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C21 11.76 21 12.04 21 12.6V21m-4.5 0V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.98 3 14.42 3 13.3 3h-2.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C7.5 4.52 7.5 5.08 7.5 6.2V21M22 21H2M11 7h2m-2 4h2m-2 4h2"
  />
);
const SvgPinInline = () => (
  <SvgIcon
    size={14}
    d="M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6m0 9c4-4 8-7.582 8-12a8 8 0 1 0-16 0c0 4.418 4 8 8 12"
  />
);

const statusChip = (status?: string) => {
  switch (status) {
    case "paid":
      return { label: "Paid", cls: "paid" };
    case "overdue":
      return { label: "Overdue", cls: "overdue" };
    case "sent":
      return { label: "Sent", cls: "sent" };
    case "approved":
      return { label: "Approved", cls: "approved" };
    case "voided":
      return { label: "Voided", cls: "voided" };
    default:
      return { label: "Draft", cls: "draft" };
  }
};

export function InvoicePage({
  target,
  companyName,
  accounts,
  today,
  onBack,
  onOpenInvoice,
  onOpenCustomer,
  onChanged,
  onError,
  onHome,
  onOpenConnections,
}: {
  target: "new" | number;
  companyName: string;
  accounts: any[];
  today: string;
  onBack: () => void;
  onOpenInvoice: (id: number) => void;
  onOpenCustomer?: (partyId: number) => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
  onHome?: () => void;
  onOpenConnections?: () => void;
}) {
  const isNew = target === "new";
  const [invoice, setInvoice] = useState<any | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [busy, setBusy] = useState(false);

  const [customers, setCustomers] = useState<any[]>([]);
  const [allInvoices, setAllInvoices] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [catalogDiscounts, setCatalogDiscounts] = useState<any[]>([]);

  const [displayCompany, setDisplayCompany] = useState(companyName || "Acme Robotics");
  const [profile, setProfile] = useState<InvoiceProfile | null>(null);
  const [profileOpen, setProfileOpen] = useState(
    () => new URLSearchParams(window.location.search).get("edit-profile") === "true"
  );
  const [customerName, setCustomerName] = useState("");
  const [customerPicked, setCustomerPicked] = useState(false);
  const [custComboOpen, setCustComboOpen] = useState(false);
  const [itemComboIdx, setItemComboIdx] = useState<number | null>(null);
  const [priceFocusIdx, setPriceFocusIdx] = useState<number | null>(null);

  const [number, setNumber] = useState("");
  const [numberEdited, setNumberEdited] = useState(false);
  const [reference, setReference] = useState("");
  const realToday = new Date().toISOString().slice(0, 10);
  const [issueDate, setIssueDate] = useState(isNew ? realToday : (today || realToday));
  const [dueDate, setDueDate] = useState(isoOffset(isNew ? realToday : (today || realToday), 30));
  const [memo, setMemo] = useState("");
  const [lines, setLines] = useState<InvoiceLineState[]>([]);
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountLabel, setDiscountLabel] = useState("");
  const [discountAmount, setDiscountAmount] = useState("0");

  const [sideTab, setSideTab] = useState<"payment" | "email" | "insights" | "comments" | "activity">("insights");
  // Kira' Send page (same URL): Email Invoice preview + "Email & Memo".
  const [sendOpen, setSendOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [recipientDraft, setRecipientDraft] = useState("");
  const [ccOpen, setCcOpen] = useState(false);
  const [bccOpen, setBccOpen] = useState(false);
  const [ccText, setCcText] = useState("");
  const [bccText, setBccText] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMemo, setEmailMemo] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [payMemo, setPayMemo] = useState("");
  const [commentText, setCommentText] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [brandId, setBrandId] = useState("navy");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  // Create Invoice's ⋮ › Delete…: Kira' "Delete Invoice?" for the unsaved draft (discards it).
  const [discardConfirm, setDiscardConfirm] = useState(false);
  // Save & Preview on Create Invoice: the new draft opens in Preview once its own page has loaded.
  const previewAfterSave = useRef<number | null>(null);
  const [payModal, setPayModal] = useState(false);
  const [payDate, setPayDate] = useState(today || new Date().toISOString().slice(0, 10));
  const [payAcctId, setPayAcctId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [voidModal, setVoidModal] = useState(false);
  const [voidDate, setVoidDate] = useState(today || new Date().toISOString().slice(0, 10));
  const [voidReason, setVoidReason] = useState("");
  // Kira opens Invoice Details on the detailed line item view.
  const [detailsViewAs, setDetailsViewAs] = useState<"basic" | "detailed" | "journal">("detailed");
  const [newProductModalIdx, setNewProductModalIdx] = useState<number | null>(null);
  const [newProdName, setNewProdName] = useState("");
  const [newProdPrice, setNewProdPrice] = useState("250");
  const [newProdCatId, setNewProdCatId] = useState("");
  const [newDiscModalIdx, setNewDiscModalIdx] = useState<number | "invoice" | null>(null);
  const [newDiscName, setNewDiscName] = useState("");
  const [newDiscType, setNewDiscType] = useState<"percentage" | "fixed">("percentage");
  const [newDiscRate, setNewDiscRate] = useState("10");

  // The Invoice Profile invoices are sent from (Kira' company pill opens its modal).
  useEffect(() => {
    getInvoiceProfile().then(setProfile).catch(() => setProfile(null));
  }, []);

  const setProfileParam = (on: boolean) => {
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("edit-profile", "true");
    else url.searchParams.delete("edit-profile");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  };
  const openProfile = () => {
    setProfileOpen(true);
    setProfileParam(true);
  };
  const closeProfile = () => {
    setProfileOpen(false);
    setProfileParam(false);
  };
  const profileLines = profile
    ? [
        profile.email,
        "",
        profile.address_line_1,
        profile.address_line_2,
        [profile.city, [profile.state, profile.zip_code].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      ]
    : [];

  const custWrapRef = useRef<HTMLDivElement | null>(null);
  const itemsWrapRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const custInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDisplayCompany(profile?.company_name || companyName || "Acme Robotics");
  }, [companyName, profile]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (custWrapRef.current && !custWrapRef.current.contains(e.target as Node)) {
        setCustComboOpen(false);
      }
      if (itemsWrapRef.current && !itemsWrapRef.current.contains(e.target as Node)) {
        setItemComboIdx(null);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setSplitMenuOpen(false);
        setSendMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);

  const revenueAccounts = useMemo(() => {
    const rev = accounts.filter((a) => a.type === "revenue" && a.active !== false);
    return rev.length ? rev : accounts.filter((a) => a.active !== false);
  }, [accounts]);

  const cashAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => (a.subtype === "bank" || a.subtype === "credit_card") && a.active !== false
      ),
    [accounts]
  );

  // Kira pre-selects the bank account in Mark as Paid's "Pay In Category".
  useEffect(() => {
    if (payModal && !payAcctId && cashAccounts[0]) setPayAcctId(String(cashAccounts[0].id));
  }, [payModal, payAcctId, cashAccounts]);

  const defaultRevId = useMemo(() => {
    const enterprise = revenueAccounts.find((a) => a.code === "4100") || revenueAccounts[0];
    return enterprise ? String(enterprise.id) : "";
  }, [revenueAccounts]);

  const nextAutoNumber = useMemo(() => {
    let maxNum = 1000;
    for (const inv of allInvoices) {
      const m = String(inv.number || "").match(/(\d+)/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `INV-${maxNum + 1}`;
  }, [allInvoices]);

  const hydrateFromInvoice = (inv: any) => {
    setInvoice(inv);
    const cname = inv.customer || "";
    setCustomerName(cname);
    setCustomerPicked(Boolean(cname));
    setNumber(inv.number || "");
    setReference(inv.reference || "");
    setIssueDate(inv.issue_date || today);
    setDueDate(inv.due_date || today);
    setMemo(inv.memo || "");
    const rawLines = Array.isArray(inv.lines) && inv.lines.length
      ? inv.lines
      : [
          {
            item: inv.memo || "Services",
            description: inv.memo || "",
            qty: 1,
            unit_price: Number(inv.subtotal ?? inv.amount ?? 0),
            account_id: inv.revenue_account_id || Number(defaultRevId || 0),
          },
        ];
    setLines(
      rawLines.map((l: any) => ({
        item: String(l.item || ""),
        product_id: l.product_id ?? null,
        description: String(l.description || ""),
        qty: String(l.qty ?? 1),
        unit_price: String(l.unit_price ?? 0),
        account_id: String(l.account_id || defaultRevId || ""),
        discount_type: l.discount_type === "percentage" || l.discount_type === "fixed" ? l.discount_type : "",
        discount_value: String(l.discount_value ?? 0),
        discount_label: String(l.discount_label || ""),
        showNote: Boolean(l.description),
        showCat: false,
        showDisc: Boolean(l.discount_type && Number(l.discount_value || 0) > 0),
      }))
    );
    const lineDiscSum = rawLines.reduce((s: number, l: any) => s + Number(l.discount || 0), 0);
    const invLevelDisc = Math.max(0, Math.round((Number(inv.discount || 0) - lineDiscSum) * 100) / 100);
    setShowDiscount(invLevelDisc > 0 || Boolean(inv.discount_label));
    setDiscountLabel(inv.discount_label || "");
    setDiscountAmount(String(invLevelDisc));
    // Kira' Mark as Paid date starts on today, never before the invoice date.
    const base = today || new Date().toISOString().slice(0, 10);
    setPayDate(inv.issue_date && inv.issue_date > base ? inv.issue_date : base);
    setPayRef("");
    setPayMemo("");
    setVoidDate(base);
    setVoidReason("");
    setDetailsViewAs("detailed");
    setSendOpen(false);
    setRecipients(inv.customer_email ? [inv.customer_email] : []);
    setRecipientDraft("");
    setEmailMemo(emailMemoFor(cname || "there"));
    if (inv.status !== "draft") {
      setPreviewOpen(true);
      setSideTab("payment");
    } else if (previewAfterSave.current === inv.id) {
      previewAfterSave.current = null;
      if (!inv.memo) {
        setMemo(
          `Hi ${cname || "there"},\n\nHere is your invoice! We appreciate your prompt payment using your preferred method.\n\nThanks for your business!`
        );
      }
      setPreviewOpen(true);
      setSideTab("insights");
    } else {
      setPreviewOpen(false);
      setSideTab((t) => (t === "payment" || t === "email" ? "insights" : t));
    }
  };

  useEffect(() => {
    Promise.all([
      listParties("customer").catch(() => []),
      listInvoices().catch(() => []),
      api<any[]>("/api/products-services").catch(() => []),
      api<any[]>("/api/discounts").catch(() => []),
    ]).then(([custs, invs, prods, discs]) => {
      setCustomers(custs || []);
      setAllInvoices(invs || []);
      setProducts(prods || []);
      setCatalogDiscounts(discs || []);
    });
  }, []);

  useEffect(() => {
    if (isNew) {
      setInvoice(null);
      setCustomerName("");
      setCustomerPicked(false);
      setNumber("");
      setNumberEdited(false);
      setReference("");
      const baseDay = today || new Date().toISOString().slice(0, 10);
      setIssueDate(baseDay);
      setDueDate(isoOffset(baseDay, 30));
      setMemo("");
      setLines([
        {
          item: "",
          description: "",
          qty: "1",
          unit_price: "",
          account_id: "",
          discount_type: "",
          discount_value: "0",
          discount_label: "",
          showNote: false,
          showCat: false,
          showDisc: false,
        },
      ]);
      setShowDiscount(false);
      setDiscountLabel("");
      setDiscountAmount("0");
      setPreviewOpen(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    getInvoice(target)
      .then((inv) => hydrateFromInvoice(inv))
      .catch((e: any) => onError(e?.message || "Could not load invoice."))
      .finally(() => setLoading(false));
  }, [target, isNew, defaultRevId]);

  useEffect(() => {
    if (isNew && !numberEdited && nextAutoNumber) {
      setNumber(nextAutoNumber);
    }
  }, [isNew, numberEdited, nextAutoNumber]);

  const readOnly = !isNew && (invoice?.status === "paid" || invoice?.status === "voided");

  const grossSubtotal = useMemo(
    () => lines.reduce((sum, line) => sum + computeLineAmounts(line).gross, 0),
    [lines]
  );

  const lineDiscountSum = useMemo(
    () => lines.reduce((sum, line) => sum + computeLineAmounts(line).lineDisc, 0),
    [lines]
  );

  const netLinesSubtotal = useMemo(
    () => lines.reduce((sum, line) => sum + computeLineAmounts(line).net, 0),
    [lines]
  );

  const subtotal = grossSubtotal;
  const discountVal = showDiscount ? Math.max(0, parseFloat(discountAmount || "0") || 0) : 0;
  const totalDiscountCombined = Math.round((lineDiscountSum + discountVal) * 100) / 100;
  const total = Math.max(0, Math.round((netLinesSubtotal - discountVal) * 100) / 100);
  const termDays = daysBetween(issueDate, dueDate);
  const dueBeforeIssue = Boolean(issueDate && dueDate && dueDate < issueDate);

  const canPreview = useMemo(() => {
    const hasCust = Boolean(customerName.trim());
    const hasValidLine = lines.some((l) => computeLineAmounts(l).net > 0);
    return hasCust && hasValidLine && total > 0 && !dueBeforeIssue;
  }, [customerName, lines, total, dueBeforeIssue]);

  const customerSummary = useMemo(() => {
    const cname = customerName.trim().toLowerCase();
    const matchedParty = customers.find((c) => (c.name || "").toLowerCase() === cname);
    const matches = cname
      ? allInvoices.filter(
          (x) =>
            (x.customer || "").toLowerCase() === cname ||
            (invoice?.party_id && x.party_id === invoice.party_id)
        )
      : [];
    const openTotal = matches
      .filter((x) => x.status === "approved" || x.status === "sent" || x.status === "overdue")
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const paidTotal = matches
      .filter((x) => x.status === "paid")
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    return {
      party: matchedParty,
      count: matches.length,
      openTotal,
      paidTotal,
      recent: matches.slice(0, 4),
    };
  }, [customerName, customers, allInvoices, invoice]);

  const filteredCustomers = useMemo(() => {
    const q = customerPicked ? "" : customerName.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => (c.name || "").toLowerCase().includes(q));
  }, [customers, customerName, customerPicked]);

  const applyCatalogProduct = (idx: number, prodId: string) => {
    const prod = products.find((p) => String(p.id) === prodId || p.name === prodId);
    if (!prod) return;
    const revAcct =
      revenueAccounts.find((a) => a.id === prod.category_id) ||
      revenueAccounts.find((a) => (a.name || "").toLowerCase() === String(prod.incomeCategory || "").toLowerCase());
    setLines((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              item: prod.name,
              product_id: typeof prod.id === "number" ? prod.id : Number(prod.id) || null,
              description: row.description || `${prod.type || "Service"} (${prod.billing_period || "One-time"})`,
              unit_price: String(prod.unitPrice ?? prod.price ?? row.unit_price),
              account_id: revAcct ? String(revAcct.id) : row.account_id,
            }
          : row
      )
    );
    setItemComboIdx(null);
  };

  const applyCatalogDiscount = (discId: string) => {
    const d = catalogDiscounts.find((x) => String(x.id) === discId);
    if (!d) return;
    setShowDiscount(true);
    setDiscountLabel(d.name);
    if (d.discountType === "percentage") {
      const pct = Number(d.rate || 0);
      setDiscountAmount(String(Math.round(netLinesSubtotal * (pct / 100) * 100) / 100));
    } else {
      setDiscountAmount(String(Number(d.rate || 0)));
    }
  };

  const applyLineCatalogDiscount = (idx: number, discId: string) => {
    const d = catalogDiscounts.find((x) => String(x.id) === discId);
    if (!d) return;
    setLines((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              showDisc: true,
              discount_type: d.discountType === "fixed" ? "fixed" : "percentage",
              discount_value: String(d.rate ?? 0),
              discount_label: d.name,
            }
          : row
      )
    );
  };

  const handleSaveNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProdName.trim() || newProductModalIdx === null) return;
    setBusy(true);
    try {
      const revAcct =
        revenueAccounts.find((a) => String(a.id) === String(newProdCatId || defaultRevId)) ||
        revenueAccounts[0];
      const created = await api<any>("/api/products-services", {
        method: "POST",
        body: JSON.stringify({
          name: newProdName.trim(),
          unitPrice: parseFloat(newProdPrice || "0") || 0,
          category_id: revAcct ? revAcct.id : 4000,
          incomeCategory: revAcct ? revAcct.name : "Enterprise Subscriptions",
          type: "Service",
          billing_period: "One-time",
        }),
      });
      setProducts((prev) => [created, ...prev]);
      const targetIdx = newProductModalIdx;
      setLines((prev) =>
        prev.map((row, i) =>
          i === targetIdx
            ? {
                ...row,
                item: created.name,
                unit_price: String(created.unitPrice ?? created.price ?? newProdPrice),
                account_id: revAcct ? String(revAcct.id) : row.account_id,
              }
            : row
        )
      );
      setNewProductModalIdx(null);
      setNewProdName("");
      onChanged(`Added product ${created.name}`);
    } catch (err: any) {
      onError(err?.message || "Could not create product.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDiscName.trim() || newDiscModalIdx === null) return;
    setBusy(true);
    try {
      const rateNum = Math.max(0, parseFloat(newDiscRate || "0") || 0);
      const created = await api<any>("/api/discounts", {
        method: "POST",
        body: JSON.stringify({
          name: newDiscName.trim(),
          discountType: newDiscType,
          rate: rateNum,
        }),
      });
      setCatalogDiscounts((prev) => [created, ...prev]);
      if (newDiscModalIdx === "invoice") {
        setShowDiscount(true);
        setDiscountLabel(created.name);
        if (created.discountType === "percentage") {
          setDiscountAmount(String(Math.round(netLinesSubtotal * (rateNum / 100) * 100) / 100));
        } else {
          setDiscountAmount(String(rateNum));
        }
      } else {
        const idx = newDiscModalIdx;
        setLines((prev) =>
          prev.map((r, i) =>
            i === idx
              ? {
                  ...r,
                  showDisc: true,
                  discount_type: created.discountType === "fixed" ? "fixed" : "percentage",
                  discount_value: String(rateNum),
                  discount_label: created.name,
                }
              : r
          )
        );
      }
      setNewDiscModalIdx(null);
      setNewDiscName("");
    } catch (err: any) {
      onError(err?.message || "Could not create discount.");
    } finally {
      setBusy(false);
    }
  };

  const validateAndBuildPayload = () => {
    if (!customerName.trim()) {
      onError("Choose or enter a customer name first.");
      return null;
    }
    if (dueBeforeIssue) {
      onError("Due date cannot be before issue date.");
      return null;
    }
    const cleanLines = lines
      .map((l) => ({
        item: l.item.trim(),
        product_id: l.product_id ?? null,
        description: l.description.trim(),
        qty: parseFloat(l.qty || "0") || 0,
        unit_price: parseFloat(l.unit_price || "0") || 0,
        account_id: l.account_id ? Number(l.account_id) : null,
        discount_type: l.showDisc ? l.discount_type : "",
        discount_value: l.showDisc ? Math.max(0, parseFloat(l.discount_value || "0") || 0) : 0,
        discount_label: l.showDisc ? l.discount_label.trim() : "",
      }))
      .filter((l) => l.qty > 0 && l.unit_price > 0);
    if (!cleanLines.length) {
      onError("Add at least one line item with a positive quantity and price.");
      return null;
    }
    if (total <= 0) {
      onError("Invoice total after discount must be greater than RM 0.00.");
      return null;
    }
    return {
      customer_name: customerName.trim(),
      number: number.trim() || undefined,
      reference: reference.trim(),
      issue_date: issueDate,
      due_date: dueDate,
      memo: memo.trim(),
      lines: cleanLines,
      discount: discountVal,
      discount_label: discountLabel.trim(),
    };
  };

  const handleCreateWithStatus = async (status: "draft" | "approved" | "sent", openPreviewAfter = false) => {
    const payload = validateAndBuildPayload();
    if (!payload) return;
    setMenuOpen(false);
    setSplitMenuOpen(false);
    setBusy(true);
    try {
      const created = await createInvoice({ ...payload, status });
      const msg =
        status === "sent"
          ? `Sent ${created.number} and posted AR journal entry`
          : status === "approved"
          ? `Approved ${created.number} & posted AR journal entry`
          : `Saved draft ${created.number}`;
      onChanged(msg);
      if (openPreviewAfter) {
        previewAfterSave.current = created.id;
      }
      onOpenInvoice(created.id);
    } catch (e: any) {
      onError(e?.message || "Could not create invoice.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExisting = async (enterPreview = false) => {
    if (!invoice) return;
    const payload = validateAndBuildPayload();
    if (!payload) return;
    setMenuOpen(false);
    setBusy(true);
    try {
      const updated = await updateInvoice(invoice.id, payload);
      hydrateFromInvoice(updated);
      onChanged(`Saved ${updated.number}`);
      if (enterPreview) {
        if (!updated.memo && !memo.trim()) {
          setMemo(
            `Hi ${customerName.trim() || "there"},\n\nHere is your invoice! We appreciate your prompt payment using your preferred method.\n\nThanks for your business!`
          );
        }
        setPreviewOpen(true);
        setSideTab("insights");
      }
    } catch (e: any) {
      onError(e?.message || "Could not save invoice.");
    } finally {
      setBusy(false);
    }
  };

  const handleEnterPreview = async () => {
    if (!memo.trim() && customerName.trim()) {
      setMemo(
        `Hi ${customerName.trim()},\n\nHere is your invoice! We appreciate your prompt payment using your preferred method.\n\nThanks for your business!`
      );
    }
    if (isNew) {
      await handleCreateWithStatus("draft", true);
      return;
    }
    if (!readOnly) {
      await handleSaveExisting(true);
      return;
    }
    setPreviewOpen(true);
    setSideTab("insights");
  };

  const handleLifecycle = async (action: "approve" | "send" | "draft" | "void") => {
    if (isNew) {
      if (action === "approve") return handleCreateWithStatus("approved");
      if (action === "send") return handleCreateWithStatus("sent");
      return handleCreateWithStatus("draft");
    }
    if (!invoice) return;
    setMenuOpen(false);
    setSplitMenuOpen(false);
    setBusy(true);
    try {
      if (!readOnly && action !== "void" && action !== "draft") {
        const payload = validateAndBuildPayload();
        if (!payload) {
          setBusy(false);
          return;
        }
        await updateInvoice(invoice.id, payload);
      }
      const next =
        action === "approve"
          ? await approveInvoice(invoice.id)
          : action === "send"
          ? await sendInvoice(invoice.id)
          : action === "draft"
          ? await returnInvoiceToDraft(invoice.id)
          : await voidInvoice(invoice.id);
      hydrateFromInvoice(next);
      onChanged(
        action === "send"
          ? `Sent ${next.number} & posted AR journal entry`
          : action === "approve"
          ? `Approved ${next.number} & posted AR journal entry`
          : action === "draft"
          ? `Returned ${next.number} to Draft`
          : `Voided ${next.number}`
      );
    } catch (e: any) {
      onError(e?.message || "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!invoice) return;
    setMenuOpen(false);
    setSplitMenuOpen(false);
    setBusy(true);
    try {
      const cloned = await duplicateInvoice(invoice.id);
      onChanged(`Duplicated as ${cloned.number}`);
      onOpenInvoice(cloned.id);
    } catch (e: any) {
      onError(e?.message || "Could not duplicate invoice.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setBusy(true);
    try {
      const next = await voidInvoice(invoice.id, {
        void_date: voidDate || undefined,
        void_reason: voidReason.trim(),
      });
      setVoidModal(false);
      hydrateFromInvoice(next);
      onChanged(`Voided ${next.number}`);
    } catch (err: any) {
      onError(err?.message || "Could not void invoice.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setBusy(true);
    try {
      await payInvoice(invoice.id, {
        paid_date: payDate || undefined,
        source_account_id: payAcctId ? Number(payAcctId) : undefined,
        reference: payRef.trim(),
        memo: payMemo.trim(),
      });
      setPayModal(false);
      const next = await getInvoice(invoice.id);
      hydrateFromInvoice(next);
      onChanged(`Marked ${next.number} as paid`);
    } catch (e: any) {
      onError(e?.message || "Could not mark the invoice as paid.");
    } finally {
      setBusy(false);
    }
  };

  // Kira' Send page. "Send" emails the invoice (Kira hands it to your mail app) and records the send;
  // "Send manually" records it as sent outside Kira and downloads the PDF.
  const openSendPage = () => {
    setMenuOpen(false);
    if (!invoice) return;
    setEmailSubject(`New Invoice from ${displayCompany} via Kira`);
    if (!emailMemo.trim()) setEmailMemo(emailMemoFor(customerName.trim() || "there"));
    setSendOpen(true);
    setPreviewOpen(true);
    setSideTab("email");
  };

  const addRecipient = (raw: string) => {
    const parts = raw
      .split(/[\s,;]+/)
      .map((x) => x.trim())
      .filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (parts.length) setRecipients((prev) => Array.from(new Set([...prev, ...parts])));
    setRecipientDraft("");
  };

  const paymentLink = invoice ? `${window.location.origin}${buildInvoiceRoute(invoice.id).url}` : "";
  const pdfUrl = invoice ? `/api/invoices/${invoice.id}/pdf` : "";

  const handleSend = async (delivery: "email" | "manual") => {
    if (!invoice) return;
    setSendMenuOpen(false);
    const to = recipientDraft.trim() ? [...recipients, recipientDraft.trim()] : recipients;
    if (delivery === "email" && !to.length) {
      onError("Add a recipient email first.");
      return;
    }
    setBusy(true);
    try {
      if (invoice.status === "draft" && !readOnly) {
        const payload = validateAndBuildPayload();
        if (!payload) {
          setBusy(false);
          return;
        }
        await updateInvoice(invoice.id, payload);
      }
      const next = await sendInvoice(invoice.id, { delivery, recipients: delivery === "email" ? to : [] });
      if (delivery === "email") {
        const q = new URLSearchParams();
        if (ccText.trim()) q.set("cc", ccText.trim());
        if (bccText.trim()) q.set("bcc", bccText.trim());
        q.set("subject", emailSubject);
        q.set("body", `${emailMemo}\n\nView the invoice: ${paymentLink}`);
        window.location.href = `mailto:${to.map(encodeURIComponent).join(",")}?${q.toString().replace(/\+/g, "%20")}`;
      } else {
        window.open(pdfUrl, "_blank", "noopener");
      }
      hydrateFromInvoice(next);
      onChanged(delivery === "email" ? `Sent ${next.number} by email` : `Marked ${next.number} as sent manually`);
    } catch (e: any) {
      onError(e?.message || "Could not send the invoice.");
    } finally {
      setBusy(false);
    }
  };

  const copyPaymentLink = async () => {
    try {
      await navigator.clipboard.writeText(paymentLink);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1600);
    } catch {
      onError("Could not copy the link.");
    }
  };

  const handleDelete = async () => {
    if (!invoice) return;
    setBusy(true);
    try {
      await deleteInvoice(invoice.id);
      setDeleteConfirm(false);
      onChanged(`Deleted ${invoice.number}`);
      onBack();
    } catch (e: any) {
      onError(e?.message || "Could not delete invoice.");
      setBusy(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice || !commentText.trim()) return;
    setBusy(true);
    try {
      const next = await commentOnInvoice(invoice.id, commentText.trim());
      setCommentText("");
      hydrateFromInvoice(next);
    } catch (e: any) {
      onError(e?.message || "Could not post comment.");
    } finally {
      setBusy(false);
    }
  };

  // Kira: Escape leaves Create Invoice for the Invoices board (when nothing else is open and no field is being typed in).
  useEffect(() => {
    if (!isNew) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || busy) return;
      if (menuOpen || splitMenuOpen || discardConfirm || profileOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable='true']") || t.closest("[role=dialog], [role=listbox], [role=menu]"))) return;
      if (document.querySelector(".kira-overlay, [role=dialog]")) return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isNew, busy, menuOpen, splitMenuOpen, discardConfirm, profileOpen, onBack]);

  if (loading) {
    return (
      <div className="kib-page" style={{ paddingTop: 28 }}>
        <div style={{ maxWidth: 1128, margin: "0 auto" }}>
          <SkeletonPageCard />
        </div>
      </div>
    );
  }

  const chip = statusChip(isNew ? "draft" : invoice?.status);
  // Kira: an invoice past Draft opens in View with a View / Edit toggle.
  const isPosted = !isNew && Boolean(invoice) && invoice?.status !== "draft";
  const viewMode: "view" | "edit" | "send" = sendOpen ? "send" : previewOpen ? "view" : "edit";
  const canPay = isPosted && (invoice?.status === "approved" || invoice?.status === "sent" || invoice?.status === "overdue");
  const canVoid = isPosted && invoice?.status !== "paid" && invoice?.status !== "voided";
  const canSend = isPosted && (invoice?.status === "approved" || invoice?.status === "sent" || invoice?.status === "overdue");
  // Kira: a void date runs from the invoice date to today; none when the invoice is dated in the future.
  const voidMin = invoice?.issue_date || "";
  const voidMax = today || new Date().toISOString().slice(0, 10);
  const noVoidDates = Boolean(voidMin && voidMin > voidMax);
  const custParty = customerSummary.party;
  const custEmail = invoice?.customer_email || custParty?.email || "";
  const viewMemo = memo.trim() || `Invoice ${number.trim() || invoice?.number || ""} to ${customerName.trim()}`;
  const journalRows: { title: string; account: string; debit: number; credit: number }[] = (() => {
    const jl: any[] = invoice?.journal_lines || [];
    if (jl.length) {
      return jl.map((r) => {
        const named = lines.filter((l) => String(l.account_id) === String(r.account_id) && l.item.trim());
        const isAr = Number(r.debit || 0) > 0;
        return {
          title: isAr ? "Accounts Receivable" : named.map((l) => l.item).join(", ") || r.account_name || "",
          account: r.account_name || "",
          debit: Number(r.debit || 0),
          credit: Number(r.credit || 0),
        };
      });
    }
    const acctName = (id: string) => accounts.find((a) => String(a.id) === String(id))?.name || "";
    const arName = accounts.find((a) => a.subtype === "ar")?.name || "Accounts Receivable";
    return [
      { title: "Accounts Receivable", account: arName, debit: total, credit: 0 },
      ...lines
        .filter((l) => computeLineAmounts(l).net > 0)
        .map((l) => ({ title: l.item || "Line item", account: acctName(l.account_id), debit: 0, credit: computeLineAmounts(l).net })),
    ];
  })();
  const jDebit = journalRows.reduce((t, r) => t + r.debit, 0);
  const jCredit = journalRows.reduce((t, r) => t + r.credit, 0);
  const events: any[] = invoice?.activity || [];
  const comments = events.filter((ev) => ev.kind === "comment");
  const activeSwatch = BRAND_SWATCHES.find((b) => b.id === brandId) || BRAND_SWATCHES[0];

  const primaryPreviewAction = isNew || invoice?.status === "draft"
    ? { label: "Approve", run: () => handleLifecycle("approve") }
    : invoice?.status === "approved"
    ? { label: "Send Invoice", run: () => handleLifecycle("send") }
    : { label: "Back to Edit", run: () => setPreviewOpen(false) };

  return (
    <div className={`kib-page${isNew ? " is-new" : ""}`}>
      {/* Full-height scrollable workspace matching Kira <main> scroll */}
      <div className="kib-scroll-viewport">
        {/* Pinned 84px gradient-blurred overlay topbar */}
        <header className="kib-topbar">
        <div className="kib-topbar-inner">
          {/* Kira: Create Invoice has a lone "Back to Invoices" button; a saved invoice's shares a pill with home */}
          {isNew ? (
            <button type="button" className="kib-back-solo" onClick={onBack}>
              <SvgArrowNarrowLeft size={20} stroke="currentColor" />
              Back to Invoices
            </button>
          ) : (
          <div className="kib-back-group">
            <button type="button" className="kib-back-btn" onClick={onBack}>
              <SvgArrowNarrowLeft size={16} stroke="currentColor" />
              <span>Back to Invoices</span>
            </button>
            <button
              type="button"
              aria-label="Go to Dashboard"
              className="kib-home-btn"
              onClick={() => (onHome ? onHome() : onBack())}
            >
              <SvgHome02 size={17} stroke="currentColor" />
            </button>
          </div>
          )}

          {isPosted && (
            <div className="kib-mode-toggle">
              <ToggleButtons
                aria-label="View or edit the invoice"
                value={viewMode === "view" ? "view" : "edit"}
                onChange={(v) => {
                  setSendOpen(false);
                  setMenuOpen(false);
                  if (v === "view") {
                    setPreviewOpen(true);
                    setSideTab("payment");
                  } else {
                    setPreviewOpen(false);
                    setSideTab("insights");
                  }
                }}
                options={[
                  { value: "view", label: "View", icon: <SvgIcon d={D_EYE} size={16} /> },
                  { value: "edit", label: "Edit", icon: <SvgEdit02 size={15} stroke="currentColor" /> },
                ]}
              />
            </div>
          )}

          <div className="kib-actions" ref={moreMenuRef}>
            {isPosted ? (
              viewMode === "send" ? (
                <>
                  <KiraButton variant="secondary-dark" onClick={() => {
                    setSendOpen(false);
                    setSideTab("payment");
                  }}>
                    Back
                  </KiraButton>
                  <div className="kib-split-btn">
                    <button
                      type="button"
                      className="kib-split-main"
                      disabled={busy}
                      onClick={() => handleSend("email")}
                    >
                      Send
                    </button>
                    <button
                      type="button"
                      aria-label="More Options"
                      className="kib-split-caret"
                      disabled={busy}
                      onClick={() => setSendMenuOpen((o) => !o)}
                    >
                      <span style={{ display: "inline-flex", transform: sendMenuOpen ? "rotate(180deg)" : undefined }}>
                        <SvgChevronDown size={15} stroke="currentColor" />
                      </span>
                    </button>
                  </div>
                  {sendMenuOpen && (
                    <div className="kib-more-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        className="kib-more-item"
                        onClick={() => handleSend("manual")}
                      >
                        <SvgFilePlus02 size={15} stroke="currentColor" />
                        Send manually
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {viewMode === "edit" && !readOnly && (
                    <KiraButton
                      variant="primary"
                      disabled={busy}
                      onClick={() => handleSaveExisting(false)}
                    >
                      Preview
                    </KiraButton>
                  )}
                  <KiraButton
                    variant="ghost-dark"
                    circle
                    solidIcon
                    aria-label="More Actions"
                    onClick={() => setMenuOpen((o) => !o)}
                  >
                    <SvgDotsVerticalSolid size={18} />
                  </KiraButton>
                  {menuOpen && (
                    <div className="kib-more-menu" role="menu">
                      {canSend && (
                        <button type="button" role="menuitem" className="kib-more-item" onClick={openSendPage}>
                          <SvgSend01 size={15} stroke="currentColor" />
                          Send Invoice…
                        </button>
                      )}
                      {canPay && (
                        <button
                          type="button"
                          role="menuitem"
                          className="kib-more-item"
                          onClick={() => {
                            setMenuOpen(false);
                            setPayModal(true);
                          }}
                        >
                          <SvgIcon d={D_CHECK_CIRCLE} size={15} />
                          Mark as Paid…
                        </button>
                      )}
                      <button type="button" role="menuitem" className="kib-more-item" onClick={handleDuplicate}>
                        <SvgIcon d={D_DUPLICATE} size={15} />
                        Duplicate
                      </button>
                      {canVoid && (
                        <button
                          type="button"
                          role="menuitem"
                          className="kib-more-item"
                          onClick={() => {
                            setMenuOpen(false);
                            setVoidModal(true);
                          }}
                        >
                          <SvgIcon d={D_SLASH_CIRCLE} size={15} />
                          Void Invoice…
                        </button>
                      )}
                    </div>
                  )}
                </>
              )
            ) : !previewOpen ? (
              <>
                <KiraButton variant="secondary-dark" onClick={onBack}>
                  Cancel
                </KiraButton>

                <KiraButton
                  variant="primary"
                  disabled={busy || !canPreview}
                  onClick={handleEnterPreview}
                >
                  Save &amp; Preview
                </KiraButton>

                <KiraButton
                  variant="ghost-dark"
                  circle
                  solidIcon
                  aria-label="More Actions"
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  <SvgDotsVerticalSolid size={18} />
                </KiraButton>
              </>
            ) : (
              <>
                <KiraButton variant="secondary-dark" onClick={() => setPreviewOpen(false)}>
                  Back
                </KiraButton>

                <div className="kib-split-btn">
                  <button
                    type="button"
                    className="kib-split-main"
                    disabled={busy}
                    onClick={primaryPreviewAction.run}
                  >
                    {primaryPreviewAction.label}
                  </button>
                  <button
                    type="button"
                    aria-label="More workflow actions"
                    className="kib-split-caret"
                    disabled={busy}
                    onClick={() => setSplitMenuOpen((o) => !o)}
                  >
                    <SvgChevronDown size={15} stroke="currentColor" />
                  </button>
                </div>

                <KiraButton
                  variant="ghost-dark"
                  circle
                  solidIcon
                  aria-label="More Actions"
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  <SvgDotsVerticalSolid size={18} />
                </KiraButton>
              </>
            )}

            {!isPosted && splitMenuOpen && (
              <div className="kib-more-menu" style={{ right: 48 }}>
                <button
                  type="button"
                  className="kib-more-item"
                  onClick={() => (isNew ? handleCreateWithStatus("draft") : handleSaveExisting(false))}
                >
                  <SvgFilePlus02 size={15} stroke="currentColor" />
                  Save as Draft
                </button>
                <button type="button" className="kib-more-item" onClick={() => handleLifecycle("approve")}>
                  <SvgCheck size={15} stroke="currentColor" />
                  Approve
                </button>
                <button type="button" className="kib-more-item" onClick={() => handleLifecycle("send")}>
                  <SvgSend01 size={15} stroke="currentColor" />
                  Send Invoice
                </button>
              </div>
            )}

            {isNew && menuOpen && !previewOpen && (
              <div className="kib-more-menu kib-menu-kira" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="kib-more-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setDiscardConfirm(true);
                  }}
                >
                  <SvgTrash01 size={20} stroke="currentColor" />
                  Delete…
                </button>
              </div>
            )}

            {!isPosted && menuOpen && !(isNew && !previewOpen) && (
              <div className="kib-more-menu">
                <button
                  type="button"
                  className="kib-more-item"
                  onClick={() => (isNew ? handleCreateWithStatus("draft") : handleSaveExisting(false))}
                >
                  <SvgFilePlus02 size={15} stroke="currentColor" />
                  {isNew ? "Save Draft" : "Save Changes"}
                </button>
                <button type="button" className="kib-more-item" onClick={() => handleLifecycle("approve")}>
                  <SvgCheck size={15} stroke="currentColor" />
                  Approve
                </button>
                <button type="button" className="kib-more-item" onClick={() => handleLifecycle("send")}>
                  <SvgSend01 size={15} stroke="currentColor" />
                  Send Invoice
                </button>
                {!isNew && (
                  <button
                    type="button"
                    className="kib-more-item danger"
                    onClick={() => {
                      setMenuOpen(false);
                      setDeleteConfirm(true);
                    }}
                  >
                    <SvgTrash01 size={15} stroke="currentColor" />
                    Delete…
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

        {/* Main 1128px 2-column grid: 744px Left + 24px Gap + 360px Right */}
        <div className="kib-grid">
        {/* LEFT COLUMN */}
        <div className="kib-left-col">
          {viewMode === "send" && isPosted ? (
            /* Kira' Send page: the email the customer receives */
            <div className="kib-email-card">
              <div className="kib-email-head">Email Invoice</div>
              <div className="kib-email-frame">
                <div className="kib-email-doc">
                  <div className="kib-email-banner" style={{ background: activeSwatch.css }}>
                    <div className="kib-email-meta">
                      <b>{fmtLongDate(issueDate)}</b>
                      <span>
                        Invoice&nbsp;&nbsp;{number.trim() || invoice?.number}
                      </span>
                    </div>
                    <div className="kib-email-company">{displayCompany}</div>
                  </div>
                  <div className="kib-email-summary">
                    <div className="kib-preview-big-amount">{fmtMoney2(total)}</div>
                    <div className="kib-preview-due-pill">
                      <SvgClock size={14} stroke="currentColor" />
                      Due {fmtLongDate(dueDate)}
                    </div>
                    <a className="kib-email-review" href={paymentLink} target="_blank" rel="noreferrer">
                      Review
                    </a>
                  </div>
                  <div className="kib-email-memo">{emailMemo}</div>
                </div>
                <div className="kib-email-foot">
                  Sent with Kira on behalf of {displayCompany}.
                </div>
              </div>
            </div>
          ) : previewOpen ? (
            <>
              {/* Preview Card 1 */}
              <div className="kib-preview-card1">
                <div
                  className="kib-preview-banner"
                  style={{ background: activeSwatch.css }}
                >
                  <div className="kib-preview-brand-name">{displayCompany}</div>
                  <div className="kib-preview-inv-meta">
                    <div className="kib-pm-date">{fmtLongDate(issueDate, true)}</div>
                    <div className="kib-pm-num">
                      Invoice {number.trim() || invoice?.number || nextAutoNumber}
                    </div>
                  </div>
                </div>

                <div className="kib-preview-summary-sheet">
                  <div>
                    <div className="kib-preview-big-amount">{fmtMoney2(total)}</div>
                    <div className="kib-preview-due-pill">
                      <SvgClock size={14} stroke="currentColor" />
                      Due {fmtLongDate(dueDate, true)}
                    </div>
                  </div>
                  <div className="kib-preview-memo-box">
                    {isPosted ? viewMemo : memo.trim() ||
                      `Hi ${customerName.trim() || "Customer"},\n\nHere is your invoice! We appreciate your prompt payment using your preferred method.\n\nThanks for your business!`}
                  </div>
                </div>
              </div>

              {/* Kira' Invoice Details card: View as basic / detailed / journal line items */}
              {isPosted ? (
              <div className="kib-details-card">
                <div className="kib-details-head">
                  <span className="kib-details-title">Invoice Details</span>
                  <div className="kib-viewas">
                    <span>View as</span>
                    {(
                      [
                        ["basic", "Show basic line item view", D_ROWS_BASIC],
                        ["detailed", "Show detailed line item view", D_ROWS_DETAIL],
                        ["journal", "Show journal line item view", D_ROWS_JOURNAL],
                      ] as const
                    ).map(([key, label, d]) => (
                      <button
                        key={key}
                        type="button"
                        aria-label={label}
                        aria-pressed={detailsViewAs === key}
                        className={`kib-viewas-btn ${detailsViewAs === key ? "on" : ""}`}
                        onClick={() => setDetailsViewAs(key)}
                      >
                        <SvgIcon d={d} size={16} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="kib-details-sheet">
                  {detailsViewAs === "journal" ? (
                    <>
                      <div className="kib-dt-row head journal">
                        <span>Item</span>
                        <span>Debit</span>
                        <span>Credit</span>
                      </div>
                      {journalRows.map((r, i) => (
                        <div key={i} className="kib-dt-line">
                          <div className="kib-dt-row journal">
                            <span className="kib-dt-item">
                              <span className="kib-dt-num">{i + 1}</span>
                              {r.title}
                            </span>
                            <span className={r.debit ? "strong" : "muted"}>{fmtMoney2(r.debit)}</span>
                            <span className={r.credit ? "strong" : "muted"}>{fmtMoney2(r.credit)}</span>
                          </div>
                          <div className="kib-dt-dims indent">
                            <span>
                              <SvgTag01 size={14} stroke="currentColor" />
                              {r.account || "Category"}
                            </span>
                            <span className="muted">
                              <SvgBuilding02Inline />
                              Department
                            </span>
                            <span className="muted">
                              <SvgPinInline />
                              Location
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="kib-dt-jtotals">
                        <span className={`kib-dt-balance ${Math.abs(jDebit - jCredit) < 0.005 ? "ok" : "off"}`}>
                          <SvgIcon d={D_CHECK_CIRCLE} size={15} />
                          {fmtMoney2(Math.round((jDebit - jCredit) * 100) / 100)}
                        </span>
                        <span>
                          <small>Debit</small>
                          {fmtMoney2(jDebit)}
                        </span>
                        <span>
                          <small>Credit</small>
                          {fmtMoney2(jCredit)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="kib-dt-row head">
                        <span>Item</span>
                        <span>Qty</span>
                        <span>Price</span>
                        <span>Total</span>
                      </div>
                      {lines
                        .filter((l) => l.item.trim() || computeLineAmounts(l).gross > 0)
                        .map((l, idx) => {
                          const acct = accounts.find((a) => String(a.id) === String(l.account_id));
                          return (
                            <div key={idx} className="kib-dt-line">
                              <div className="kib-dt-row">
                                <span className="kib-dt-item">{l.item || "Line item"}</span>
                                <span className="muted">{l.qty}</span>
                                <span className="muted">{fmtMoney2(parseFloat(l.unit_price || "0") || 0)}</span>
                                <span className="strong">{fmtMoney2(computeLineAmounts(l).gross)}</span>
                              </div>
                              {detailsViewAs === "detailed" && (
                                <div className="kib-dt-dims">
                                  <span>
                                    <SvgTag01 size={14} stroke="currentColor" />
                                    {acct?.name || "Category"}
                                  </span>
                                  <span className="muted">
                                    <SvgBuilding02Inline />
                                    Department
                                  </span>
                                  <span className="muted">
                                    <SvgPinInline />
                                    Location
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      {discountVal + lineDiscountSum > 0 && (
                        <>
                          <div className="kib-dt-total sub">
                            <span>Subtotal</span>
                            <span>{fmtMoney2(subtotal)}</span>
                          </div>
                          <div className="kib-dt-total sub">
                            <span>{discountLabel || "Discount"}</span>
                            <span>-{fmtMoney2(totalDiscountCombined)}</span>
                          </div>
                        </>
                      )}
                      <div className="kib-dt-total">
                        <span>Total</span>
                        <span>{fmtMoney2(total)}</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="kib-preview-from-to">
                  <div className="kib-preview-party-box">
                    <div className="font-bold text-[#133463] mb-1">From</div>
                    <div className="font-medium text-[#32497f]">{displayCompany}</div>
                    {profileLines.map((line, i) =>
                      line ? (
                        <div key={i} className="text-[12px] text-[#32497f]">
                          {line}
                        </div>
                      ) : (
                        <div key={i} className="h-3" />
                      )
                    )}
                    {reference && (
                      <div className="text-[11.5px] text-[#7080a5] mt-1">Ref: {reference}</div>
                    )}
                  </div>
                  <div className="kib-preview-party-box">
                    <div className="font-bold text-[#133463] mb-1">To</div>
                    <div className="font-medium text-[#32497f]">{customerName || "—"}</div>
                    {custEmail && <div className="text-[12px] text-[#32497f]">{custEmail}</div>}
                  </div>
                </div>
              </div>
              ) : (
              <div className="kib-preview-card2">
                <div className="kib-preview-items-sheet">
                  <div className="kib-preview-table-row head">
                    <span>Item</span>
                    <span>Qty</span>
                    <span>Price</span>
                    <span>Total</span>
                  </div>
                  {lines.map((l, idx) => {
                    const rowAmt =
                      Math.round(
                        (parseFloat(l.qty || "0") || 0) * (parseFloat(l.unit_price || "0") || 0) * 100
                      ) / 100;
                    if (!l.item.trim() && rowAmt <= 0) return null;
                    return (
                      <div key={idx} className="kib-preview-table-row" style={{ borderTop: "1px solid #f0f3f8" }}>
                        <div>
                          <div className="font-semibold text-[#133463]">{l.item || "Line item"}</div>
                          {l.description && (
                            <div className="text-[11.5px] text-[#7080a5]">{l.description}</div>
                          )}
                        </div>
                        <span>{l.qty}</span>
                        <span>{fmtMoney2(parseFloat(l.unit_price || "0") || 0)}</span>
                        <span className="font-bold text-[#133463]">{fmtMoney2(rowAmt)}</span>
                      </div>
                    );
                  })}

                  {discountVal > 0 && (
                    <>
                      <div
                        className="kib-preview-table-row"
                        style={{ borderTop: "1px solid #f0f3f8", paddingTop: 12, marginTop: 4 }}
                      >
                        <span />
                        <span className="text-left text-[#5b6d99]">Subtotal</span>
                        <span />
                        <span className="font-semibold text-[#32497f]">{fmtMoney2(subtotal)}</span>
                      </div>
                      <div className="kib-preview-table-row" style={{ paddingTop: 0, color: "#7080a5", fontSize: 12 }}>
                        <span />
                        <span className="text-left inline-flex items-center gap-1.5 italic whitespace-nowrap">
                          <SvgTag01 size={12} stroke="currentColor" />
                          {discountLabel || "Discount"}
                        </span>
                        <span />
                        <span>-{fmtMoney2(discountVal)}</span>
                      </div>
                    </>
                  )}
                  <div
                    className="kib-preview-table-row"
                    style={{
                      borderTop: discountVal > 0 ? "none" : "1px solid #f0f3f8",
                      paddingTop: discountVal > 0 ? 4 : 12,
                      marginTop: discountVal > 0 ? 0 : 4,
                    }}
                  >
                    <span />
                    <span className="text-left font-bold text-[#133463]">Total</span>
                    <span />
                    <span className="font-extrabold text-[#133463]">{fmtMoney2(total)}</span>
                  </div>
                </div>

                <div className="kib-preview-from-to">
                  <div className="kib-preview-party-box">
                    <div className="font-bold text-[#133463] mb-1">From</div>
                    <div className="font-medium text-[#32497f]">{displayCompany}</div>
                    {profileLines.map((line, i) =>
                      line ? (
                        <div key={i} className="text-[12px] text-[#32497f]">
                          {line}
                        </div>
                      ) : (
                        <div key={i} className="h-3" />
                      )
                    )}
                    {reference && (
                      <div className="text-[11.5px] text-[#7080a5] mt-1">Ref: {reference}</div>
                    )}
                  </div>
                  <div className="kib-preview-party-box">
                    <div className="font-bold text-[#133463] mb-1">To</div>
                    <div className="font-medium text-[#32497f]">{customerName || "—"}</div>
                  </div>
                </div>
              </div>
              )}
            </>
          ) : (
            <>
              {/* EDIT CARD 1: Navy Header + White Overlapping Metadata */}
              <div className="kib-doc-card">
                <div className="kib-doc-navy" style={{ background: activeSwatch.css }}>
                  <div className="kib-doc-title-badge">
                    <SvgInvoicing size={20} stroke="currentColor" strokeWidth={1.65} />
                    <span>{isNew ? "New Invoice" : isPosted ? "Created" : `Invoice ${invoice?.number || ""}`}</span>
                  </div>

                  <div style={{ position: "relative" }}>
                    <button type="button" className="kib-biz-pill" onClick={openProfile}>
                      <span>{displayCompany}</span>
                      <SvgEdit02 size={16} stroke="currentColor" />
                    </button>
                  </div>
                </div>

                <div className="kib-meta-body">
                  {/* Left: Customer Selector OR Selected Card */}
                  <div ref={custWrapRef}>
                    {customerPicked && customerName.trim() ? (
                      <div className="kib-cust-selected">
                        <span
                          className="kib-cust-avatar"
                          style={{ background: avatarColor(customerName) }}
                        >
                          {customerName.trim().charAt(0).toUpperCase()}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="kib-cust-selected-name">{customerName}</div>
                          {customerSummary.count > 0 && (
                            <div className="kib-cust-selected-sub">
                              {customerSummary.count} invoice{customerSummary.count === 1 ? "" : "s"}
                            </div>
                          )}
                        </div>
                        {!readOnly && (
                          <div className="kib-cust-float-actions">
                            <button
                              type="button"
                              aria-label="Change customer"
                              className="kib-float-circle-btn"
                              onClick={() => {
                                setCustomerPicked(false);
                                setCustComboOpen(true);
                              }}
                            >
                              <SvgEdit02 size={12} stroke="currentColor" />
                            </button>
                            <button
                              type="button"
                              aria-label="Clear customer"
                              className="kib-float-circle-btn danger"
                              onClick={() => {
                                setCustomerName("");
                                setCustomerPicked(false);
                              }}
                            >
                              <SvgTrash01 size={12} stroke="currentColor" />
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="kib-field">
                        <label className="kib-label">Customer</label>
                        <div className="kib-combo-wrap">
                          <div className="kib-input-shell">
                            <input
                              type="text"
                              disabled={readOnly}
                              ref={custInputRef}
                              value={customerName}
                              onFocus={() => !readOnly && setCustComboOpen(true)}
                              onChange={(e) => {
                                setCustomerName(e.target.value);
                                setCustComboOpen(true);
                              }}
                              placeholder="Filter by name"
                            />
                            {!readOnly && (
                              <button
                                type="button"
                                aria-label="Toggle customer options"
                                className="kib-input-icon-btn"
                                onClick={() => setCustComboOpen((o) => !o)}
                              >
                                <SvgChevronDown
                                  size={16}
                                  stroke="currentColor"
                                  style={{
                                    transform: custComboOpen ? "rotate(180deg)" : undefined,
                                    transition: "transform 120ms ease",
                                  }}
                                />
                              </button>
                            )}
                          </div>

                          {custComboOpen && !readOnly && (
                            <div className="kib-combo-menu">
                              {filteredCustomers.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  className="kib-combo-opt"
                                  onClick={() => {
                                    setCustomerName(c.name);
                                    setCustomerPicked(true);
                                    setCustComboOpen(false);
                                  }}
                                >
                                  <span className="kib-combo-opt-left">
                                    <span
                                      className="kib-cust-avatar"
                                      style={{ background: avatarColor(c.name) }}
                                    >
                                      {(c.name || "C").charAt(0).toUpperCase()}
                                    </span>
                                    <span className="truncate">{c.name}</span>
                                  </span>
                                </button>
                              ))}
                              {filteredCustomers.length === 0 && (
                                <div className="text-[12.5px] text-[#8492b2] px-3 py-2 text-center">
                                  No matching names
                                </div>
                              )}
                              <button
                                type="button"
                                className="kib-combo-footer-btn"
                                onClick={() => {
                                  if (!customerName.trim()) {
                                    custInputRef.current?.focus();
                                    return;
                                  }
                                  setCustomerPicked(true);
                                  setCustComboOpen(false);
                                }}
                              >
                                <span className="kib-plus-mint-dot">
                                  <SvgPlus size={13} stroke="currentColor" strokeWidth={2.6} />
                                </span>
                                <span>
                                  {customerName.trim() ? `Add "${customerName.trim()}"` : "Add Customer"}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {invoice?.status === "paid" && (
                      <div className="mt-4 rounded-xl bg-[#00A69C]/10 border border-[#00A69C]/30 px-3.5 py-2.5 text-xs font-bold text-[#00746d]">
                        Paid in full on {invoice.paid_date}. Entry locked with deposit.
                      </div>
                    )}
                    {invoice?.status === "voided" && (
                      <div className="mt-4 rounded-xl bg-[#F5F6F9] border border-[#C1C8D9] px-3.5 py-2.5 text-xs font-bold text-[#5b6d99]">
                        This invoice was voided and removed from Accounts Receivable.
                      </div>
                    )}
                  </div>

                  <div className="kib-meta-divider" />

                  {/* Right: 4 Stacked 32px Inputs matching Kira */}
                  <div>
                    <div className="kib-field">
                      <label className="kib-label">Invoice Number</label>
                      <div className="kib-input-shell">
                        <input
                          type="text"
                          disabled={readOnly}
                          value={number}
                          onChange={(e) => {
                            setNumberEdited(true);
                            setNumber(e.target.value);
                          }}
                          placeholder={nextAutoNumber}
                        />
                        {!readOnly && (
                          <button
                            type="button"
                            title="Generate next invoice number"
                            aria-label="Generate next invoice number"
                            className="kib-input-icon-btn"
                            onClick={() => {
                              setNumberEdited(false);
                              setNumber(nextAutoNumber);
                            }}
                          >
                            <SvgStarsGradient size={16} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="kib-field">
                      <label className="kib-label">Reference Number</label>
                      <div className="kib-input-shell">
                        <input
                          type="text"
                          disabled={readOnly}
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          placeholder="ex. PO #1234"
                        />
                      </div>
                    </div>

                    <div className="kib-field">
                      <label className="kib-label">Invoice Date</label>
                      <div className="kib-input-shell">
                        <div className="kib-date-overlay">
                          <span>{fmtLongDate(issueDate)}</span>
                          <SvgCalendar size={20} stroke="#32497f" />
                        </div>
                        <input
                          type="date"
                          aria-label="Invoice Date"
                          disabled={readOnly}
                          value={issueDate}
                          onChange={(e) => setIssueDate(e.target.value)}
                          className="kib-date-native"
                        />
                      </div>
                    </div>

                    <div className="kib-field">
                      <label className="kib-label">Due Date</label>
                      <div
                        className="kib-input-shell"
                        style={dueBeforeIssue ? { borderColor: "#da576e" } : undefined}
                      >
                        <div className="kib-date-overlay">
                          <span>
                            {fmtLongDate(dueDate)}
                            {termDays != null && !dueBeforeIssue && (
                              <span className="kib-days">
                                ({termDays === 0 ? "Due on receipt" : `${termDays} days`})
                              </span>
                            )}
                          </span>
                          <SvgCalendar size={20} stroke={dueBeforeIssue ? "#da576e" : "#32497f"} />
                        </div>
                        <input
                          type="date"
                          aria-label="Due Date"
                          disabled={readOnly}
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="kib-date-native"
                        />
                      </div>
                      {dueBeforeIssue && (
                        <div className="kib-date-err">
                          Due date cannot be before issue date
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* EDIT CARD 2: Line Items & Totals */}
              <div className="kib-doc-card kib-items-card" ref={itemsWrapRef}>
                <div className="kib-items-head">
                  <span>Item</span>
                  <span>Qty</span>
                  <span>Price</span>
                  <span>Total</span>
                </div>

                <div className="kib-line-list">
                  {lines.map((line, idx) => {
                    const lineTotal =
                      Math.round(
                        (parseFloat(line.qty || "0") || 0) *
                          (parseFloat(line.unit_price || "0") || 0) *
                          100
                      ) / 100;
                    const revAcct = revenueAccounts.find(
                      (a) => String(a.id) === String(line.account_id)
                    );
                    const matchingProducts = products.filter(
                      (p) =>
                        !line.item.trim() ||
                        (p.name || "").toLowerCase().includes(line.item.trim().toLowerCase())
                    );

                    return (
                      <div key={idx} className="kib-line-card">
                        <div className="kib-line-top">
                          <span className="kib-line-num">{idx + 1}</span>

                          <div className="kib-combo-wrap">
                            <div className="kib-input-shell">
                              <input
                                type="text"
                                disabled={readOnly}
                                value={line.item}
                                onFocus={() => !readOnly && setItemComboIdx(idx)}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLines((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, item: val, product_id: null } : r))
                                  );
                                  setItemComboIdx(idx);
                                }}
                                placeholder="Search by item name"
                              />
                              {!readOnly && (
                                <button
                                  type="button"
                                  aria-label="Toggle product suggestions"
                                  className="kib-input-icon-btn"
                                  onClick={() =>
                                    setItemComboIdx((cur) => (cur === idx ? null : idx))
                                  }
                                >
                                  <SvgChevronDown
                                    size={20}
                                    stroke="currentColor"
                                    style={{
                                      transform: itemComboIdx === idx ? "rotate(180deg)" : undefined,
                                      transition: "transform 120ms ease",
                                    }}
                                  />
                                </button>
                              )}
                            </div>

                            {itemComboIdx === idx && !readOnly && (
                              <div className="kib-combo-menu">
                                {matchingProducts.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    className="kib-combo-opt"
                                    onClick={() => applyCatalogProduct(idx, String(p.id))}
                                  >
                                    <span className="truncate">{p.name}</span>
                                    <span className="text-[12px] text-[#7080a5] tabular-nums">
                                      {fmtCurrency(p.unitPrice ?? p.price ?? 0)}
                                    </span>
                                  </button>
                                ))}
                                {matchingProducts.length === 0 && (
                                  <div className="text-[12.5px] text-[#8492b2] px-3 py-2">
                                    No results found
                                  </div>
                                )}
                                <button
                                  type="button"
                                  className="kib-combo-footer-btn"
                                  onClick={() => {
                                    if (!line.item.trim()) {
                                      const boxes = itemsWrapRef.current?.querySelectorAll<HTMLInputElement>(
                                        'input[placeholder="Search by item name"]'
                                      );
                                      boxes?.[idx]?.focus();
                                      return;
                                    }
                                    setItemComboIdx(null);
                                  }}
                                >
                                  <SvgPlus size={14} stroke="currentColor" strokeWidth={2} />
                                  <span>
                                    {line.item.trim()
                                      ? `Use "${line.item.trim()}"`
                                      : "New Product..."}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>

                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Line ${idx + 1} quantity`}
                            disabled={readOnly}
                            data-empty={!line.item.trim() || undefined}
                            value={line.qty}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r))
                              )
                            }
                            className="kib-line-cell-input"
                          />

                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Line ${idx + 1} unit price`}
                            disabled={readOnly}
                            data-empty={!line.item.trim() || undefined}
                            placeholder="RM 0.00"
                            value={
                              priceFocusIdx === idx
                                ? line.unit_price
                                : line.unit_price !== "" && Number(line.unit_price) > 0
                                ? fmtMoney2(line.unit_price)
                                : ""
                            }
                            onFocus={() => setPriceFocusIdx(idx)}
                            onBlur={() => setPriceFocusIdx(null)}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9.]/g, "");
                              setLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, unit_price: raw } : r))
                              );
                            }}
                            className="kib-line-cell-input"
                          />

                          <div className={`kib-line-total ${lineTotal > 0 ? "" : "is-zero"}`}>{fmtMoney2(lineTotal)}</div>
                        </div>

                        <div className="kib-line-subrow">
                          {line.showCat ? (
                            <select
                              disabled={readOnly}
                              aria-label={`Line ${idx + 1} revenue category`}
                              value={line.account_id}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, account_id: e.target.value, showCat: false }
                                      : r
                                  )
                                )
                              }
                              className="kib-line-cat-select"
                            >
                              <option value="">Category</option>
                              {revenueAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.code} — {a.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <button
                              type="button"
                              disabled={readOnly}
                              className="kib-line-cat-pill"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, showCat: true } : r
                                  )
                                )
                              }
                            >
                              <SvgTag01 size={12} stroke="currentColor" />
                              <span className={revAcct ? "" : "is-placeholder"}>{revAcct ? revAcct.name : "Category"}</span>
                            </button>
                          )}

                          {(line.showNote || line.description) && (
                            <input
                              type="text"
                              disabled={readOnly}
                              value={line.description}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, description: e.target.value } : r
                                  )
                                )
                              }
                              placeholder="Line description (optional)"
                              className="kib-line-note-input"
                            />
                          )}
                        </div>

                        {!readOnly && (
                          <div className="kib-line-float-rail">
                            <button
                              type="button"
                              title="Add line description"
                              aria-label="Add line description"
                              className="kib-line-rail-btn"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, showNote: !r.showNote } : r
                                  )
                                )
                              }
                            >
                              <SvgFilePlus02 size={18} stroke="currentColor" />
                            </button>
                            <button
                              type="button"
                              title="Add invoice discount"
                              aria-label="Add invoice discount"
                              className="kib-line-rail-btn"
                              onClick={() => setShowDiscount(true)}
                            >
                              <SvgTagDollar width={18} height={18} stroke="currentColor" />
                            </button>
                            <button
                              type="button"
                              title="Remove line item"
                              aria-label="Remove line item"
                              className="kib-line-rail-btn danger"
                              onClick={() => {
                                if (lines.length > 1) {
                                  setLines((prev) => prev.filter((_, i) => i !== idx));
                                } else {
                                  setLines([
                                    {
                                      item: "",
                                      description: "",
                                      qty: "1",
                                      unit_price: "",
                                      account_id: "",
                                      discount_type: "",
                                      discount_value: "",
                                      discount_label: "",
                                    },
                                  ]);
                                }
                              }}
                            >
                              <SvgTrash01 size={18} stroke="currentColor" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="kib-items-below-row">
                  {!readOnly ? (
                    <button
                      type="button"
                      className="kib-small-pill-btn"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          {
                            item: "",
                            description: "",
                            qty: "1",
                            unit_price: "",
                            account_id: "",
                            discount_type: "",
                            discount_value: "",
                            discount_label: "",
                            showNote: false,
                            showCat: false,
                          },
                        ])
                      }
                    >
                      <SvgPlus size={14} stroke="currentColor" strokeWidth={2} />
                      Add Line Item
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="kib-subtotal-row">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{fmtMoney2(subtotal)}</span>
                  </div>
                </div>

                {!readOnly && !showDiscount && (
                  <div className="kib-add-discount-row">
                    <button type="button" className="kib-small-pill-btn" onClick={() => setShowDiscount(true)}>
                      <SvgTagDollar width={14} height={14} stroke="currentColor" />
                      Add Discount
                    </button>
                  </div>
                )}

                {showDiscount && (
                  <div className="mt-3 rounded-xl bg-[#f5f7fb] border border-[#e4ebf2] p-3 flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[160px]">
                      <label className="block text-[10px] font-bold uppercase text-[#7080a5] mb-1">
                        Discount Label
                      </label>
                      <input
                        type="text"
                        disabled={readOnly}
                        value={discountLabel}
                        onChange={(e) => setDiscountLabel(e.target.value)}
                        placeholder="e.g. Annual Prepay 15%"
                        className="w-full rounded-md bg-white border border-[#d5dce9] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    {!readOnly && catalogDiscounts.length > 0 && (
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#7080a5] mb-1">
                          Preset
                        </label>
                        <select
                          value=""
                          onChange={(e) => applyCatalogDiscount(e.target.value)}
                          className="rounded-md bg-white border border-[#d5dce9] px-2.5 py-1.5 text-xs"
                        >
                          <option value="">Choose preset…</option>
                          {catalogDiscounts.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="w-28">
                      <label className="block text-[10px] font-bold uppercase text-[#7080a5] mb-1">
                        Amount ($)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={readOnly}
                        value={discountAmount}
                        onChange={(e) => setDiscountAmount(e.target.value)}
                        className="kib-no-spin w-full rounded-md bg-white border border-[#d5dce9] px-2.5 py-1.5 text-xs font-mono text-right"
                      />
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowDiscount(false);
                          setDiscountLabel("");
                          setDiscountAmount("0");
                        }}
                        className="mt-4 p-1.5 rounded text-[#7080a5] hover:text-[#da576e]"
                        title="Remove discount"
                      >
                        <SvgTrash01 size={14} stroke="currentColor" />
                      </button>
                    )}
                  </div>
                )}

                <div className="kib-totals-wrap">
                  <div className="kib-totals-inner">
                    {discountVal > 0 && (
                      <div className="kib-subtotal-row" style={{ color: "#00746d" }}>
                        <span>{discountLabel || "Discount"}</span>
                        <span className="font-bold tabular-nums">-{fmtMoney2(discountVal)}</span>
                      </div>
                    )}
                    <div className="kib-total-box">
                      <span>Total</span>
                      <span>{fmtMoney2(total)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RIGHT 360px 3-TAB DRAWER */}
        <aside className="kib-drawer">
          <div className={`kib-drawer-navy ${isPosted && viewMode !== "edit" ? "four" : ""}`}>
            {(isPosted && viewMode === "send"
              ? (["email", "payment", "comments", "activity"] as const)
              : isPosted && viewMode === "view"
              ? (["payment", "insights", "comments", "activity"] as const)
              : (["insights", "comments", "activity"] as const)
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                aria-label={
                  tab === "email"
                    ? "Email & Memo"
                    : tab === "payment"
                    ? "Payment"
                    : tab === "insights"
                    ? "Customer Insights"
                    : tab === "comments"
                    ? "Comments"
                    : "Activity"
                }
                onClick={() => setSideTab(tab)}
                className={`kib-drawer-tab ${sideTab === tab ? "active" : ""}`}
              >
                {tab === "email" ? (
                  <SvgInvoicing size={17} stroke="currentColor" />
                ) : tab === "payment" ? (
                  <SvgDollarTransaction width={17} height={17} stroke="currentColor" />
                ) : tab === "insights" ? (
                  isPosted && viewMode === "view" ? <SvgLightbulb /> : <SvgInvoicing size={17} stroke="currentColor" />
                ) : tab === "comments" ? (
                  <SvgMessageSquare02 size={17} stroke="currentColor" />
                ) : (
                  <SvgClock size={17} stroke="currentColor" />
                )}
              </button>
            ))}
          </div>

          <div className="kib-drawer-scroll">
          {sideTab === "payment" && isPosted && (
            <div className="kib-drawer-stack">
              <div className="kib-drawer-card">
                <div className="kib-pay-title">
                  <SvgUser01 width={16} height={16} stroke="currentColor" />
                  Customer
                </div>
                <button
                  type="button"
                  className="kib-pay-cust"
                  onClick={() => custParty && onOpenCustomer && onOpenCustomer(custParty.id)}
                >
                  <span className="kib-cust-avatar" style={{ background: avatarColor(customerName || "C") }}>
                    {(customerName || "C").trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="kib-pay-cust-text">
                    <b>{customerName}</b>
                    {custEmail && <small>{custEmail}</small>}
                  </span>
                  <span className="kib-pay-chev">
                    <SvgChevronRight size={14} stroke="currentColor" />
                  </span>
                </button>
              </div>

              <div className="kib-drawer-card">
                <div className="kib-pay-title">
                  <SvgIcon d={D_LINK} size={16} />
                  Payment Link
                </div>
                <div className="kib-pay-link">
                  <span title={paymentLink}>{paymentLink}</span>
                  <button type="button" aria-label="Copy payment link" onClick={copyPaymentLink}>
                    {linkCopied ? <SvgCheck size={15} stroke="currentColor" /> : <SvgIcon d={D_COPY_DOC} size={15} />}
                  </button>
                </div>
                <div className="kib-pay-warn">
                  <SvgAlertTriangle size={15} stroke="currentColor" />
                  <span>
                    Online payments are not set up in Kira. This link opens the invoice for people signed in to
                    Kira.
                  </span>
                </div>
              </div>

              <div className="kib-drawer-card">
                <div className="kib-pay-title">
                  <SvgInvoicing size={16} stroke="currentColor" />
                  Invoice PDF
                </div>
                <a className="kib-pdf-thumb" href={pdfUrl} target="_blank" rel="noreferrer" aria-label="Open invoice PDF">
                  <div className="kib-pdf-banner" style={{ background: activeSwatch.css }}>
                    <span>{displayCompany}</span>
                    <small>
                      {fmtLongDate(issueDate, true)}
                      <br />
                      Invoice {number.trim() || invoice?.number}
                    </small>
                  </div>
                  <div className="kib-pdf-sheet">
                    <b>{fmtMoney2(total)}</b>
                    <small>{viewMemo}</small>
                  </div>
                </a>
                <a className="kib-pdf-download" href={pdfUrl} download={`Invoice ${invoice?.number || ""}.pdf`}>
                  <SvgIcon d={D_DOWNLOAD} size={16} />
                  Download
                </a>
              </div>
            </div>
          )}

          {sideTab === "email" && isPosted && (
            <div className="kib-drawer-stack">
              <div className="kib-drawer-card kib-email-form">
                <div className="kib-pay-title">Email &amp; Memo</div>
                <div className="kib-ef-label">
                  <span>Recipients</span>
                  <span className="kib-ef-ccbcc">
                    <button type="button" className={ccOpen ? "on" : ""} onClick={() => setCcOpen((v) => !v)}>
                      CC
                    </button>
                    <button type="button" className={bccOpen ? "on" : ""} onClick={() => setBccOpen((v) => !v)}>
                      BCC
                    </button>
                  </span>
                </div>
                <div className="kib-ef-chips">
                  {recipients.map((r) => (
                    <span key={r} className="kib-ef-chip">
                      {r}
                      <button
                        type="button"
                        aria-label={`Remove ${r}`}
                        onClick={() => setRecipients((prev) => prev.filter((x) => x !== r))}
                      >
                        <SvgXClose size={11} stroke="currentColor" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="email"
                    aria-label="Recipients"
                    value={recipientDraft}
                    onChange={(e) => setRecipientDraft(e.target.value)}
                    onBlur={() => recipientDraft.trim() && addRecipient(recipientDraft)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "," || e.key === " ") {
                        e.preventDefault();
                        addRecipient(recipientDraft);
                      } else if (e.key === "Backspace" && !recipientDraft && recipients.length) {
                        setRecipients((prev) => prev.slice(0, -1));
                      }
                    }}
                  />
                </div>
                {ccOpen && (
                  <>
                    <div className="kib-ef-label">CC</div>
                    <input className="kib-ef-input" aria-label="CC" value={ccText} onChange={(e) => setCcText(e.target.value)} />
                  </>
                )}
                {bccOpen && (
                  <>
                    <div className="kib-ef-label">BCC</div>
                    <input className="kib-ef-input" aria-label="BCC" value={bccText} onChange={(e) => setBccText(e.target.value)} />
                  </>
                )}
                <div className="kib-ef-label">Subject</div>
                <input
                  className="kib-ef-input"
                  aria-label="Subject"
                  placeholder="Email subject line"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                />
                <textarea
                  className="kib-ef-memo"
                  aria-label="Memo"
                  rows={7}
                  placeholder="Add a memo to the invoice email"
                  value={emailMemo}
                  onChange={(e) => setEmailMemo(e.target.value)}
                />
              </div>
            </div>
          )}
          {sideTab === "insights" && previewOpen && !isPosted && (
            <div className="kib-drawer-stack">
              <div className="kib-drawer-card">
                <div className="flex items-start gap-2.5">
                  <SvgPalette size={17} stroke="#32497f" className="mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[14px] font-extrabold text-[#133463]">Branding</div>
                    <div className="text-[12px] text-[#7080a5]">Select one</div>
                  </div>
                </div>
                <div className="kib-brand-swatches">
                  {BRAND_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      aria-label={`Select ${sw.id} theme`}
                      className={`kib-brand-swatch ${brandId === sw.id ? "selected" : ""}`}
                      style={{ background: sw.css }}
                      onClick={() => setBrandId(sw.id)}
                    />
                  ))}
                </div>
              </div>

              <div className="kib-drawer-card">
                <div className="flex items-start gap-2.5 mb-2.5">
                  <SvgMessageSquare02 size={16} stroke="#32497f" className="mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[14px] font-extrabold text-[#133463]">Memo</div>
                    <div className="text-[12px] text-[#7080a5]">Shown on the invoice</div>
                  </div>
                </div>
                <textarea
                  rows={5}
                  disabled={readOnly}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Write a note for your customer…"
                  className="w-full rounded-lg border border-[#d5dce9] bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#32497f] focus:outline-none focus:border-[#7597e8]"
                />
              </div>
            </div>
          )}

          {sideTab === "insights" && (!previewOpen || isPosted) && (
            customerPicked && customerName.trim() ? (
              <div className="kib-drawer-stack">
                <div
                  className="kib-drawer-card flex items-center justify-between gap-3 cursor-pointer"
                  onClick={() =>
                    customerSummary.party && onOpenCustomer && onOpenCustomer(customerSummary.party.id)
                  }
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="kib-cust-avatar lg"
                      style={{ background: avatarColor(customerName) }}
                    >
                      {customerName.trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="font-extrabold text-[14px] text-[#133463] truncate">
                      {customerName}
                    </span>
                  </div>
                  <span className="w-6 h-6 rounded-full bg-[#eef2f9] flex items-center justify-center text-[#5b6d99] shrink-0">
                    <SvgChevronRight size={14} stroke="currentColor" />
                  </span>
                </div>

                <div className="kib-drawer-card">
                  <div className="text-[13.5px] font-extrabold text-[#133463]">
                    {customerName} (Customer)
                  </div>
                  <div className="text-[11.5px] text-[#7080a5] mb-3">
                    {fmtLongDate(issueDate, true).replace(/ \d+,/, "")}
                  </div>
                  {customerSummary.count === 0 ? (
                    <div className="py-6 text-center text-[14px] font-bold text-[#c1cadb]">
                      No Activity
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-lg bg-[#f5f7fb] p-2.5">
                        <div className="text-[10.5px] font-bold uppercase text-[#7080a5]">
                          Open A/R
                        </div>
                        <div className="text-[13px] font-extrabold text-[#133463] tabular-nums">
                          {fmtCurrency(customerSummary.openTotal)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#f5f7fb] p-2.5">
                        <div className="text-[10.5px] font-bold uppercase text-[#7080a5]">
                          Paid History
                        </div>
                        <div className="text-[13px] font-extrabold text-[#00746d] tabular-nums">
                          {fmtCurrency(customerSummary.paidTotal)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="kib-drawer-card">
                  <div className="text-[13.5px] font-extrabold text-[#133463] mb-2">Invoices</div>
                  {customerSummary.recent.length === 0 ? (
                    <div className="py-4 text-center text-[12.5px] text-[#8492b2]">
                      No recent invoices
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {customerSummary.recent.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onOpenInvoice(r.id)}
                          className="kib-ins-row"
                        >
                          <span className="kib-ins-date">{fmtShortDay(r.issue_date)}</span>
                          <span className="kib-cust-avatar sm" style={{ background: avatarColor(r.customer || "C") }}>
                            {(r.customer || "C").trim().charAt(0).toUpperCase()}
                          </span>
                          <span className="kib-ins-name">{r.customer}</span>
                          <span className="kib-ins-amt">{fmtMoney2(r.amount)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="kib-drawer-sheet">
                <div className="kib-drawer-empty">
                  <SvgUser01 width={26} height={26} stroke="#7c8eb3" />
                  <span>Select a customer to view insights</span>
                </div>
              </div>
            )
          )}

          {sideTab === "comments" && (
            <div className="kib-drawer-sheet space-y-4">
              {comments.length === 0 ? (
                <div className="kib-drawer-empty" style={{ minHeight: 110 }}>
                  <SvgMessageChatSquare size={26} stroke="#7c8eb3" />
                  <div>
                    <div className="font-bold text-[#133463]">Collaborate with Comments</div>
                    <div className="text-[12px] text-[#8492b2] mt-1">
                      Leave billing context or team notes on this invoice.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto">
                  {comments.map((c, idx) => (
                    <div key={idx} className="rounded-xl bg-[#f5f7fb] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-extrabold text-[#133463]">{c.by || "Team"}</span>
                        <span className="font-mono text-[#7080a5]">
                          {(c.at || "").slice(0, 16).replace("T", " ")}
                        </span>
                      </div>
                      <p className="text-[#32497f]">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {!isNew ? (
                <form
                  onSubmit={handleAddComment}
                  className="rounded-xl border border-[#d5dce9] bg-white p-2.5 focus-within:border-[#7597e8] transition-colors"
                >
                  <textarea
                    rows={2}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Add a comment…"
                    className="w-full resize-none bg-transparent text-xs text-[#32497f] placeholder:text-[#8492b2] focus:outline-none"
                  />
                  <div className="flex items-center justify-between pt-1.5 mt-1 border-t border-[#eef1f6]">
                    <span
                      title="Attachments"
                      className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#7080a5] opacity-70"
                    >
                      <SvgAttachment01 size={15} stroke="currentColor" />
                    </span>
                    <button
                      type="submit"
                      aria-label="Post Comment"
                      disabled={busy || !commentText.trim()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#133463] px-3 py-1 text-[11.5px] font-bold text-white disabled:opacity-40 hover:bg-[#1b4582] transition-colors"
                    >
                      <SvgSend03Solid size={13} fill="currentColor" />
                      <span>Send</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="text-center text-[11.5px] text-[#8492b2]">
                  Save as Draft first to attach team comments.
                </div>
              )}
            </div>
          )}

          {sideTab === "activity" && (
            <div className="kib-drawer-sheet">
              {events.length === 0 ? (
                <div className="kib-drawer-empty">
                  <SvgClock size={24} stroke="#7c8eb3" />
                  <div>
                    <div className="font-bold text-[#133463]">Activity Log</div>
                    <div className="text-[12px] text-[#8492b2] mt-1">
                      Events appear here once this invoice is saved.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {[...events].reverse().map((ev, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 text-xs border-b border-[#eaedf2] pb-2.5 last:border-0"
                    >
                      <div className="w-2 h-2 rounded-full bg-[#2490ce] mt-1.5 shrink-0" />
                      <div className="flex-1">
                        <div className="text-[11px] text-[#7080a5]" title={(ev.at || "").slice(0, 16).replace("T", " ")}>
                          <b className="text-[#133463]">{ev.by || "Kira"}</b> · {relTime(ev.at)}
                        </div>
                        <div className="text-[#32497f]">{ev.text || ev.kind}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          </div>
        </aside>
        </div>
      </div>

      {/* Kira' Mark as Paid dialog */}
      {payModal && invoice && (
        <div className="kid-overlay" role="presentation" onClick={() => !busy && setPayModal(false)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Mark as Paid"
            className="kid-dialog"
            onSubmit={handleConfirmPay}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && !busy && setPayModal(false)}
          >
            <div className="kid-head">
              <SvgIcon d={D_CHECK_CIRCLE} size={22} />
              <span>Mark as Paid</span>
            </div>
            <div className="kid-card">
              <label className="kid-field">
                <span>Payment Date</span>
                <input
                  type="date"
                  required
                  min={invoice.issue_date || undefined}
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                />
              </label>
              <label className="kid-field">
                <span>Pay In Category</span>
                <select value={payAcctId} onChange={(e) => setPayAcctId(e.target.value)}>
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
                <input
                  type="text"
                  placeholder="e.g. Check #1234"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                />
              </label>
              <label className="kid-field">
                <span>
                  Internal Memo <em>(Optional)</em>
                </span>
                <textarea rows={3} placeholder="Add a note…" value={payMemo} onChange={(e) => setPayMemo(e.target.value)} />
              </label>
            </div>
            <div className="kid-note">
              <SvgIcon d={D_INFO} size={18} />
              <span>
                By selecting “Mark as Paid” you are confirming that this payment was collected outside of Kira. This
                action cannot be undone.
              </span>
            </div>
            <div className="kid-foot">
              <button type="button" className="kid-cancel" disabled={busy} onClick={() => setPayModal(false)}>
                Cancel
              </button>
              <button type="submit" className="kid-confirm paid" disabled={busy || !payDate}>
                Mark as Paid
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Kira' Void Invoice dialog */}
      {voidModal && invoice && (
        <div className="kid-overlay" role="presentation" onClick={() => !busy && setVoidModal(false)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Void Invoice"
            className="kid-dialog"
            onSubmit={handleConfirmVoid}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && !busy && setVoidModal(false)}
          >
            <div className="kid-head">
              <SvgIcon d={D_SLASH_CIRCLE} size={22} />
              <span>Void Invoice</span>
            </div>
            <div className="kid-card">
              <label className={`kid-field ${noVoidDates ? "invalid" : ""}`}>
                <span>Void Date</span>
                <span className="kid-date-wrap">
                  <input
                    type="date"
                    min={voidMin || undefined}
                    max={voidMax}
                    disabled={noVoidDates}
                    value={voidDate}
                    onChange={(e) => setVoidDate(e.target.value)}
                  />
                  {voidDate === voidMax && <span className="kid-today">TODAY</span>}
                </span>
              </label>
              {noVoidDates && <div className="kid-error">No eligible void dates are available.</div>}
              <label className="kid-field">
                <span>
                  Internal Memo <em>(Optional)</em>
                </span>
                <textarea
                  rows={3}
                  placeholder="Add a note…"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                />
              </label>
            </div>
            <div className="kid-note">
              <SvgIcon d={D_INFO} size={18} />
              <span>
                By selecting “Void Invoice” you are canceling this invoice and confirming that it should no longer be
                paid by the recipient. This action cannot be undone.
              </span>
            </div>
            <div className="kid-foot">
              <button type="button" className="kid-cancel" disabled={busy} onClick={() => setVoidModal(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="kid-confirm void"
                disabled={busy || noVoidDates || !voidDate || voidDate < voidMin || voidDate > voidMax}
              >
                Void Invoice
              </button>
            </div>
          </form>
        </div>
      )}

      <InvoiceProfileModal
        open={profileOpen}
        onClose={closeProfile}
        onOpenConnections={onOpenConnections}
        onSaved={(p) => {
          setProfile(p);
          closeProfile();
          onChanged("Saved the invoice profile");
        }}
      />

      {discardConfirm && (
        <AlertModal
          open
          title="Delete Invoice?"
          icon={<SvgAlertTriangle size={20} stroke="currentColor" />}
          boldTitle={false}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          confirmVariant="error"
          onConfirm={() => {
            setDiscardConfirm(false);
            onBack();
          }}
          onCancel={() => setDiscardConfirm(false)}
        >
          This invoice will be permanently deleted from Kira.
        </AlertModal>
      )}

      {deleteConfirm && invoice && (
        <AlertModal
          open
          title={`Delete ${invoice.number}?`}
          confirmLabel="Delete Invoice"
          cancelLabel="Cancel"
          confirmVariant="error"
          onConfirm={handleDelete}
          onCancel={() => setDeleteConfirm(false)}
        >
          This removes invoice {invoice.number} ({fmtCurrency(total)}) and deletes any linked AR
          journal entry.
        </AlertModal>
      )}
    </div>
  );
}
