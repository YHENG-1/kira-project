import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  ArrowUpRight,
  GitMerge,
  FileCheck2,
  Plus,
  Mail,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  User,
  X,
} from "lucide-react";
import { api, fmtCents, fmtCurrency, getCategoryColor, getKiraAvatarColor } from "../api";
import { KiraChart } from "../components/KiraChart";
import { KiraCheckbox, ToggleButtons } from "../components/KiraUI";
import {
  DSvgArrowUpRight,
  DSvgChevronDown,
  DSvgFilterFunnel02,
  DSvgGrid01,
  DSvgStars01,
  DSvgUser01,
  DSvgZapFast,
} from "../components/KiraPageIcons";
import { getParty, listParties, mergeParties, requestPartyW9, updateTransaction } from "../graphql/books";
import { XClose } from "@untitled-ui/icons-react";
import { Picker, glyphFor, type PickOption } from "./CategoriesView";
import { ColumnSwitch } from "./CategoryPage";
import { dimensionOptions, useDimensions } from "./DimensionsView";
import { useDimensionColumn } from "../components/transactionColumns";
import {
  currentPeriod,
  Period,
  periodRange,
  WORKSPACE_SLUG,
} from "../routing";
import {
  ActivityPeriodBand,
  DisclosureButton,
  PartyTransactions,
  type TxnEditing,
  PartyTrend,
  periodDisplayName,
  SvgArchive,
} from "./PartiesActivity";
import { SkeletonTableRows } from "../components/Skeleton";
import { dateAgeMinutes, dateFromNow } from "../relativeTime";

interface PartiesProps {
  initialKind?: string;
  initialPartyId?: number;
  initialCreate?: boolean;
  editMode?: boolean;
  period?: Period;
  periods?: any[];
  onOpenPartyPage?: (kind: "customer" | "vendor", partyId: number, period: Period) => void;
  onInspectTxn: (id: number) => void;
  /** Kira' permission checks: Transactions Update (View | Edit, row pickers) and Vendors Create / Update (New
   * Customer, Request W-9). Kira's Read Only entity role has neither. */
  canEdit?: boolean;
  accounts?: any[];
  /** Tells the app which section is open, so it can hide View | Edit on 1099 Readiness as Kira does. */
  onSectionChange?: (section: "directory" | "activity" | "1099") => void;
}

const CAT_BAR_COLORS = ["#00a3fc", "#41adff", "#0cd9fc", "#5ee38f", "#a78bfa", "#98a4bf"];
// Kira' InsightsRail tones for the category breakdown: category-1 … category-5, then "other".
const CAT_TONES = ["#dc812d", "#7597e8", "#7b82d0", "#d382e0", "#f0c556"];
const CAT_OTHER_TONE = "#d6dbe5";

const ALPHABET = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")];
const ACTIVE_WITHIN_LABEL: Record<number, string> = { 30: "30 days", 90: "90 days", 365: "1 year" };

/** Kira' Bs: a name's group letter, "#" for anything not starting with A to Z. */
function letterOf(name?: string | null): string {
  const ch = (name || "").trim().charAt(0).toLocaleUpperCase();
  return /^[A-Z]$/.test(ch) ? ch : "#";
}

/** Kira' activeWithinDays: the last activity falls on or after the day N days ago (later dates included). */
function isActiveWithin(lastDate: string | null | undefined, days: number): boolean {
  if (!lastDate) return false;
  return dateAgeMinutes(lastDate) <= days * 24 * 60;
}

/** cubic-bezier(x1, y1, x2, y2) as a function of progress, for the alphabet's scroll animation. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t: number) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i += 1) {
      const mid = (lo + hi) / 2;
      if (bx(mid) < x) lo = mid;
      else hi = mid;
    }
    return by((lo + hi) / 2);
  };
}
// Kira' letter jump: motion's animate(from, to) over clamp(0.2 + sqrt(distance) / 100, 0.3, 0.7) s on this curve.
const LETTER_EASE = cubicBezier(0.65, 0, 0.35, 1);
const letterJumpSeconds = (distance: number) => Math.min(0.7, Math.max(0.3, 0.2 + Math.sqrt(distance) / 100));

/** Kira' alphabet pill: 27 letters, the ones without a row greyed and disabled, and a white disc that slides to the
 * active letter (transform .18s cubic-bezier(.22,1,.36,1); it snaps without animating after a resize). */
const AlphabetNav: React.FC<{ label: string; plural: string; active: string; available: Set<string>; onSelect: (l: string) => void }> = ({
  label,
  plural,
  active,
  available,
  onSelect,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const spots = useRef<Map<string, { left: number; top: number }>>(new Map());
  const activeRef = useRef(active);
  activeRef.current = active;
  const place = React.useCallback(() => {
    const ind = indicatorRef.current;
    if (!ind) return;
    const spot = spots.current.get(activeRef.current);
    ind.classList.toggle("visible", Boolean(spot));
    if (spot) {
      ind.style.setProperty("--indicator-x", `${spot.left}px`);
      ind.style.setProperty("--indicator-y", `${spot.top}px`);
    }
  }, []);
  useLayoutEffect(place, [active, place]);
  useEffect(() => {
    const nav = navRef.current;
    const ind = indicatorRef.current;
    if (!nav || !ind) return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      spots.current = new Map(
        Array.from(nav.querySelectorAll<HTMLElement>("[data-letter]"), (el) => [el.dataset.letter || "", { left: el.offsetLeft, top: el.offsetTop }])
      );
      ind.classList.remove("animated");
      place();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => ind.classList.add("animated"));
    });
    ro.observe(nav);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [place]);
  return (
    <nav ref={navRef} aria-label={`${label} alphabet`} className="pt-alpha-nav">
      <span ref={indicatorRef} className="pt-alpha-indicator" aria-hidden="true" />
      {ALPHABET.map((letter) => {
        const on = available.has(letter);
        const current = active === letter;
        return (
          <button
            key={letter}
            type="button"
            data-letter={letter}
            disabled={!on}
            aria-current={current ? "true" : undefined}
            aria-label={letter === "#" ? `Jump to ${plural} not starting with a letter` : `Jump to ${plural} starting with ${letter}`}
            onClick={() => onSelect(letter)}
            className={`pt-alpha-btn ${on ? "available" : ""} ${current ? "active" : ""}`}
          >
            {letter}
          </button>
        );
      })}
    </nav>
  );
};

function fmtTopPartyAmount(val: number): string {
  const abs = Math.abs(val || 0);
  const isWhole = Math.abs(abs - Math.round(abs)) < 0.005;
  return new Intl.NumberFormat("en-MY", {
    style: "currency",
    currency: "MYR",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(abs);
}

/* Exact Kira SVGs extracted from live DOM */
const SvgBuilding02 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBuilding02" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M15 21v-5.4c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C14.24 14 13.96 14 13.4 14h-2.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C9 14.76 9 15.04 9 15.6V21M3 7a3 3 0 0 0 6 0 3 3 0 1 0 6 0 3 3 0 1 0 6 0M6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 3 18.92 3 17.8 3H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 4.52 3 5.08 3 6.2v11.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21" />
  </svg>
);

const SvgBuilding07 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBuilding07" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7.5 11H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 11.76 3 12.04 3 12.6V21m13.5-10h2.9c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C21 11.76 21 12.04 21 12.6V21m-4.5 0V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.98 3 14.42 3 13.3 3h-2.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C7.5 4.52 7.5 5.08 7.5 6.2V21M22 21H2m9-14h2m-2 4h2m-2 4h2" />
  </svg>
);

const SvgUserCircle = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUserCircle" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5.316 19.438A4 4 0 0 1 9 17h6a4 4 0 0 1 3.684 2.438M16 9.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0m6 2.5c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10" />
  </svg>
);

const SvgCreditCardAngle = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 26 24" data-name="SvgCreditCardAngle" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="m20.66 5.268-17.32 10m9.794-1.036-4.33 2.5M2.44 13.709l3.8 6.582c.56.97.84 1.455 1.243 1.716a2 2 0 0 0 1.194.32c.48-.025.964-.305 1.934-.865l11.778-6.8c.97-.56 1.455-.84 1.717-1.243a2 2 0 0 0 .32-1.194c-.026-.48-.306-.964-.866-1.934l-3.8-6.582c-.56-.97-.84-1.455-1.242-1.717a2 2 0 0 0-1.194-.32c-.48.026-.965.306-1.935.866l-11.778 6.8c-.97.56-1.455.84-1.716 1.243a2 2 0 0 0-.32 1.194c.025.479.305.964.865 1.934" />
  </svg>
);

const SvgInvoicing = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgInvoicing" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M20 7v-.2c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h3.7" />
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M15.213 18.5c.312.595.936 1 1.654 1H19a2 2 0 1 0 0-4h-2a2 2 0 1 1 0-4h2.133c.718 0 1.342.406 1.654 1M18 10v1.5m0 8V21M12 11H8m2 4H8m7-8H8" />
  </svg>
);

const SvgImage01 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgImage01" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M16.2 21H6.931c-.605 0-.908 0-1.049-.12a.5.5 0 0 1-.173-.42c.014-.183.228-.397.657-.826l8.503-8.503c.396-.396.594-.594.822-.668a1 1 0 0 1 .618 0c.228.074.426.272.822.668L21 15v1.2M16.2 21c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 18.72 21 17.88 21 16.2M16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4M10.5 8.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0" />
  </svg>
);

const SvgUpload01 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUpload01" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 15v1.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V15m14-7-5-5m0 0L7 8m5-5v12" />
  </svg>
);

const SvgPlus = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPlus" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m-7-7h14" />
  </svg>
);

const SvgBank = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBank">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9v8m4.5-8v8m5-8v8M19 9v8M3 18.6v.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 21 4.04 21 4.6 21h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 20.24 21 19.96 21 19.4v-.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C20.24 17 19.96 17 19.4 17H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 17.76 3 18.04 3 18.6m8.653-15.523-7.4 1.645c-.447.099-.67.149-.838.269a1 1 0 0 0-.334.417C3 5.597 3 5.826 3 6.283V7.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 9 4.04 9 4.6 9h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 8.24 21 7.96 21 7.4V6.283c0-.457 0-.686-.081-.875a1 1 0 0 0-.334-.417c-.167-.12-.39-.17-.838-.27l-7.4-1.644a2 2 0 0 0-.26-.049 1 1 0 0 0-.174 0c-.066.006-.13.02-.26.05" />
  </svg>
);

const SvgMail01 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMail01">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m2 7 8.165 5.715c.661.463.992.695 1.351.784a2 2 0 0 0 .968 0c.36-.09.69-.32 1.351-.784L22 7M6.8 20h10.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C22 17.72 22 16.88 22 15.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C19.72 4 18.88 4 17.2 4H6.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C2 6.28 2 7.12 2 8.8v6.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C4.28 20 5.12 20 6.8 20" />
  </svg>
);

const SvgMoneyMove = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMoneyMove">
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
      <path d="M12 14.8c0 1.546 1.343 2.8 3 2.8h3c1.657 0 3-1.254 3-2.8S19.657 12 18 12h-3c-1.657 0-3-1.254-3-2.8s1.343-2.8 3-2.8h3c1.657 0 3 1.254 3 2.8M16.5 5v14M9 18H4.5m3-5.5H3M9 7H5" />
    </g>
  </svg>
);

const SvgClock = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgClock" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10" />
  </svg>
);

const SvgInfoCircle = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgInfoCircle" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 16v-4m0-4h.01M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10" />
  </svg>
);

const SvgDotsVerticalSolid = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" data-name="SvgDotsVerticalSolid">
    <g fill="currentColor" fillRule="evenodd" clipRule="evenodd">
      <path d="M10 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0M10 5a2 2 0 1 1 4 0 2 2 0 0 1-4 0M10 19a2 2 0 1 1 4 0 2 2 0 0 1-4 0" />
    </g>
  </svg>
);

const SvgCurrencyDollar = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCurrencyDollar" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 16a4 4 0 0 0 4 4h4a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h4a4 4 0 0 1 4 4m-6-6v20" />
  </svg>
);

const SvgPercent02 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPercent02" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M19 5 5 19M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0" />
  </svg>
);

const SvgLayoutLeft = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLayoutLeft">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9 3v18M7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3" />
  </svg>
);

const SvgSearchSm = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgSearchSm" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m21 21-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0" />
  </svg>
);

const SvgParagraphSpacing = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgParagraphSpacing">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21 10h-8m8-4h-8m8 8h-8m8 4h-8m-7 2V4m0 16-3-3m3 3 3-3M6 4 3 7m3-3 3 3" />
  </svg>
);

const SvgParagraphSpacing02 = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgParagraphSpacing02">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 9.926h-8m8-3.951h-8m8 7.901h-8m8 3.951h-8m-7-7.506V4m3 3.358-3 2.963-3-2.963m3 6.32V20m-3-3.358 3-2.963 3 2.963" />
  </svg>
);

const SvgChevronDown = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgChevronDown" aria-hidden="true">
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
  </svg>
);

const SvgArrowSort = ({ asc, className }: { asc: boolean; className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="100%"
    height="100%"
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgArrowDown"
    aria-hidden="true"
    className={className}
    style={{ transform: asc ? "rotate(180deg)" : undefined }}
  >
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 5v14m0 0 7-7m-7 7-7-7" />
  </svg>
);

/**
 * Exact 12-month inline SVG bar sparkline from PartiesApplication-BFqZURLL.js
 */
const Party12MonthBars: React.FC<{ seed: number; color: string }> = ({
  seed,
  color,
}) => {
  const bars = Array.from({ length: 12 }, (_, i) => {
    const v = Math.abs(Math.sin(seed * 1.7 + i * 0.85)) * 0.8 + 0.2;
    return v;
  });
  return (
    <svg width={132} height={28} className="inline-block">
      {bars.map((v, i) => {
        const h = Math.max(3, Math.round(v * 24));
        return (
          <rect
            key={i}
            x={i * 11}
            y={26 - h}
            width={7.5}
            height={h}
            rx={1.5}
            fill={color || "#32497f"}
            opacity={i >= 9 ? 0.95 : 0.45}
          />
        );
      })}
    </svg>
  );
};

export const PartiesView: React.FC<PartiesProps> = ({
  initialKind = "vendor",
  initialPartyId,
  initialCreate = false,
  editMode = false,
  period: initialPeriodProp,
  periods: closedPeriods = [],
  onOpenPartyPage,
  onInspectTxn,
  canEdit = true,
  accounts = [],
  onSectionChange,
}) => {
  const [mounted, setMounted] = useState(false);
  const [kind, setKind] = useState<string>(initialKind === "all" ? "vendor" : initialKind);
  const [subTab, setSubTab] = useState<"directory" | "activity" | "1099">("activity");
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const sectionMenuRef = useRef<HTMLDivElement>(null);

  const [activePeriod, setActivePeriod] = useState<Period>(() => initialPeriodProp || currentPeriod("month"));
  const [search, setSearch] = useState("");
  // Kira' alphabet: the letter of the group at the top of the list (a scroll spy), "#" until the list has loaded.
  const [activeLetter, setActiveLetter] = useState<string>("#");
  const [letterRequest, setLetterRequest] = useState<{ id: number; letter: string }>({ id: 0, letter: "#" });
  const dirViewportRef = useRef<HTMLDivElement>(null);
  const letterAnim = useRef<{ stop: () => void } | null>(null);
  const letterTarget = useRef<number | null>(null);
  // Total Customers' card: pressing it shows every customer again (Kira' "Total Customers: show all customers").
  const [showAllPressed, setShowAllPressed] = useState(false);
  const [filterNew, setFilterNew] = useState(false);
  // Kira' activity filter: one of all / uncategorized / multiple-categories (the rail cards and the Filter menu).
  const [activeFilter, setActiveFilter] = useState<"all" | "uncategorized" | "multiple-categories">("all");
  const filterMultiCat = activeFilter === "multiple-categories";
  const filterUncat = activeFilter === "uncategorized";
  const [filterCatId, setFilterCatId] = useState<number | null>(null);
  const [filterCatName, setFilterCatName] = useState<string>("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [groupsExpanded, setGroupsExpanded] = useState(true);
  const [collapsedLetters, setCollapsedLetters] = useState<Set<string>>(new Set());
  const [sortField, setSortField] = useState<"name" | "last_date" | "total_volume" | "category">("name");
  const [sortAsc, setSortAsc] = useState(true);

  const [totalPeriod, setTotalPeriod] = useState<"all" | "30d" | "90d" | "1y">("all");
  const [totalPeriodOpen, setTotalPeriodOpen] = useState(false);
  // Total Customers' period also filters the list (Kira' filters.activeWithinDays, chip "Active within 30 days").
  const activeWithinDays = totalPeriod === "30d" ? 30 : totalPeriod === "90d" ? 90 : totalPeriod === "1y" ? 365 : null;
  const [topPeriod, setTopPeriod] = useState<"30d" | "90d" | "1y" | "all">("30d");
  const [topPeriodOpen, setTopPeriodOpen] = useState(false);
  const [topMode, setTopMode] = useState<"amounts" | "percentages">("amounts");
  const [outstandingMode, setOutstandingMode] = useState<"amounts" | "percentages">("amounts");
  // Revenue / Spend by Category starts on percentages in Kira (useState(`share`)).
  const [catMode, setCatMode] = useState<"amount" | "share">("share");
  const [catHover, setCatHover] = useState<number | "other" | null>(null);
  // Activity: which parties are open to their transactions (all closed whenever the period changes), whether the
  // chevrons animate (only after a click), and the transactions ticked in Edit mode.
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [animateDisclosures, setAnimateDisclosures] = useState(false);
  const [selectedTxnIds, setSelectedTxnIds] = useState<Set<number>>(new Set());

  const [parties, setParties] = useState<any[]>([]);
  const [overview, setOverview] = useState<any | null>(null);
  const [dirOverview, setDirOverview] = useState<any | null>(null);
  const [loadingDir, setLoadingDir] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(initialPartyId || null);
  const [detail, setDetail] = useState<any>(null);

  // Merge candidates state
  const [mergeCandidates, setMergeCandidates] = useState<any[]>([]);
  const [activeMergeGroup, setActiveMergeGroup] = useState<any | null>(null);
  const [primaryPartyId, setPrimaryPartyId] = useState<number | null>(null);
  const [selectedPartyIds, setSelectedPartyIds] = useState<Set<number>>(new Set());

  // 1099 Readiness state
  const [readinessRows, setReadinessRows] = useState<any[]>([]);
  const [w9Filter, setW9Filter] = useState<"all" | "missing" | "awaiting" | "received" | "not_required">("all");

  // Create a Vendor / Customer 3-tab modal state
  const [newPartyOpen, setNewPartyOpen] = useState<boolean>(
    initialCreate || window.location.pathname.endsWith("/create")
  );
  const [modalTab, setModalTab] = useState<"profile" | "payments" | "tax">("profile");
  const [newPartyName, setNewPartyName] = useState("");
  const [partyEntityType, setPartyEntityType] = useState("Business");
  const [legalName, setLegalName] = useState("");
  const [website, setWebsite] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [showDescription, setShowDescription] = useState(false);
  const [description, setDescription] = useState("");
  const [newPartyEmail, setNewPartyEmail] = useState("");
  const [extraContacts, setExtraContacts] = useState<{ name: string; email: string }[]>([]);
  const [showAddress, setShowAddress] = useState(false);
  const [addressStreet, setAddressStreet] = useState("");
  const [addressCity, setAddressCity] = useState("");
  const [addressState, setAddressState] = useState("");
  const [addressZip, setAddressZip] = useState("");
  const [paymentDest, setPaymentDest] = useState<"ach" | "check" | "kirapay" | null>(null);
  const [routingNumber, setRoutingNumber] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [taxActionMode, setTaxActionMode] = useState<"none" | "upload" | "request">("none");
  const [taxTin, setTaxTin] = useState("");
  const [taxClassification, setTaxClassification] = useState("C-Corp");

  const isCustomer = kind === "customer";
  const singularLabel = isCustomer ? "Customer" : "Vendor";
  const pluralLabel = isCustomer ? "Customers" : "Vendors";
  const baseSectionSlug = isCustomer ? "customers" : "vendors";

  useLayoutEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setKind(initialKind === "all" ? "vendor" : initialKind);
  }, [initialKind]);

  useEffect(() => {
    if (initialCreate || window.location.pathname.endsWith("/create")) {
      setNewPartyOpen(true);
    }
  }, [initialCreate]);

  useEffect(() => {
    if (!sectionMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (!sectionMenuRef.current?.contains(e.target as Node)) {
        setSectionMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [sectionMenuOpen]);

  const openCreateModal = () => {
    setModalTab("profile");
    setNewPartyOpen(true);
    const targetUrl = `/@${WORKSPACE_SLUG}/${baseSectionSlug}/create`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState(null, "", targetUrl);
    }
  };

  const closeCreateModal = () => {
    setNewPartyOpen(false);
    const baseUrl = `/@${WORKSPACE_SLUG}/${baseSectionSlug}`;
    if (window.location.pathname.endsWith("/create")) {
      window.history.pushState(null, "", baseUrl);
    }
  };

  const periodSpan = useMemo(() => periodRange(activePeriod), [activePeriod]);
  const periodTitle = useMemo(() => periodDisplayName(activePeriod), [activePeriod]);
  const lockedMonths = useMemo(
    () => new Set((closedPeriods || []).filter((p: any) => p.closed).map((p: any) => p.key)),
    [closedPeriods]
  );

  const loadDirectory = () => {
    setLoadingDir(true);
    const { start, end } = periodRange(activePeriod);
    api<any>(`/api/parties/overview?kind=${kind}&start=${start}&end=${end}`)
      .then((res) => {
        setOverview(res);
        setParties(res?.parties || []);
        if (initialPartyId) setSelectedId(initialPartyId);
      })
      .catch(() => {
        listParties(kind)
          .then((list) => {
            setParties(list);
            if (initialPartyId) setSelectedId(initialPartyId);
          })
          .catch(() => undefined);
      })
      .finally(() => setLoadingDir(false));
    api(`/api/parties/merge-candidates?kind=${kind}`)
      .then((res: any) => setMergeCandidates(Array.isArray(res) ? res : res?.items || []))
      .catch(() => undefined);
    api("/api/parties/1099-readiness")
      .then((res: any) => setReadinessRows(Array.isArray(res) ? res : res?.items || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (subTab !== "directory") return;
    const daysMap: Record<string, string> = { "30d": "30", "90d": "90", "1y": "365" };
    const q = daysMap[topPeriod] ? `&days=${daysMap[topPeriod]}` : "";
    api<any>(`/api/parties/overview?kind=${kind}${q}`)
      .then(setDirOverview)
      .catch(() => undefined);
  }, [kind, subTab, topPeriod]);

  useEffect(() => {
    const next = initialKind === "all" ? "vendor" : initialKind;
    setKind(next);
    setSelectedId(initialPartyId || null);
    setFilterNew(false);
    setActiveFilter("all");
    setFilterCatId(null);
    setFilterCatName("");
    setActiveLetter("#");
    if (next === "customer" && subTab === "1099") {
      setSubTab("activity");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKind]);

  useEffect(() => {
    loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, periodSpan.start, periodSpan.end]);

  useEffect(() => {
    if (initialPartyId) setSelectedId(initialPartyId);
  }, [initialPartyId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    getParty(selectedId).then(setDetail);
  }, [selectedId]);

  const filteredParties = useMemo(() => {
    const rows = parties.filter((p) => {
      if (subTab === "activity" && !(p.period_count > 0)) return false;
      if (filterNew && !p.is_new) return false;
      if (filterMultiCat && !p.multiple_categories) return false;
      if (filterUncat && !p.uncategorized) return false;
      if (filterCatId !== null) {
        const cats: any[] = p.categories || [];
        if (!cats.some((c) => c.id === filterCatId)) return false;
      }
      const matchesSearch =
        !search.trim() ||
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        (p.description || "").toLowerCase().includes(search.toLowerCase()) ||
        (p.categories || []).some((c: any) => c.name.toLowerCase().includes(search.toLowerCase()));
      if (!matchesSearch) return false;
      if (subTab === "directory" && activeWithinDays !== null && !isActiveWithin(p.last_date, activeWithinDays)) return false;
      return true;
    });
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortField === "name") {
        cmp = (a.name || "").localeCompare(b.name || "");
      } else if (sortField === "category") {
        const catName = (r: any) =>
          (r.categories || []).length > 1 ? "Multiple Categories" : r.categories?.[0]?.name || "Uncategorized";
        cmp = catName(a).localeCompare(catName(b)) || (a.name || "").localeCompare(b.name || "");
      } else if (sortField === "last_date") {
        // Kira sorts by the age of the last activity; parties with none go last either way.
        if (!a.last_date || !b.last_date) return a.last_date ? -1 : b.last_date ? 1 : 0;
        cmp = dateAgeMinutes(b.last_date) - dateAgeMinutes(a.last_date);
      } else {
        const av = subTab === "activity" ? Number(a.period_net ?? a.period_amount ?? 0) : Math.abs(a.outstanding || 0);
        const bv = subTab === "activity" ? Number(b.period_net ?? b.period_amount ?? 0) : Math.abs(b.outstanding || 0);
        cmp = av - bv;
      }
      return sortAsc ? cmp : -cmp;
    });
    return rows;
  }, [parties, subTab, search, activeWithinDays, filterNew, filterMultiCat, filterUncat, filterCatId, sortField, sortAsc]);

  // Letters with at least one row the filters and search leave (Kira' Vs over the filtered list).
  const availableLetters = useMemo(() => {
    const set = new Set<string>();
    for (const p of filteredParties) set.add(letterOf(p.name));
    return set;
  }, [filteredParties]);

  const groupedParties = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const p of filteredParties) {
      const key = letterOf(p.name);
      const list = map.get(key) || [];
      list.push(p);
      map.set(key, list);
    }
    // "#" first, then A to Z; a descending name sort reverses the groups too (Kira' Js).
    const groups = Array.from(map.entries()).sort((a, b) => (a[0] === b[0] ? 0 : a[0] === "#" ? -1 : b[0] === "#" ? 1 : a[0].localeCompare(b[0])));
    return sortAsc ? groups : groups.reverse();
  }, [filteredParties, sortAsc]);

  const topParties = useMemo(() => {
    const src = subTab === "activity" ? overview?.top_parties : dirOverview?.top_parties || overview?.top_parties;
    if (Array.isArray(src)) return src;
    return [...parties]
      .filter((p) => Math.abs(p.total_volume || 0) > 0)
      .sort((a, b) => Math.abs(b.total_volume || 0) - Math.abs(a.total_volume || 0))
      .slice(0, 5)
      .map((p) => ({ id: p.id, name: p.name, color: p.color, amount: Math.abs(p.total_volume || 0), pct: 0 }));
  }, [subTab, overview, dirOverview, parties]);

  const openParty = (pId: number) => {
    if (onOpenPartyPage) {
      onOpenPartyPage(isCustomer ? "customer" : "vendor", pId, activePeriod);
    } else {
      setSelectedId((cur) => (cur === pId ? null : pId));
    }
  };

  useEffect(() => {
    if (activePeriod.allTime) setFilterNew(false);
  }, [activePeriod.allTime]);
  const hasSidebarFilter = filterNew || activeFilter !== "all" || filterCatId !== null;
  const clearAllFilters = () => {
    setSearch("");
    if (subTab === "directory") setTotalPeriod("all");
    setFilterNew(false);
    setActiveFilter("all");
    setFilterCatId(null);
    setFilterCatName("");
  };

  const toggleSort = (field: "name" | "last_date" | "total_volume" | "category", initialAsc = true) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(initialAsc);
    }
  };

  // Activity rows open to their transactions; every row closes again when the period changes (Kira' resetKey).
  const activityRowIds = useMemo(
    () => filteredParties.filter((p) => subTab === "activity" && (p.period_count || 0) > 0).map((p) => p.id as number),
    [filteredParties, subTab]
  );
  useEffect(() => {
    setExpandedIds(new Set());
    setSelectedTxnIds(new Set());
    setAnimateDisclosures(false);
  }, [periodSpan.start, periodSpan.end, kind]);
  useEffect(() => {
    if (!editMode) setSelectedTxnIds(new Set());
  }, [editMode]);
  const allRowsCollapsed = activityRowIds.length ? activityRowIds.every((id) => !expandedIds.has(id)) : true;
  const allRowsExpanded = activityRowIds.length ? activityRowIds.every((id) => expandedIds.has(id)) : false;
  const toggleRow = (id: number) => {
    setAnimateDisclosures(true);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const selectTxns = (ids: number[], on: boolean) =>
    setSelectedTxnIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  // ---------------------------------------------------------------- Edit mode (Kira' Activity, observed 2026-11-26)
  // With nothing ticked, an open customer's Party and Category cells are pickers that change the transaction at once;
  // ticking rows swaps them back to text and brings the bulk bar (Party, Category, Total, ×, "Apply to N") over the
  // header. The last column can show Department or Location instead (Kira' "Choose transaction columns").
  const [txnReload, setTxnReload] = useState(0);
  const loadedTxns = useRef<Map<number, any>>(new Map());
  const onTxnsLoaded = React.useCallback((_partyId: number, rows: any[]) => {
    rows.forEach((t) => loadedTxns.current.set(t.id, t));
  }, []);
  const [allPartyNames, setAllPartyNames] = useState<{ name: string; color?: string }[]>([]);
  const editingActivity = editMode && canEdit && subTab === "activity";
  useEffect(() => {
    if (!editingActivity) return;
    listParties().then(
      (rows: any[]) => setAllPartyNames((rows || []).map((r) => ({ name: r.name, color: r.color }))),
      () => undefined
    );
  }, [editingActivity, txnReload]);
  const departments = useDimensions("department", txnReload);
  const locations = useDimensions("location", txnReload);
  const [dimColumn, setDimColumn] = useDimensionColumn();
  const shownColumn: "category" | "department" | "location" =
    (dimColumn === "department" && departments.length) || (dimColumn === "location" && locations.length) ? dimColumn : "category";
  const categoryOptions: PickOption[] = useMemo(
    () =>
      (accounts || [])
        .filter((a: any) => a.active !== false)
        .sort((a: any, b: any) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }))
        .map((a: any) => {
          // Kira' category pickers show the category's plain 20px glyph (no tile).
          const Glyph = glyphFor(a);
          return { value: String(a.id), label: a.name, icon: <Glyph width={20} height={20} className="cm-pick-glyph pa-pick-glyph" /> };
        }),
    [accounts]
  );
  const partyOptions: PickOption[] = useMemo(() => {
    const seen = new Map<string, string | undefined>();
    allPartyNames.forEach((p) => p.name && seen.set(p.name, p.color));
    parties.forEach((p) => p.name && !seen.has(p.name) && seen.set(p.name, p.color));
    return [
      { value: "No Party", label: "No Party" },
      ...[...seen.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, color]) => ({
          value: name,
          label: name,
          icon: (
            <span className="pa-pick-avatar" style={{ backgroundColor: getKiraAvatarColor(color || name) }}>
              {name.charAt(0).toUpperCase()}
            </span>
          ),
        })),
    ];
  }, [allPartyNames, parties]);
  const departmentOptions = useMemo(() => dimensionOptions(departments, "department"), [departments]);
  const locationOptions = useMemo(() => dimensionOptions(locations, "location"), [locations]);
  const [editError, setEditError] = useState("");
  const changeTxn = (id: number, change: { party?: string; accountId?: number; department?: number | null; location?: number | null }) =>
    updateTransaction(id, {
      ...(change.accountId !== undefined ? { category_account_id: change.accountId } : {}),
      ...(change.party !== undefined ? { party_name: change.party === "No Party" ? "" : change.party } : {}),
      ...(change.department !== undefined ? { department_id: change.department } : {}),
      ...(change.location !== undefined ? { location_id: change.location } : {}),
    });
  const afterEdit = () => {
    setTxnReload((n) => n + 1);
    loadDirectory();
  };
  const editOne = async (id: number, change: Parameters<typeof changeTxn>[1]) => {
    setEditError("");
    try {
      await changeTxn(id, change);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Transaction updates could not complete.");
    }
    afterEdit();
  };
  const txnEditing: TxnEditing | undefined = canEdit
    ? {
        column: shownColumn,
        columnSwitch: (
          <ColumnSwitch
            value={shownColumn}
            hasDepartments={departments.length > 0}
            hasLocations={locations.length > 0}
            onChange={setDimColumn}
          />
        ),
        partyOptions,
        categoryOptions,
        departmentOptions,
        locationOptions,
        onEdit: editOne,
      }
    : undefined;
  const pickedTxns = useMemo(
    () => [...selectedTxnIds].map((id) => loadedTxns.current.get(id)).filter(Boolean) as any[],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTxnIds, txnReload]
  );
  // The bar lines its controls up with the panel (the page header's box).
  const [bulkBox, setBulkBox] = useState<React.CSSProperties>({});
  const bulkOpen = editingActivity && selectedTxnIds.size > 0;
  useLayoutEffect(() => {
    if (!bulkOpen) return;
    const measure = () => {
      const r = document.querySelector(".kira-header")?.getBoundingClientRect();
      if (r) setBulkBox({ left: r.left, width: r.width });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [bulkOpen]);
  const [bulkParty, setBulkParty] = useState("");
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => {
    if (!selectedTxnIds.size) {
      setBulkParty("");
      setBulkCategory("");
    }
  }, [selectedTxnIds.size]);
  // The bar's placeholders show what the ticked rows share (Kira: the common party / category, muted).
  const commonOf = (key: (t: any) => string) => {
    const vals = new Set(pickedTxns.map(key));
    return vals.size === 1 ? [...vals][0] : "";
  };
  const applyBulk = async () => {
    setBulkBusy(true);
    setEditError("");
    try {
      for (const t of pickedTxns) {
        await changeTxn(t.id, {
          ...(bulkParty ? { party: bulkParty } : {}),
          ...(bulkCategory ? { accountId: Number(bulkCategory) } : {}),
        });
      }
      setSelectedTxnIds(new Set());
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Transaction updates could not complete.");
    } finally {
      setBulkBusy(false);
      afterEdit();
    }
  };

  // Kira' category totals: the top five categories by amount, then "Other"; shares of the positive total.
  const categoryRows = useMemo(() => {
    const totals: any[] = overview?.category_totals || [];
    const sum = totals.reduce((acc, c) => acc + (c.amount || 0), 0) || 1;
    const top = totals.slice(0, 5).map((c) => ({ ...c, share: (c.amount || 0) / sum }));
    const others = totals.slice(5);
    if (others.length) {
      const amt = others.reduce((acc, c) => acc + (c.amount || 0), 0);
      top.push({ id: null, name: "Other", amount: amt, share: amt / sum });
    }
    return top;
  }, [overview]);
  const fmtShare = (v: number) => {
    const pct = Math.round(v * 100);
    return pct === 0 && v > 0 ? "<1%" : `${pct}%`;
  };
  // Kira' Aggregation style: whole dollars, cents dropped ($16,949.99 -> $16,949).
  const fmtAggregation = (v: number) => {
    const whole = Math.trunc(v || 0);
    return `${whole < 0 ? "-" : ""}RM ${Math.abs(whole).toLocaleString("en-MY")}`;
  };

  // Kira shows the groups and the alphabet only while the list is sorted by name.
  const showLetterNav = subTab === "directory" && sortField === "name";
  const groupLetters = useMemo(() => groupedParties.map(([l]) => l), [groupedParties]);
  const allGroupsCollapsed = groupLetters.length > 0 && groupLetters.every((l) => collapsedLetters.has(l));
  const allGroupsExpanded = groupLetters.every((l) => !collapsedLetters.has(l));
  useEffect(() => {
    onSectionChange?.(subTab);
  }, [subTab, onSectionChange]);

  const stopLetterJump = () => {
    letterAnim.current?.stop();
    letterAnim.current = null;
  };
  // Clicking a letter opens its group if it was collapsed, marks it, and scrolls its heading to just under the sticky
  // column headings (Kira: offsetTop - 52, clamped to the scroll range; instant with reduced motion).
  const selectLetter = (letter: string) => {
    setCollapsedLetters((prev) => {
      if (!prev.has(letter)) return prev;
      const next = new Set(prev);
      next.delete(letter);
      return next;
    });
    setActiveLetter(letter);
    setLetterRequest((r) => ({ id: r.id + 1, letter }));
  };
  useLayoutEffect(() => {
    if (!letterRequest.id || !showLetterNav) return;
    const vp = dirViewportRef.current;
    const heading = vp?.querySelector<HTMLElement>(`[data-party-group="${CSS.escape(letterRequest.letter)}"]`);
    if (!vp || !heading) return;
    const head = vp.querySelector("thead")?.getBoundingClientRect().height ?? 52;
    const offset = heading.getBoundingClientRect().top - vp.getBoundingClientRect().top + vp.scrollTop;
    const target = Math.min(Math.max(offset - head, 0), vp.scrollHeight - vp.clientHeight);
    stopLetterJump();
    letterTarget.current = target;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const from = vp.scrollTop;
    if (reduce || Math.abs(target - from) < 1) {
      vp.scrollTo({ top: target, behavior: "instant" as ScrollBehavior });
      return;
    }
    const duration = letterJumpSeconds(Math.abs(target - from)) * 1000;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      vp.scrollTop = from + (target - from) * LETTER_EASE(t);
      if (t < 1) frame = requestAnimationFrame(step);
      else letterAnim.current = null;
    };
    frame = requestAnimationFrame(step);
    letterAnim.current = { stop: () => cancelAnimationFrame(frame) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letterRequest]);
  useEffect(() => stopLetterJump, []);
  // The scroll spy: the active letter is the last group whose heading starts above the column headings + 8px.
  const spyLetter = () => {
    if (!showLetterNav || letterAnim.current) return;
    const vp = dirViewportRef.current;
    if (!vp) return;
    if (letterTarget.current !== null) {
      if (Math.abs(vp.scrollTop - letterTarget.current) < 1) return;
      letterTarget.current = null;
    }
    const head = vp.querySelector("thead")?.getBoundingClientRect().height ?? 52;
    const line = vp.getBoundingClientRect().top + head + 8;
    let found: string | undefined;
    vp.querySelectorAll<HTMLElement>("[data-party-group]").forEach((el, i) => {
      if (i === 0 || el.getBoundingClientRect().top <= line) found = el.dataset.partyGroup;
    });
    if (found) setActiveLetter(found);
  };
  // A letter whose rows are filtered away hands over to the first group (Kira jumps there).
  useEffect(() => {
    if (!showLetterNav || availableLetters.has(activeLetter) || !groupLetters.length) return;
    selectLetter(groupLetters[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLetterNav, availableLetters, groupLetters]);
  // Any filter or search un-presses Total Customers (Kira' Al).
  useEffect(() => {
    if (activeWithinDays !== null || search.trim()) setShowAllPressed(false);
  }, [activeWithinDays, search]);

  const toggleLetterGroup = (letter: string) => {
    setCollapsedLetters((prev) => {
      const next = new Set(prev);
      if (next.has(letter)) next.delete(letter);
      else next.add(letter);
      return next;
    });
  };

  const handleCreateParty = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newPartyName.trim()) return;
    const created = await api<any>("/api/parties", {
      method: "POST",
      body: JSON.stringify({
        name: newPartyName.trim(),
        kind: isCustomer ? "customer" : "vendor",
        email: newPartyEmail.trim() || undefined,
      }),
    });
    setNewPartyName("");
    setLegalName("");
    setWebsite("");
    setAccountNumber("");
    setDescription("");
    setNewPartyEmail("");
    setExtraContacts([]);
    closeCreateModal();
    loadDirectory();
    if (created?.id) setSelectedId(created.id);
  };

  const handleConfirmMerge = async () => {
    if (!activeMergeGroup || !primaryPartyId) return;
    const secondaryIds = activeMergeGroup.candidates
      .map((c: any) => Number(c.id))
      .filter((id: number) => id !== primaryPartyId);
    await mergeParties(primaryPartyId, secondaryIds, activeMergeGroup.id || null);
    setActiveMergeGroup(null);
    setSelectedPartyIds(new Set());
    loadDirectory();
  };

  const handleRequestW9 = async (partyId: number) => {
    const updated = await requestPartyW9(partyId);
    setReadinessRows((prev) =>
      prev.map((r) => (r.partyId === partyId ? { ...r, w9Status: updated.w9_status === "awaiting_w9" ? "awaiting" : updated.w9_status || "awaiting" } : r))
    );
  };

  const toggleSelectParty = (id: number) => {
    setSelectedPartyIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openManualMerge = () => {
    const chosen = parties.filter((p) => selectedPartyIds.has(p.id));
    if (chosen.length < 2) return;
    setActiveMergeGroup({
      id: "",
      canonicalName: chosen[0].name,
      candidates: chosen.map((p) => ({
        id: p.id,
        name: p.name,
        transactionCount: p.transaction_count || 0,
      })),
    });
    setPrimaryPartyId(Number(chosen[0].id));
  };

  const handleBulkW9Request = async () => {
    const ids = Array.from(selectedPartyIds);
    for (const pid of ids) {
      await handleRequestW9(pid);
    }
    setSelectedPartyIds(new Set());
  };

  const sectionLabel =
    subTab === "directory" ? "Directory" : subTab === "activity" ? "Activity" : "1099 Readiness";

  const periodLabels: Record<string, string> = {
    all: "All time",
    "30d": "30 days",
    "90d": "90 days",
    "1y": "1 year",
  };

  const headerExtraTarget = mounted ? document.getElementById("kira-header-title-extra") : null;
  const bandTarget = mounted ? document.getElementById("kira-band-portal") : null;

  const renderPartyRow = (p: any) => {
    const active = p.id === selectedId;
    const contactEmail = p.email || "";
    const outstandingVal = Number(p.outstanding || p.outstanding_balance || 0);
    const overdueVal = Number(p.overdue || 0);
    const cats: any[] = p.categories || [];
    const primaryCat = cats[0];
    if (subTab === "activity") {
      // Kira' activity row: a disclosure (only when the party has transactions in the period), the party, its
      // category ("Multiple Categories" when more than one), the last 12 months and the money flow with its count.
      const count = p.period_count || 0;
      const hasTxns = count > 0;
      const expanded = expandedIds.has(p.id);
      const catLabel = cats.length > 1 ? "Multiple Categories" : primaryCat?.name || (p.uncategorized ? "Uncategorized" : "");
      const controls = `${p.id}-transactions`;
      return (
        <React.Fragment key={p.id}>
          <tr
            className={`pa-row ${hasTxns ? "clickable" : ""} ${active ? "active" : ""}`}
            data-party-activity-id={p.id}
            tabIndex={-1}
            onClick={(e) => {
              const el = e.target as HTMLElement;
              if (!hasTxns || el.closest("a, button, input, select, textarea, [role='button'], [role='link']")) return;
              toggleRow(p.id);
            }}
          >
            <td>
              <div className="pa-party">
                {hasTxns ? (
                  <DisclosureButton
                    expanded={expanded}
                    controls={controls}
                    label={`${expanded ? "Collapse" : "Expand"} ${p.name} transactions`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleRow(p.id);
                    }}
                  />
                ) : (
                  <span aria-hidden="true" />
                )}
                <div className="pa-party-main">
                  <span className="pa-avatar" style={{ backgroundColor: getKiraAvatarColor(p.color || p.name) }}>
                    {(p.name || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <div className="pa-party-text">
                    <button type="button" className="pa-party-link" title={p.name} onClick={() => openParty(p.id)}>
                      <span>{p.name}</span>
                      <DSvgArrowUpRight size={16} />
                    </button>
                    {p.description && p.description.toLowerCase() !== p.name.toLowerCase() && (
                      <div className="pa-party-sub" title={p.description}>
                        {p.description}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </td>
            <td>
              {hasTxns && catLabel ? (
                <span className="pa-cat">
                  <SvgArchive />
                  <span title={catLabel}>{catLabel}</span>
                </span>
              ) : (
                "—"
              )}
            </td>
            <td data-column="trend">
              <PartyTrend trend={p.trend} name={p.name} />
            </td>
            <td>
              <div className="pa-amount">{hasTxns || p.period_net ? fmtCents(Number(p.period_net ?? 0)) : "—"}</div>
              <div className="pa-amount-sub">
                {count} {count === 1 ? "Transaction" : "Transactions"}
              </div>
            </td>
          </tr>
          {hasTxns && (
            <tr className="pa-expand-row" aria-hidden={!expanded || undefined} data-expanded={expanded}>
              <td colSpan={4}>
                <div className="pa-expand-grid" data-expanded={expanded} {...(!expanded ? { inert: "" } : {})}>
                  <div className="pa-expand-inner">
                    <PartyTransactions
                      partyId={p.id}
                      partyName={p.name}
                      start={periodSpan.start}
                      end={periodSpan.end}
                      expanded={expanded}
                      editing={editMode && canEdit}
                      selected={selectedTxnIds}
                      onSelect={selectTxns}
                      onOpenTransaction={onInspectTxn}
                      edit={txnEditing}
                      reloadKey={txnReload}
                      onLoaded={onTxnsLoaded}
                    />
                  </div>
                </div>
              </td>
            </tr>
          )}
        </React.Fragment>
      );
    }
    return (
      <tr
        key={p.id}
        onClick={() => openParty(p.id)}
        className={`pt-row ${active ? "active" : ""}`}
      >
        {editMode && (
          <td onClick={(e) => e.stopPropagation()} style={{ width: 34, paddingRight: 0 }}>
            <KiraCheckbox
              checked={selectedPartyIds.has(p.id)}
              aria-label={`Select ${p.name}`}
              onChange={() => toggleSelectParty(p.id)}
            />
          </td>
        )}
        <td>
          <div className="pt-party-wrap">
            <span
              className="pt-avatar"
              style={{ backgroundColor: getKiraAvatarColor(p.color || p.name) }}
            >
              {(p.name || "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="pt-party-stack">
              <span className="pt-party-cell">
                <span className="pt-party-name" title={p.name}>
                  {p.name}
                </span>
                <span
                  className="pt-party-type-icon"
                  role="img"
                  aria-label="Business"
                >
                  <SvgBuilding07 />
                </span>
              </span>
              {p.description && p.description.toLowerCase() !== p.name.toLowerCase() && (
                <span className="pt-party-sub" title={p.description}>
                  {p.description}
                </span>
              )}
            </span>
          </div>
        </td>
        <td>
          {contactEmail ? (
            <span className="pt-contact-cell">
              <span className="pt-mail-ico"><SvgMail01 /></span>
              <span>{contactEmail}</span>
            </span>
          ) : null}
        </td>
        <td data-column="activity">
          {/* Kira: dayjs fromNow() ("12 days ago", "in 19 days"), no tooltip; "—" when there is none. */}
          {p.last_date ? (
            <span className="pt-activity-cell">
              <span className="pt-clock-ico"><SvgClock /></span>
              <span>{dateFromNow(p.last_date)}</span>
            </span>
          ) : (
            <span aria-label="Last activity unavailable">—</span>
          )}
        </td>
        <td className="num">
          {outstandingVal > 0 ? (
            <div className="pt-amt-stack">
              <span className="pt-amt-val">{fmtCurrency(outstandingVal)}</span>
              {overdueVal > 0 && <span className="pt-overdue-tag">Overdue</span>}
            </div>
          ) : (
            <span className="pt-muted-cell">—</span>
          )}
        </td>
      </tr>
    );
  };

  return (
    <>
      {editingActivity && selectedTxnIds.size > 0 && createPortal(
        // Kira' bulk bar (DimensionHeader, variant "summary"): a fixed 81px #f5f6f9 band over the page header with its
        // controls lined up on the panel: Party and Category (185px, 32px), Total, ×, and "Apply to N".
        <div className="pa-bulk" role="toolbar" aria-label="Change the selected transactions">
          <div className="pa-bulk-backdrop" />
          <div className="pa-bulk-inner" style={bulkBox}>
            <label className="pa-bulk-field">
              <span>Party</span>
              <Picker
                label="Party"
                value={bulkParty}
                options={partyOptions}
                placeholder={commonOf((t) => t.party?.name || "No Party") || "Party…"}
                searchable
                onChange={setBulkParty}
              />
            </label>
            <label className="pa-bulk-field">
              <span>Category</span>
              <Picker
                label="Select category"
                value={bulkCategory}
                options={categoryOptions}
                placeholder={commonOf((t) => t.category?.name || "Uncategorized") || "Category…"}
                searchable
                onChange={setBulkCategory}
              />
            </label>
            {editError && (
              <span className="pa-bulk-error" role="alert">
                {editError}
              </span>
            )}
            <div className="pa-bulk-actions">
              <span className="pa-bulk-total">
                <b>Total:</b>
                <span>{fmtCents(pickedTxns.reduce((sum, t) => sum + (t.amount || 0), 0))}</span>
              </span>
              <button type="button" className="pa-bulk-x" aria-label="Cancel transaction updates" onClick={() => setSelectedTxnIds(new Set())}>
                <XClose width={20} height={20} />
              </button>
              <button type="button" className="pa-bulk-apply" disabled={(!bulkParty && !bulkCategory) || bulkBusy} onClick={applyBulk}>
                <DSvgZapFast size={20} />
                Apply to {selectedTxnIds.size}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {editingActivity && !selectedTxnIds.size && editError && (
        <div className="pa-edit-error" role="alert">
          {editError}
        </div>
      )}
      {/* Portal 1: Section Switcher Dropdown inside .kira-header next to Title */}
      {headerExtraTarget &&
        createPortal(
          <div ref={sectionMenuRef} className="pa-section">
            <button
              type="button"
              className="pa-section-btn"
              aria-label={`${singularLabel} dashboard section: ${sectionLabel}`}
              aria-haspopup="menu"
              aria-expanded={sectionMenuOpen}
              onClick={() => setSectionMenuOpen((v) => !v)}
            >
              <span>{sectionLabel}</span>
              <DSvgChevronDown size={20} />
            </button>
            {sectionMenuOpen && (
              <div className="pa-section-menu" role="menu">
                {[
                  { id: "directory", label: "Directory" },
                  { id: "activity", label: "Activity" },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    aria-current={subTab === item.id ? "page" : undefined}
                    onClick={() => {
                      // Only the section changes: View / Edit (App's mode) carries over, as in Kira.
                      setSubTab(item.id as any);
                      setSectionMenuOpen(false);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>,
          headerExtraTarget
        )}

      {/* Portal 2: Blue Subheader Band — Kira Period Bar on Activity, Alphabet Bar on Directory */}
      {bandTarget &&
        createPortal(
          <div className={`kira-period-band pt-band ${subTab === "activity" ? "pa-band" : ""}`}>
            {subTab === "activity" ? (
              <ActivityPeriodBand
                period={activePeriod}
                onChange={setActivePeriod}
                monthCounts={overview?.month_transaction_counts ?? null}
                firstDate={overview?.first_transaction_date ?? null}
                lastDate={overview?.last_transaction_date ?? null}
                lockedMonths={lockedMonths}
                label={singularLabel}
              />
            ) : (
              showLetterNav && (
                <AlphabetNav
                  label={singularLabel}
                  plural={pluralLabel.toLowerCase()}
                  active={activeLetter}
                  available={availableLetters}
                  onSelect={selectLetter}
                />
              )
            )}

            {canEdit && (
              <button
                type="button"
                className="kira-pill-btn"
                onClick={openCreateModal}
              >
                <Plus size={18} strokeWidth={2} /> New {singularLabel}
              </button>
            )}
          </div>,
          bandTarget
        )}

      {/* Portal 3: Exact 3-Tab "Create a Vendor" / "Create a Customer" Modal */}
      {newPartyOpen &&
        createPortal(
          <div
            className="pt-modal-backdrop"
            onClick={closeCreateModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Create a ${singularLabel}`}
              className="pt-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <nav
                aria-label={`${singularLabel} sections`}
                className="pt-modal-nav"
              >
                <h1>
                  {isCustomer ? <User size={24} /> : <SvgBuilding02 />}
                  <span>Create a {singularLabel}</span>
                </h1>
                <div
                  role="tablist"
                  aria-label={`${singularLabel} sections`}
                  className="pt-modal-tabs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={modalTab === "profile"}
                    className={`pt-modal-tab ${modalTab === "profile" ? "active" : ""}`}
                    onClick={() => setModalTab("profile")}
                  >
                    <SvgUserCircle />
                    <span>Profile</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={modalTab === "payments"}
                    className={`pt-modal-tab ${modalTab === "payments" ? "active" : ""}`}
                    onClick={() => setModalTab("payments")}
                  >
                    <SvgCreditCardAngle />
                    <span>Payments</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={modalTab === "tax"}
                    className={`pt-modal-tab ${modalTab === "tax" ? "active" : ""}`}
                    onClick={() => setModalTab("tax")}
                  >
                    <SvgInvoicing />
                    <span>Tax Information</span>
                  </button>
                </div>
              </nav>

              <form
                className="pt-modal-form"
                onSubmit={(e) => handleCreateParty(e)}
              >
                <div className="pt-modal-body">
                  {modalTab === "profile" && (
                    <div
                      role="tabpanel"
                      aria-label="Profile"
                      style={{ display: "flex", flexDirection: "column", gap: 16 }}
                    >
                      {/* Card 1: Vendor Identity */}
                      <section
                        role="region"
                        aria-label={`${singularLabel} Identity`}
                        className="pt-modal-card"
                      >
                        <h2>{singularLabel} Identity</h2>

                        {/* Inner #f5f6f9 rounded-12px identity container */}
                        <div className="pt-identity-box">
                          <div className="pt-identity-row1">
                            <div className="pt-logo-box">
                              <button
                                type="button"
                                className="pt-logo-avatar"
                                aria-label={`Choose ${singularLabel.toLowerCase()} logo image`}
                                title="Choose logo image"
                              >
                                <SvgImage01 />
                              </button>
                              <button
                                type="button"
                                className="pt-logo-upload-badge"
                                aria-label="Upload Logo"
                                title="Upload Logo"
                              >
                                <SvgUpload01 />
                              </button>
                            </div>

                            <label className="pt-field">
                              <span>
                                Business Name <i title="Required">*</i>
                              </span>
                              <input
                                id="vendor-business-name"
                                type="text"
                                required
                                aria-label="Business Name *"
                                value={newPartyName}
                                onChange={(e) => setNewPartyName(e.target.value)}
                              />
                            </label>

                            <label className="pt-field">
                              <span>
                                Type <i title="Required">*</i>
                              </span>
                              <select
                                aria-label="Type *"
                                value={partyEntityType}
                                onChange={(e) => setPartyEntityType(e.target.value)}
                              >
                                <option value="Business">Business</option>
                                <option value="Individual">Individual</option>
                              </select>
                            </label>
                          </div>

                          <div className="pt-identity-row2">
                            <label className="pt-field">
                              <span>Legal Name</span>
                              <input
                                id="vendor-legal-name"
                                type="text"
                                aria-label="Legal Name"
                                value={legalName}
                                onChange={(e) => setLegalName(e.target.value)}
                              />
                            </label>

                            <label className="pt-field">
                              <span>Website</span>
                              <input
                                id="vendor-website"
                                type="text"
                                aria-label="Website"
                                value={website}
                                onChange={(e) => setWebsite(e.target.value)}
                              />
                            </label>
                          </div>
                        </div>

                        <label className="pt-field">
                          <span>Account Number</span>
                          <input
                            id="vendor-account-number"
                            type="text"
                            aria-label="Account Number"
                            value={accountNumber}
                            onChange={(e) => setAccountNumber(e.target.value)}
                          />
                        </label>

                        {!showDescription ? (
                          <button
                            type="button"
                            className="pt-btn-subtle"
                            onClick={() => setShowDescription(true)}
                          >
                            <SvgPlus />
                            <span>Add Description</span>
                          </button>
                        ) : (
                          <label className="pt-field">
                            <span>Description</span>
                            <input
                              type="text"
                              aria-label="Description"
                              value={description}
                              onChange={(e) => setDescription(e.target.value)}
                            />
                          </label>
                        )}
                      </section>

                      {/* Card 2: Contact */}
                      <section
                        role="region"
                        aria-label="Contact"
                        className="pt-modal-card compact"
                      >
                        <div className="pt-card-head-row">
                          <div>
                            <h2>Contact</h2>
                            <p>{singularLabel}’s contact details</p>
                          </div>
                          <button
                            type="button"
                            className="pt-btn-subtle"
                            aria-label="Add contact"
                            onClick={() =>
                              setExtraContacts((prev) => [...prev, { name: "", email: "" }])
                            }
                          >
                            <SvgPlus />
                            <span>Add</span>
                          </button>
                        </div>

                        <label className="pt-field">
                          <span>Primary Email</span>
                          <input
                            id="vendor-email"
                            type="email"
                            aria-label="Primary Email"
                            value={newPartyEmail}
                            onChange={(e) => setNewPartyEmail(e.target.value)}
                          />
                        </label>

                        {extraContacts.map((c, idx) => (
                          <div key={idx} className="pt-grid-2">
                            <label className="pt-field">
                              <span>Contact Name</span>
                              <input
                                type="text"
                                value={c.name}
                                onChange={(e) =>
                                  setExtraContacts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, name: e.target.value } : item
                                    )
                                  )
                                }
                              />
                            </label>
                            <label className="pt-field">
                              <span>Contact Email</span>
                              <input
                                type="email"
                                value={c.email}
                                onChange={(e) =>
                                  setExtraContacts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, email: e.target.value } : item
                                    )
                                  )
                                }
                              />
                            </label>
                          </div>
                        ))}
                      </section>

                      {/* Card 3: Addresses */}
                      <section
                        role="region"
                        aria-label="Addresses"
                        className="pt-modal-card compact"
                      >
                        <div className="pt-card-head-row">
                          <div>
                            <h2>Addresses</h2>
                            <p>{singularLabel}’s address details</p>
                          </div>
                          <button
                            type="button"
                            className="pt-btn-subtle"
                            onClick={() => setShowAddress((v) => !v)}
                          >
                            <SvgPlus />
                            <span>Add Address</span>
                          </button>
                        </div>

                        {showAddress && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                            <label className="pt-field">
                              <span>
                                Street Address <i>*</i>
                              </span>
                              <input
                                type="text"
                                value={addressStreet}
                                onChange={(e) => setAddressStreet(e.target.value)}
                              />
                            </label>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 100px 120px", gap: 16 }}>
                              <label className="pt-field">
                                <span>
                                  City <i>*</i>
                                </span>
                                <input
                                  type="text"
                                  value={addressCity}
                                  onChange={(e) => setAddressCity(e.target.value)}
                                />
                              </label>
                              <label className="pt-field">
                                <span>
                                  State <i>*</i>
                                </span>
                                <input
                                  type="text"
                                  value={addressState}
                                  onChange={(e) => setAddressState(e.target.value)}
                                />
                              </label>
                              <label className="pt-field">
                                <span>
                                  Postcode <i>*</i>
                                </span>
                                <input
                                  type="text"
                                  placeholder="e.g. 81310"
                                  value={addressZip}
                                  onChange={(e) => setAddressZip(e.target.value)}
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </section>
                    </div>
                  )}

                  {modalTab === "payments" && (
                    <div
                      role="tabpanel"
                      aria-label="Payments"
                      style={{ display: "flex", flexDirection: "column", gap: 16 }}
                    >
                      <section
                        role="region"
                        aria-label="Payment Destination"
                        className="pt-modal-card"
                      >
                        <div>
                          <h2>Payment Destination</h2>
                          <p className="pt-card-sub">
                            {singularLabel}’s payment and banking details
                          </p>
                        </div>

                        <div
                          role="group"
                          aria-label="New destination type"
                          className="pt-pay-group"
                        >
                          <button
                            type="button"
                            className={`pt-pay-card ${paymentDest === "ach" ? "active" : ""}`}
                            onClick={() => setPaymentDest("ach")}
                          >
                            <div className="pt-pay-left">
                              <span className="pt-pay-icon">
                                <SvgBank />
                              </span>
                              <div>
                                <b>Bank Transfer (DuitNow / IBG)</b>
                                <p>Interbank transfer to {singularLabel.toLowerCase()}’s Malaysian bank account.</p>
                              </div>
                            </div>
                            <div className="pt-pay-meta">
                              <span className="pt-pay-fee">RM 0.50 Fee</span>
                              <span className="pt-pay-days">
                                <SvgClock />
                                <span>1-2 days</span>
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            className={`pt-pay-card ${paymentDest === "check" ? "active" : ""}`}
                            onClick={() => setPaymentDest("check")}
                          >
                            <div className="pt-pay-left">
                              <span className="pt-pay-icon">
                                <SvgMail01 />
                              </span>
                              <div>
                                <b>Cheque</b>
                                <p>Mail a cheque to {singularLabel.toLowerCase()} via Pos Malaysia or courier.</p>
                              </div>
                            </div>
                            <div className="pt-pay-meta">
                              <span className="pt-pay-fee">RM 2.50 Fee</span>
                              <span className="pt-pay-days">
                                <SvgClock />
                                <span>7-10 days</span>
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            className={`pt-pay-card ${paymentDest === "kirapay" ? "active" : ""}`}
                            onClick={() => setPaymentDest("kirapay")}
                          >
                            <div className="pt-pay-left">
                              <span className="pt-pay-icon">
                                <SvgMoneyMove />
                              </span>
                              <div>
                                <b>Kira Pay</b>
                                <p>Invite this {singularLabel.toLowerCase()} by email to collect funds.</p>
                              </div>
                            </div>
                            <div className="pt-pay-meta">
                              <span className="pt-pay-fee">RM 2.00 Fee</span>
                              <span className="pt-pay-days">
                                <SvgClock />
                                <span>1-2 days</span>
                              </span>
                            </div>
                          </button>
                        </div>

                        {paymentDest === "ach" && (
                          <div className="pt-grid-2">
                            <label className="pt-field">
                              <span>Bank / SWIFT Code</span>
                              <input
                                type="text"
                                value={routingNumber}
                                onChange={(e) => setRoutingNumber(e.target.value)}
                                placeholder="e.g. MBBEMYKL (Maybank)"
                              />
                            </label>
                            <label className="pt-field">
                              <span>Account Number</span>
                              <input
                                type="text"
                                value={bankAccountNumber}
                                onChange={(e) => setBankAccountNumber(e.target.value)}
                                placeholder="Checking or savings account number"
                              />
                            </label>
                          </div>
                        )}
                      </section>
                    </div>
                  )}

                  {modalTab === "tax" && (
                    <div
                      role="tabpanel"
                      aria-label="Tax Information"
                      style={{ display: "flex", flexDirection: "column", gap: 16 }}
                    >
                      <section
                        role="region"
                        aria-label="Tax Identity"
                        className="pt-modal-card"
                      >
                        <div className="pt-card-head-row" style={{ alignItems: "center" }}>
                          <h2>Tax Identity</h2>
                          <div className="pt-tax-actions">
                            <button
                              type="button"
                              className="pt-btn-request-w9"
                              aria-label="Request Tax ID (TIN)…"
                              onClick={() => setTaxActionMode("request")}
                            >
                              Request Tax ID (TIN)…
                            </button>
                            <button
                              type="button"
                              className="pt-btn-circle-subtle"
                              aria-label="More tax identity actions"
                              onClick={() =>
                                setTaxActionMode((m) => (m === "none" ? "upload" : "none"))
                              }
                            >
                              <SvgDotsVerticalSolid />
                            </button>
                          </div>
                        </div>

                        <div className="pt-tax-callout">
                          <SvgInfoCircle />
                          <p>
                            Tax Identity is used for LHDN e-Invoicing and annual tax reporting. Collect this{" "}
                            {singularLabel.toLowerCase()}’s <strong>Tax Identification Number (TIN)</strong> now
                            so you’re ready to file, or skip it and request their TIN later.
                          </p>
                          <button
                            type="button"
                            className="pt-btn-subtle"
                            style={{ alignSelf: "center" }}
                            onClick={() => setTaxActionMode("upload")}
                          >
                            Enter TIN
                          </button>
                        </div>

                        {taxActionMode !== "none" && (
                          <div className="pt-grid-2">
                            <label className="pt-field">
                              <span>Entity Classification</span>
                              <select
                                value={taxClassification}
                                onChange={(e) => setTaxClassification(e.target.value)}
                              >
                                <option value="Sdn Bhd">Sdn Bhd (Private Limited)</option>
                                <option value="Bhd">Bhd (Public Limited)</option>
                                <option value="Individual / Sole Proprietor">
                                  Enterprise / Sole Proprietor
                                </option>
                                <option value="Partnership">Partnership</option>
                                <option value="LLP">LLP (Limited Liability Partnership)</option>
                              </select>
                            </label>
                            <label className="pt-field">
                              <span>Tax ID (TIN)</span>
                              <input
                                type="text"
                                value={taxTin}
                                onChange={(e) => setTaxTin(e.target.value)}
                                placeholder="e.g. C 12345678090"
                              />
                            </label>
                          </div>
                        )}
                      </section>
                    </div>
                  )}
                </div>

                <div className="pt-modal-footer">
                  <button
                    type="button"
                    className="pt-btn-cancel"
                    onClick={closeCreateModal}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="pt-btn-save"
                    disabled={!newPartyName.trim()}
                  >
                    Save
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Choose a Primary Vendor Merge Modal */}
      {activeMergeGroup &&
        createPortal(
          <div
            className="pt-modal-backdrop"
            onClick={() => setActiveMergeGroup(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="lg-modal"
            >
              <div className="lg-modal-head">
                <h3>Choose a Primary {singularLabel}</h3>
                <button
                  type="button"
                  onClick={() => setActiveMergeGroup(null)}
                  className="lg-icon-btn"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="pt-insight-empty">
                All transactions, bills, and history from the duplicate records will be reassigned
                to the primary {singularLabel.toLowerCase()}.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {(activeMergeGroup.candidates || []).map((cand: any) => (
                  <label
                    key={cand.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 12px",
                      borderRadius: 8,
                      border:
                        primaryPartyId === Number(cand.id)
                          ? "1.5px solid #2490ce"
                          : "0.667px solid #d6dbe5",
                      background:
                        primaryPartyId === Number(cand.id)
                          ? "rgba(36, 144, 206, 0.06)"
                          : "#f5f6f9",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800 }}>
                      <input
                        type="radio"
                        name="primaryParty"
                        checked={primaryPartyId === Number(cand.id)}
                        onChange={() => setPrimaryPartyId(Number(cand.id))}
                      />
                      {cand.name}
                    </span>
                    <small style={{ color: "#5b6d99" }}>
                      {cand.transactionCount || 0} txns
                    </small>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="pt-btn-cancel"
                  onClick={() => setActiveMergeGroup(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="pt-btn-save"
                  onClick={handleConfirmMerge}
                >
                  Merge {pluralLabel}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Main Split Content inside <main className="kira-sheet split"> */}
      {subTab === "1099" ? (
        <>
          <aside aria-label="1099 insights" className="pt-insights">
            <section role="region" aria-label="W-9 Collection" className="pt-insight-card">
              <div className="pt-insight-head">
                <h2>
                  <FileCheck2 size={15} color="#00a69c" /> W-9 Collection
                </h2>
                <span className="pt-insight-pill">FY 2026</span>
              </div>
              <div className="pt-insight-empty" style={{ marginBottom: 12 }}>
                Track tax identity status and annual reporting eligibility across vendors paid RM 600+ this year.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {[
                  { id: "all", label: "All Vendors", count: readinessRows.length },
                  {
                    id: "missing",
                    label: "Missing W-9",
                    count: readinessRows.filter((r) => r.w9Status === "missing").length,
                  },
                  {
                    id: "awaiting",
                    label: "Awaiting W-9",
                    count: readinessRows.filter((r) => r.w9Status === "awaiting").length,
                  },
                  {
                    id: "received",
                    label: "Received W-9",
                    count: readinessRows.filter((r) => r.w9Status === "received").length,
                  },
                  {
                    id: "not_required",
                    label: "Not required",
                    count: readinessRows.filter((r) => r.w9Status === "not_required").length,
                  },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setW9Filter(item.id as any)}
                    className={`lg-tree-row ${w9Filter === item.id ? "active" : ""}`}
                    style={{ justifyContent: "space-between" }}
                  >
                    <span>{item.label}</span>
                    <small>{item.count}</small>
                  </button>
                ))}
              </div>
            </section>
          </aside>

          <section className="pt-main">
            <div className="pt-toolbar">
              <div className="pt-toolbar-left">
                <b style={{ fontSize: 13, color: "#32497f" }}>1099 Readiness Directory</b>
              </div>
              <span className="pt-insight-pill">Reporting Threshold: RM 600.00+</span>
            </div>
            <div className="pt-table-wrap">
              <table className="pt-table" aria-label="1099 Readiness directory">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Tax Classification</th>
                    <th>W-9 Status</th>
                    <th className="num">YTD Paid</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {readinessRows
                    .filter((r) => w9Filter === "all" || r.w9Status === w9Filter)
                    .map((r) => (
                      <tr key={r.partyId} className="pt-row">
                        <td>
                          <b>{r.name}</b>
                        </td>
                        <td className="lg-muted">{r.taxClassification}</td>
                        <td>
                          <span className="pt-insight-pill">
                            {r.w9Status === "received"
                              ? "Received W-9"
                              : r.w9Status === "awaiting"
                              ? "Awaiting W-9"
                              : r.w9Status === "missing"
                              ? "Missing W-9"
                              : "Not required"}
                          </span>
                        </td>
                        <td className="num strong">{fmtCurrency(r.ytdPaid)}</td>
                        <td className="num">
                          {r.w9Status === "missing" && !canEdit ? (
                            <span className="pt-muted-cell">Missing</span>
                          ) : r.w9Status === "missing" ? (
                            <button
                              type="button"
                              onClick={() => handleRequestW9(r.partyId)}
                              className="pt-btn-subtle"
                            >
                              <Mail size={13} /> Request TIN
                            </button>
                          ) : (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                fontSize: 12,
                                color: "#00a69c",
                                fontWeight: 700,
                              }}
                            >
                              <CheckCircle2 size={14} /> Complete
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <>
          {/* Left Vendor / Customer Insights Rail (matches aside[aria-label="Vendor/Customer insights"] on Kira 1:1) */}
          {!panelCollapsed && (
            <aside
              aria-label={`${singularLabel} insights`}
              className="pt-insights"
            >
              {subTab === "activity" ? (
                <>
                  {/* 1. New Customers / New Vendors clickable filter card (Kira drops it for All Time) */}
                  {!activePeriod.allTime && (
                  <button
                    type="button"
                    className={`pt-insight-card metric interactive ${filterNew ? "selected" : ""}`}
                    aria-pressed={filterNew}
                    onClick={() => setFilterNew((v) => !v)}
                  >
                    <div className="pt-insight-head">
                      <h2>New {pluralLabel}</h2>
                    </div>
                    <div className="pt-insight-metric-row">
                      <span className="pt-insight-metric-icon">
                        <DSvgStars01 size={20} />
                      </span>
                      <span className="pt-insight-metric">{overview?.new_count ?? 0}</span>
                    </div>
                    <div className="pt-insight-sub">
                      {(overview?.new_count ?? 0) === 0
                        ? `No new ${singularLabel.toLowerCase()} in ${periodTitle}`
                        : `First transaction in ${periodTitle}`}
                    </div>
                  </button>
                  )}

                  {/* 2. Uncategorized and Multiple Categories (Kira' Bl): each shows only while its count is above
                      zero or its filter is on; one filter at a time. Same rule for customers and vendors. */}
                  {[
                    {
                      filter: "uncategorized" as const,
                      title: "Uncategorized",
                      description: "Assign categories in bulk",
                      count: overview?.uncategorized_count ?? 0,
                    },
                    {
                      filter: "multiple-categories" as const,
                      title: "Multiple Categories",
                      description: "Review and set one category",
                      count: overview?.multiple_categories_count ?? 0,
                    },
                  ].map((card) => {
                    const pressed = activeFilter === card.filter;
                    if (!card.count && !pressed) return null;
                    return (
                      <button
                        key={card.filter}
                        type="button"
                        className={`pt-insight-card metric interactive ${pressed ? "selected" : ""}`}
                        aria-pressed={pressed}
                        aria-label={`Filter ${singularLabel.toLowerCase()} activity: ${card.title}`}
                        onClick={() => setActiveFilter(pressed ? "all" : card.filter)}
                      >
                        <div className="pt-insight-head">
                          <h2>{card.title}</h2>
                        </div>
                        <div className="pt-insight-metric-row">
                          <span className="pt-insight-metric-icon pa-insight-icon">
                            <DSvgGrid01 size={20} />
                          </span>
                          <span className="pt-insight-metric">{card.count}</span>
                        </div>
                        <div className="pt-insight-sub">{card.description}</div>
                      </button>
                    );
                  })}

                  {/* 3. Active Customers / Active Vendors card */}
                  <section
                    role="region"
                    aria-label={`Active ${pluralLabel}`}
                    className="pt-insight-card metric"
                  >
                    <div className="pt-insight-head">
                      <h2>Active {pluralLabel}</h2>
                    </div>
                    <div className="pt-insight-metric-row">
                      <span className="pt-insight-metric-icon">
                        {isCustomer ? <DSvgUser01 size={20} /> : <SvgBuilding02 />}
                      </span>
                      <span className="pt-insight-metric">{overview?.active_count ?? 0}</span>
                    </div>
                    <div className="pt-insight-sub">{activePeriod.allTime ? "All time" : `In ${periodTitle}`}</div>
                  </section>

                  {/* 4. Top Customers / Top Vendors card with Amounts / Percentages toggle */}
                  <section
                    role="region"
                    aria-label={`Top ${pluralLabel}`}
                    className="pt-insight-card"
                  >
                    <div className="pt-insight-head">
                      <h2>Top {pluralLabel}</h2>
                      <div
                        className="pt-circles-toggle"
                        role="radiogroup"
                        aria-label={`Show top ${pluralLabel.toLowerCase()} as amounts or percentages`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-label="Amounts"
                          aria-checked={topMode === "amounts"}
                          className={`pt-circles-btn ${topMode === "amounts" ? "active" : ""}`}
                          onClick={() => setTopMode("amounts")}
                        >
                          <SvgCurrencyDollar />
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-label="Percentages"
                          aria-checked={topMode === "percentages"}
                          className={`pt-circles-btn ${topMode === "percentages" ? "active" : ""}`}
                          onClick={() => setTopMode("percentages")}
                        >
                          <SvgPercent02 />
                        </button>
                      </div>
                    </div>
                    {topParties.length === 0 ? (
                      <div className="pt-insight-empty">
                        No {singularLabel.toLowerCase()} activity in {periodTitle}.
                      </div>
                    ) : (
                      <ol
                        aria-label={`Top ${pluralLabel.toLowerCase()} by activity amount`}
                        className="pt-top-list"
                      >
                        {topParties.map((p: any) => (
                          <li key={p.id} className="pt-top-item">
                            <button
                              type="button"
                              aria-label={`View ${p.name}`}
                              onClick={() => openParty(p.id)}
                              className="pt-top-link"
                            >
                              <span
                                className="pt-top-avatar"
                                style={{
                                  backgroundColor: getKiraAvatarColor(p.color || p.name),
                                }}
                              >
                                {(p.name || "?").slice(0, 1).toUpperCase()}
                              </span>
                              <span className="pt-top-name" title={p.name}>
                                {p.name}
                              </span>
                              <span className="pt-top-amount">
                                {topMode === "percentages"
                                  ? `${Math.round(p.pct || 0)}%`
                                  : fmtTopPartyAmount(p.amount ?? p.total_volume ?? 0)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>

                  {/* 5. Vendors: Bills Outstanding aging card */}
                  {!isCustomer && (
                    <section
                      role="region"
                      aria-label="Bills Outstanding"
                      className="pt-insight-card"
                    >
                      <div className="pt-insight-head">
                        <h2>Bills Outstanding</h2>
                        <div
                          className="pt-circles-toggle"
                          role="radiogroup"
                          aria-label="Show bills outstanding as amounts or percentages"
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-label="Amounts"
                            aria-checked={outstandingMode === "amounts"}
                            className={`pt-circles-btn ${outstandingMode === "amounts" ? "active" : ""}`}
                            onClick={() => setOutstandingMode("amounts")}
                          >
                            <SvgCurrencyDollar />
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-label="Percentages"
                            aria-checked={outstandingMode === "percentages"}
                            className={`pt-circles-btn ${outstandingMode === "percentages" ? "active" : ""}`}
                            onClick={() => setOutstandingMode("percentages")}
                          >
                            <SvgPercent02 />
                          </button>
                        </div>
                      </div>
                      {!overview?.aging?.total ? (
                        <div className="pt-insight-empty">No outstanding bills.</div>
                      ) : (
                        <div className="pt-aging-list">
                          {(overview.aging.buckets || []).map((b: any) => (
                            <div key={b.key} className="pt-aging-row">
                              <span>{b.label}</span>
                              <b>
                                {outstandingMode === "percentages"
                                  ? `${b.pct}%`
                                  : fmtTopPartyAmount(b.amount || 0)}
                              </b>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* 6. Revenue by Category / Spend by Category (Kira' kl): top five categories + Other, shown as
                      percentages (default) or amounts. */}
                  <section
                    role="region"
                    aria-label={isCustomer ? "Revenue by Category" : "Spend by Category"}
                    className="pt-insight-card"
                  >
                    <div className="pt-insight-head">
                      <h2>{isCustomer ? "Revenue by Category" : "Spend by Category"}</h2>
                      <div
                        className="pt-circles-toggle"
                        role="radiogroup"
                        aria-label={`Show ${isCustomer ? "revenue" : "spend"} by category as amounts or percentages`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-label="Amounts"
                          aria-checked={catMode === "amount"}
                          data-tip="Show amounts"
                          className={`pt-circles-btn ${catMode === "amount" ? "active" : ""}`}
                          onClick={() => setCatMode("amount")}
                        >
                          <SvgCurrencyDollar />
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-label="Percentages"
                          aria-checked={catMode === "share"}
                          data-tip="Show percentages"
                          className={`pt-circles-btn ${catMode === "share" ? "active" : ""}`}
                          onClick={() => setCatMode("share")}
                        >
                          <SvgPercent02 />
                        </button>
                      </div>
                    </div>
                    {!categoryRows.length ? (
                      <div className="pt-insight-empty">No {singularLabel.toLowerCase()} activity in this period.</div>
                    ) : (
                      <>
                        <div className="pt-cat-bar pa-cat-bar" aria-hidden="true" onPointerLeave={() => setCatHover(null)}>
                          {categoryRows.map((c: any, idx: number) =>
                            c.share > 0 ? (
                              <span
                                key={c.id ?? "other"}
                                className={c.id !== null ? "clickable" : undefined}
                                style={{ flex: c.share, background: c.id === null ? CAT_OTHER_TONE : CAT_TONES[idx % 5] }}
                                onPointerEnter={() => setCatHover(c.id ?? "other")}
                                onClick={() => {
                                  if (c.id === null) return;
                                  if (filterCatId === c.id) {
                                    setFilterCatId(null);
                                    setFilterCatName("");
                                  } else {
                                    setFilterCatId(c.id);
                                    setFilterCatName(c.name);
                                  }
                                }}
                              />
                            ) : null
                          )}
                        </div>
                        <div className="pt-cat-list" aria-label={`${singularLabel} activity by category`}>
                          {categoryRows.map((c: any, idx: number) => {
                            const selected = c.id !== null && filterCatId === c.id;
                            const value = catMode === "share" ? fmtShare(c.share) : fmtAggregation(c.amount);
                            return (
                              <button
                                key={c.id ?? "other"}
                                type="button"
                                disabled={c.id === null}
                                aria-pressed={c.id === null ? undefined : selected}
                                aria-label={c.id === null ? undefined : `Filter ${singularLabel.toLowerCase()} activity: ${c.name}`}
                                className={`pt-cat-row pa-cat-row ${selected ? "selected pressed" : ""} ${catHover === (c.id ?? "other") ? "highlighted" : ""}`}
                                onClick={() => {
                                  if (c.id === null) return;
                                  if (filterCatId === c.id) {
                                    setFilterCatId(null);
                                    setFilterCatName("");
                                  } else {
                                    setFilterCatId(c.id);
                                    setFilterCatName(c.name);
                                  }
                                }}
                              >
                                <span
                                  className="pt-cat-swatch pa-cat-dot"
                                  style={{ background: c.id === null ? CAT_OTHER_TONE : CAT_TONES[idx % 5] }}
                                />
                                <span className="pt-cat-row-name" title={c.name}>{c.name}</span>
                                <span className="pt-cat-row-pct">{value}</span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </section>
                </>
              ) : (
                <>
                  {/* Directory 1. Total Vendors / Total Customers card */}
                  <section
                    role="region"
                    aria-label={`Total ${pluralLabel}`}
                    className={`pt-insight-card metric pt-total-card ${showAllPressed ? "pressed" : ""}`}
                  >
                    <button
                      type="button"
                      className="pt-insight-card-action"
                      aria-label={`Total ${pluralLabel}: show all ${pluralLabel.toLowerCase()}`}
                      aria-pressed={showAllPressed}
                      aria-controls="party-directory-viewport"
                      onClick={() => {
                        if (!showAllPressed) {
                          setTotalPeriod("all");
                          setSearch("");
                        }
                        setShowAllPressed((v) => !v);
                      }}
                    />
                    <div className="pt-insight-head">
                      <h2>Total {pluralLabel}</h2>
                      <div style={{ position: "relative" }}>
                        <button
                          type="button"
                          className={`pt-insight-pill ${totalPeriod !== "all" ? "active" : ""}`}
                          aria-label={`Total ${pluralLabel.toLowerCase()} period: ${periodLabels[totalPeriod]}`}
                          onClick={() => setTotalPeriodOpen((v) => !v)}
                        >
                          <span>{periodLabels[totalPeriod]}</span>
                          <SvgChevronDown />
                        </button>
                        {totalPeriodOpen && (
                          <div
                            className="kira-date-menu"
                            role="menu"
                            style={{ right: 0, top: 26, width: 120 }}
                          >
                            {(["30d", "90d", "1y", "all"] as const).map((p) => (
                              <button
                                key={p}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setTotalPeriod(p);
                                  setTotalPeriodOpen(false);
                                }}
                                style={{ fontWeight: totalPeriod === p ? 700 : 500 }}
                              >
                                {periodLabels[p]}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="pt-insight-metric-row">
                      <span className="pt-insight-metric-icon">
                        {isCustomer ? <DSvgUser01 size={20} /> : <SvgBuilding02 />}
                      </span>
                      <span className="pt-insight-metric">
                        {activeWithinDays === null
                          ? parties.length
                          : parties.filter((p) => isActiveWithin(p.last_date, activeWithinDays)).length}
                      </span>
                    </div>
                  </section>

                  {/* Directory 2. Top Vendors / Top Customers card */}
                  <section
                    role="region"
                    aria-label={`Top ${pluralLabel}`}
                    className="pt-insight-card"
                  >
                    <div className="pt-insight-head">
                      <h2>Top {pluralLabel}</h2>
                      <div style={{ position: "relative" }}>
                        <button
                          type="button"
                          className="pt-insight-pill"
                          aria-label={`Top ${pluralLabel.toLowerCase()} period: ${periodLabels[topPeriod]}`}
                          onClick={() => setTopPeriodOpen((v) => !v)}
                        >
                          <span>{periodLabels[topPeriod]}</span>
                          <SvgChevronDown />
                        </button>
                        {topPeriodOpen && (
                          <div
                            className="kira-date-menu"
                            role="menu"
                            style={{ right: 0, top: 26, width: 120 }}
                          >
                            {(["30d", "90d", "1y"] as const).map((p) => (
                              <button
                                key={p}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setTopPeriod(p);
                                  setTopPeriodOpen(false);
                                }}
                                style={{ fontWeight: topPeriod === p ? 700 : 500 }}
                              >
                                {periodLabels[p]}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    {topParties.length === 0 ? (
                      <div className="pt-insight-empty">
                        No {singularLabel.toLowerCase()} activity in this period.
                      </div>
                    ) : (
                      <ol
                        aria-label={`Top ${pluralLabel.toLowerCase()} by activity amount`}
                        className="pt-top-list"
                      >
                        {topParties.map((p: any) => (
                          <li key={p.id} className="pt-top-item">
                            <button
                              type="button"
                              aria-label={`View ${p.name}`}
                              onClick={() => openParty(p.id)}
                              className="pt-top-link"
                            >
                              <span
                                className="pt-top-avatar"
                                style={{
                                  backgroundColor: getKiraAvatarColor(p.color || p.name),
                                }}
                              >
                                {(p.name || "?").slice(0, 1).toUpperCase()}
                              </span>
                              <span className="pt-top-name" title={p.name}>
                                {p.name}
                              </span>
                              <span className="pt-top-amount">
                                {fmtTopPartyAmount(p.amount ?? p.total_volume ?? 0)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>

                  {/* Directory 3. Bills Outstanding / Invoices Outstanding card */}
                  <section
                    role="region"
                    aria-label={isCustomer ? "Outstanding Invoices" : "Bills Outstanding"}
                    className="pt-insight-card"
                  >
                    <div className="pt-insight-head">
                      <h2>{isCustomer ? "Invoices Outstanding" : "Bills Outstanding"}</h2>
                      <div
                        className="pt-circles-toggle"
                        role="radiogroup"
                        aria-label={`Show ${isCustomer ? "invoices" : "bills"} outstanding as amounts or percentages`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-label="Amounts"
                          aria-checked={outstandingMode === "amounts"}
                          className={`pt-circles-btn ${outstandingMode === "amounts" ? "active" : ""}`}
                          onClick={() => setOutstandingMode("amounts")}
                        >
                          <SvgCurrencyDollar />
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-label="Percentages"
                          aria-checked={outstandingMode === "percentages"}
                          className={`pt-circles-btn ${outstandingMode === "percentages" ? "active" : ""}`}
                          onClick={() => setOutstandingMode("percentages")}
                        >
                          <SvgPercent02 />
                        </button>
                      </div>
                    </div>
                    {!(dirOverview?.aging?.total || overview?.aging?.total) ? (
                      <div className="pt-insight-empty">
                        No outstanding {isCustomer ? "invoices" : "bills"}.
                      </div>
                    ) : (
                      <div className="pt-aging-list">
                        {((dirOverview || overview)?.aging?.buckets || []).map((b: any) => (
                          <div key={b.key} className="pt-aging-row">
                            <span>{b.label}</span>
                            <b>
                              {outstandingMode === "percentages"
                                ? `${b.pct}%`
                                : fmtTopPartyAmount(b.amount || 0)}
                            </b>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Directory 4. Merge candidates card */}
                  {mergeCandidates.length > 0 && (
                    <section
                      role="region"
                      aria-label="Merge candidates"
                      className="pt-insight-card"
                    >
                      <div className="pt-insight-head" style={{ marginBottom: 12 }}>
                        <h2>
                          <GitMerge size={14} color="#5e5be9" /> Merge candidates
                        </h2>
                        <span className="pt-insight-pill">{mergeCandidates.length}</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {mergeCandidates.map((grp) => (
                          <div
                            key={grp.id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              padding: "8px 10px",
                              borderRadius: 8,
                              background: "#f5f6f9",
                              border: "0.667px solid #eaedf2",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: "#32497f",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {grp.canonicalName}
                              </div>
                              <div
                                style={{
                                  fontSize: 11,
                                  color: "#5b6d99",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {(grp.candidates || []).map((c: any) => c.name).join(" • ")}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="pt-insight-pill"
                              onClick={() => {
                                setActiveMergeGroup(grp);
                                setPrimaryPartyId(Number(grp.candidates?.[0]?.id || 0));
                              }}
                            >
                              Merge
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </aside>
          )}

          {/* Right Directory Section (matches white rounded right pane on Kira) */}
          <section className="pt-main">
            {/* Toolbar "Vendor directory controls" */}
            <div
              role="toolbar"
              aria-label={`${singularLabel} directory controls`}
              className="pt-toolbar"
            >
              <div className="pt-toolbar-left">
                <button
                  type="button"
                  onClick={() => setPanelCollapsed((v) => !v)}
                  aria-label="Collapse Panel"
                  aria-expanded={!panelCollapsed}
                  className={`pt-panel-btn ${panelCollapsed ? "collapsed" : ""}`}
                >
                  <SvgLayoutLeft />
                </button>
                <div className="pt-search">
                  <SvgSearchSm />
                  <div
                    role="group"
                    aria-label="Active filters"
                    className="pt-active-filters"
                  >
                    {subTab === "directory" && activeWithinDays !== null && (
                      <span className="pt-filter-chip">
                        <span>Active within {ACTIVE_WITHIN_LABEL[activeWithinDays]}</span>
                        <button
                          type="button"
                          aria-label={`Clear Active within ${ACTIVE_WITHIN_LABEL[activeWithinDays]} filter`}
                          onClick={() => setTotalPeriod("all")}
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {filterNew && (
                      <span className="pt-filter-chip">
                        <span>New {pluralLabel}</span>
                        <button type="button" aria-label={`Remove New ${pluralLabel} filter`} onClick={() => setFilterNew(false)}>
                          ×
                        </button>
                      </span>
                    )}
                    {activeFilter !== "all" && (
                      <span className="pt-filter-chip">
                        <span>{filterMultiCat ? "Multiple Categories" : "Uncategorized"}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${filterMultiCat ? "Multiple Categories" : "Uncategorized"} filter`}
                          onClick={() => setActiveFilter("all")}
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {filterCatId !== null && (
                      <span className="pt-filter-chip">
                        <span>Category: {filterCatName}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${filterCatName} filter`}
                          onClick={() => {
                            setFilterCatId(null);
                            setFilterCatName("");
                          }}
                        >
                          ×
                        </button>
                      </span>
                    )}
                    <input
                      type="text"
                      spellCheck={false}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search"
                      aria-label={`Search ${pluralLabel.toLowerCase()}`}
                    />
                  </div>
                  {(hasSidebarFilter || search.trim() || (subTab === "directory" && activeWithinDays !== null)) && (
                    <button type="button" className="pt-filter-clear" onClick={clearAllFilters}>
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-toolbar-right">
                {subTab === "activity" ? (
                  /* Activity: Kira' CollapseButtons open or close every customer's transactions; neither is
                     pressed while some rows are open and some closed. */
                  <ToggleButtons<"expanded" | "collapsed" | "mixed">
                    className="pt-group-toggle-dgt"
                    aria-label={`${singularLabel} transactions display`}
                    value={allRowsExpanded ? "expanded" : allRowsCollapsed ? "collapsed" : "mixed"}
                    onChange={(v) => {
                      setAnimateDisclosures(true);
                      if (v === "expanded") setExpandedIds((prev) => new Set([...prev, ...activityRowIds]));
                      else setExpandedIds(new Set());
                    }}
                    options={[
                      {
                        value: "expanded",
                        icon: <SvgParagraphSpacing />,
                        "aria-label": `Expand all ${singularLabel.toLowerCase()} transactions`,
                      },
                      {
                        value: "collapsed",
                        icon: <SvgParagraphSpacing02 />,
                        "aria-label": `Collapse all ${singularLabel.toLowerCase()} transactions`,
                      },
                    ]}
                  />
                ) : (
                <ToggleButtons<"expanded" | "collapsed" | "mixed">
                  className="pt-group-toggle-dgt"
                  aria-label={`${singularLabel} group display`}
                  value={allGroupsCollapsed ? "collapsed" : allGroupsExpanded ? "expanded" : "mixed"}
                  onChange={(v) => {
                    const expand = v === "expanded";
                    setGroupsExpanded(expand);
                    setCollapsedLetters(expand ? new Set() : new Set(groupLetters));
                    setLetterRequest((r) => ({ id: r.id + 1, letter: activeLetter }));
                  }}
                  options={[
                    {
                      value: "expanded",
                      icon: <SvgParagraphSpacing />,
                      "aria-label": `Expand ${singularLabel.toLowerCase()} groups`,
                      title: `Expand ${singularLabel.toLowerCase()} groups`,
                    },
                    {
                      value: "collapsed",
                      icon: <SvgParagraphSpacing02 />,
                      "aria-label": `Collapse ${singularLabel.toLowerCase()} groups`,
                      title: `Collapse ${singularLabel.toLowerCase()} groups`,
                    },
                  ]}
                />
                )}
                {subTab === "activity" && (
                  <div style={{ position: "relative" }}>
                    <button
                      type="button"
                      className={`pt-panel-btn ${filterOpen || hasSidebarFilter ? "active" : ""}`}
                      aria-label="Filter"
                      aria-expanded={filterOpen}
                      onClick={() => setFilterOpen((v) => !v)}
                    >
                      <DSvgFilterFunnel02 size={18} />
                    </button>
                    {filterOpen && (
                      <div className="kira-date-menu pt-filter-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setFilterNew((v) => !v);
                            setFilterOpen(false);
                          }}
                          style={{ fontWeight: filterNew ? 700 : 400 }}
                        >
                          New {pluralLabel} {filterNew ? "✓" : ""}
                        </button>
                        {(["uncategorized", "multiple-categories"] as const).map((f) => {
                          const on = activeFilter === f;
                          const text = f === "uncategorized" ? "Uncategorized" : "Multiple Categories";
                          return (
                            <button
                              key={f}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setActiveFilter(on ? "all" : f);
                                setFilterOpen(false);
                              }}
                              style={{ fontWeight: on ? 700 : 400 }}
                            >
                              {text} {on ? "✓" : ""}
                            </button>
                          );
                        })}
                        {hasSidebarFilter && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              clearAllFilters();
                              setFilterOpen(false);
                            }}
                          >
                            Clear filters
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {selectedPartyIds.size > 0 && (
              <div
                role="region"
                aria-label="Selected party actions"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "8px 14px",
                  borderBottom: "0.667px solid #d6dbe5",
                  background: "rgba(36, 144, 206, 0.08)",
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: "#32497f" }}>
                  {selectedPartyIds.size} selected
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {selectedPartyIds.size >= 2 && (
                    <button
                      type="button"
                      className="pt-btn-subtle"
                      onClick={openManualMerge}
                    >
                      <GitMerge size={13} /> Merge {pluralLabel}...
                    </button>
                  )}
                  {!isCustomer && (
                    <button
                      type="button"
                      className="pt-btn-subtle"
                      onClick={handleBulkW9Request}
                    >
                      <Mail size={13} /> Request TIN
                    </button>
                  )}
                  <button
                    type="button"
                    className="pt-btn-subtle"
                    onClick={() => setSelectedPartyIds(new Set())}
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {/* Directory Table */}
            <div
              role="region"
              ref={dirViewportRef}
              id="party-directory-viewport"
              aria-label={`${singularLabel} directory table`}
              className="pt-table-wrap"
              onScroll={subTab === "directory" ? spyLetter : undefined}
              onWheel={stopLetterJump}
              onPointerDown={stopLetterJump}
              onTouchStart={stopLetterJump}
              onKeyDown={stopLetterJump}
            >
              <table
                aria-label={`${singularLabel} directory`}
                className={`pt-table ${subTab === "activity" ? "activity pa-activity" : "directory"}`}
                data-animate-disclosures={subTab === "activity" ? animateDisclosures : undefined}
              >
                {subTab === "activity" ? (
                  <>
                    {/* Kira' activity table: 37% / 27% / 20% / 16%, no selection column on the party rows (Edit mode
                        ticks transactions inside an open party instead). */}
                    <colgroup>
                      <col style={{ width: "37%" }} />
                      <col style={{ width: "27%" }} />
                      <col style={{ width: "20%" }} />
                      <col style={{ width: "16%" }} />
                    </colgroup>
                    <thead>
                      <tr>
                        {([
                          ["name", singularLabel, true],
                          ["category", "Category", true],
                        ] as const).map(([field, text, initialAsc]) => {
                          const on = sortField === field;
                          const dir = sortAsc ? "ascending" : "descending";
                          const nextDir = on ? (sortAsc ? "descending" : "ascending") : initialAsc ? "ascending" : "descending";
                          return (
                            <th key={field} data-column={field === "name" ? "vendor" : field} aria-sort={on ? dir : undefined}>
                              <button
                                type="button"
                                className={`pa-sort ${on ? "active" : ""}`}
                                aria-label={on ? `${text} sorted ${dir}. Sort ${nextDir}` : `Sort ${text} ${nextDir}`}
                                onClick={() => toggleSort(field, initialAsc)}
                              >
                                {text}
                                <SvgArrowSort asc={on ? sortAsc : nextDir === "ascending"} className={`pa-sort-arrow ${on ? "active" : ""}`} />
                              </button>
                            </th>
                          );
                        })}
                        <th data-column="trend">Last 12 Months</th>
                        {(() => {
                          const on = sortField === "total_volume";
                          const dir = sortAsc ? "ascending" : "descending";
                          const nextDir = on ? (sortAsc ? "descending" : "ascending") : "descending";
                          return (
                            <th data-column="amount" aria-sort={on ? dir : undefined}>
                              <button
                                type="button"
                                className={`pa-sort ${on ? "active" : ""}`}
                                aria-label={on ? `Amount sorted ${dir}. Sort ${nextDir}` : `Sort Amount ${nextDir}`}
                                onClick={() => toggleSort("total_volume", false)}
                              >
                                Amount
                                <SvgArrowSort asc={on ? sortAsc : false} className={`pa-sort-arrow ${on ? "active" : ""}`} />
                              </button>
                            </th>
                          );
                        })()}
                      </tr>
                    </thead>
                  </>
                ) : (
                  <>
                <colgroup>
                  {editMode && <col style={{ width: "36px" }} />}
                  <col style={{ width: "34%" }} />
                  <col style={{ width: "28%" }} />
                  <col style={{ width: "18%" }} />
                  <col style={{ width: "20%" }} />
                </colgroup>
                <thead>
                  <tr>
                    {/* No select-all tick box beside "Customer" (Kira ticks rows only). */}
                    {editMode && <th style={{ width: 34, paddingRight: 0 }} aria-hidden="true" />}
                    <th>
                      <button
                        type="button"
                        className="pt-sort-btn"
                        aria-label={`${singularLabel} sorted ${sortAsc ? "ascending" : "descending"}`}
                        onClick={() => toggleSort("name")}
                      >
                        <span>{singularLabel}</span>
                        <span className="pt-sort-arrow">
                          <SvgArrowSort asc={sortField === "name" ? sortAsc : false} />
                        </span>
                      </button>
                    </th>
                        <th>Contact</th>
                        <th>
                          <button
                            type="button"
                            className="pt-sort-btn"
                            aria-label="Sort Last Activity descending"
                            onClick={() => toggleSort("last_date")}
                          >
                            <span>Last Activity</span>
                            <span className="pt-sort-arrow">
                              <SvgArrowSort asc={sortField === "last_date" ? sortAsc : false} />
                            </span>
                          </button>
                        </th>
                        <th className="num">
                          <button
                            type="button"
                            className="pt-sort-btn"
                            aria-label={`Sort ${isCustomer ? "Invoices" : "Bills"} Outstanding descending`}
                            onClick={() => toggleSort("total_volume")}
                          >
                            <span>
                              {isCustomer ? "Invoices Outstanding" : "Bills Outstanding"}
                            </span>
                            <span className="pt-sort-arrow">
                              <SvgArrowSort asc={sortField === "total_volume" ? sortAsc : false} />
                            </span>
                          </button>
                        </th>
                  </tr>
                </thead>
                  </>
                )}
                <tbody>
                  {loadingDir && parties.length === 0 ? (
                    <tr aria-busy="true">
                      <td colSpan={subTab === "activity" ? 4 : 4 + (editMode ? 1 : 0)} style={{ padding: 0, border: 0 }}>
                        <SkeletonTableRows rows={6} cols={4} />
                      </td>
                    </tr>
                  ) : filteredParties.length === 0 ? (
                    <tr>
                      <td colSpan={subTab === "activity" ? 4 : 4 + (editMode ? 1 : 0)} className="pt-empty-row">
                        No {pluralLabel.toLowerCase()} match {subTab === "activity" ? `for ${periodTitle}` : "your filter"}.
                      </td>
                    </tr>
                  ) : showLetterNav
                    ? groupedParties.map(([letter, groupRows]) => {
                        const isCollapsed = collapsedLetters.has(letter);
                        return (
                          <React.Fragment key={letter}>
                            <tr className="pt-letter-row" data-party-group={letter}>
                              <td colSpan={4 + (editMode ? 1 : 0)}>
                                <button
                                  type="button"
                                  aria-label={`Collapse ${letter} ${singularLabel.toLowerCase()} group`}
                                  aria-expanded={!isCollapsed}
                                  className={`pt-letter-btn ${isCollapsed ? "collapsed" : ""}`}
                                  onClick={() => toggleLetterGroup(letter)}
                                >
                                  <span>{letter}</span>
                                  <SvgChevronDown />
                                </button>
                              </td>
                            </tr>
                            {!isCollapsed && groupRows.map(renderPartyRow)}
                          </React.Fragment>
                        );
                      })
                    : filteredParties.map(renderPartyRow)}
                </tbody>
              </table>
            </div>

            {/* Selected Party Activity Drawer at bottom of right pane when a party is clicked */}
            {detail && (
              <div
                style={{
                  flex: "none",
                  borderTop: "0.667px solid #d6dbe5",
                  background: "#f5f6f9",
                  padding: "12px 16px",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 16,
                  maxHeight: 210,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    background: "#fff",
                    border: "0.667px solid #d6dbe5",
                    borderRadius: 10,
                    padding: 12,
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 6,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        className="pt-avatar"
                        style={{ backgroundColor: getKiraAvatarColor(detail.party.color || detail.party.name) }}
                      >
                        {detail.party.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <b style={{ fontSize: 13, color: "#32497f" }}>
                          {detail.party.name}
                        </b>
                        <div style={{ fontSize: 11, color: "#5b6d99" }}>
                          {detail.transaction_count} txns ·{" "}
                          {fmtCurrency(Math.abs(detail.total_volume || 0))}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="lg-icon-btn"
                      onClick={() => setSelectedId(null)}
                      title="Close detail"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div style={{ flex: 1, minHeight: 142 }}>
                    <KiraChart
                      keys={(detail.monthly || []).map((m: any) => m.key || m.month)}
                      rawLabels={!detail.monthly?.[0]?.key}
                      interval="month"
                      kind="bar"
                      height={110}
                      values={(detail.monthly || []).map((m: any) => m.amount || 0)}
                      selected={Math.max(0, (detail.monthly || []).length - 1)}
                      tooltip={(i) => (
                        <div className="dch-tip-list">
                          <div>
                            <small>{detail.monthly[i]?.month}</small>
                            <b>{fmtCents(detail.monthly[i]?.amount || 0)}</b>
                          </div>
                        </div>
                      )}
                    />
                  </div>
                </div>

                <div
                  style={{
                    background: "#fff",
                    border: "0.667px solid #d6dbe5",
                    borderRadius: 10,
                    display: "flex",
                    flexDirection: "column",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      padding: "8px 12px",
                      borderBottom: "0.667px solid #eaedf2",
                      fontSize: 12,
                      fontWeight: 800,
                      color: "#32497f",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Building2 size={14} color="#00a69c" />
                    Ledger Activity ({detail.transactions.length})
                  </div>
                  <div style={{ flex: 1, overflowY: "auto" }}>
                    {detail.transactions.map((t: any) => (
                      <div
                        key={t.id}
                        onClick={() => onInspectTxn(t.id)}
                        className="kira-row-hover"
                        style={{
                          padding: "6px 12px",
                          borderBottom: "0.667px solid #eaedf2",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: 12,
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <span style={{ color: "#5b6d99", marginRight: 8 }}>
                            {t.date}
                          </span>
                          <b style={{ color: "#32497f" }}>
                            {t.category?.name || "Uncategorized"}
                          </b>
                        </div>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontWeight: 800,
                            color: "#32497f",
                          }}
                        >
                          {fmtCurrency(t.amount)}
                          <ArrowUpRight size={13} color="#7080a5" />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
};
