// Kira' relative times ("12 days ago", "in 19 days", "a year ago"): dayjs' relativeTime plugin with its default
// thresholds and English wording, called as `utcDayjsFromTimestamp(t).fromNow()` (Kira' PartiesApplication chunk,
// Last Activity column). This is a straight port of dayjs' `fromNow` and `diff` (month diffs included), on UTC dates.

const MS_SECOND = 1000;
const MS_MINUTE = 60 * MS_SECOND;
const MS_HOUR = 60 * MS_MINUTE;
const MS_DAY = 24 * MS_HOUR;

type Unit = "second" | "minute" | "hour" | "day" | "month" | "year";

const THRESHOLDS: { l: keyof typeof WORDS; r?: number; d?: Unit }[] = [
  { l: "s", r: 44, d: "second" },
  { l: "m", r: 89 },
  { l: "mm", r: 44, d: "minute" },
  { l: "h", r: 89 },
  { l: "hh", r: 21, d: "hour" },
  { l: "d", r: 35 },
  { l: "dd", r: 25, d: "day" },
  { l: "M", r: 45 },
  { l: "MM", r: 10, d: "month" },
  { l: "y", r: 17 },
  { l: "yy", d: "year" },
];

const WORDS = {
  s: "a few seconds",
  m: "a minute",
  mm: "%d minutes",
  h: "an hour",
  hh: "%d hours",
  d: "a day",
  dd: "%d days",
  M: "a month",
  MM: "%d months",
  y: "a year",
  yy: "%d years",
};

/** dayjs' add(n, "month") on a UTC instant: the day of the month is kept, capped at the new month's last day. */
function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const day = d.getUTCDate();
  const first = new Date(ms);
  first.setUTCDate(1);
  first.setUTCMonth(first.getUTCMonth() + n);
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, daysIn));
  return first.getTime();
}

/** dayjs' monthDiff(a, b) (taken from moment.js): a − b in months, fractional. */
function monthDiff(a: number, b: number): number {
  const da = new Date(a);
  const db = new Date(b);
  if (da.getUTCDate() < db.getUTCDate()) return -monthDiff(b, a);
  const whole = (db.getUTCFullYear() - da.getUTCFullYear()) * 12 + (db.getUTCMonth() - da.getUTCMonth());
  const anchor = addMonths(a, whole);
  const c = b - anchor < 0;
  const anchor2 = addMonths(a, whole + (c ? -1 : 1));
  return +-(whole + (b - anchor) / (c ? anchor - anchor2 : anchor2 - anchor)) || 0;
}

/** dayjs' instance.diff(that, unit, true). */
function diff(instance: number, that: number, unit: Unit): number {
  const d = instance - that;
  switch (unit) {
    case "year":
      return monthDiff(instance, that) / 12;
    case "month":
      return monthDiff(instance, that);
    case "day":
      return d / MS_DAY;
    case "hour":
      return d / MS_HOUR;
    case "minute":
      return d / MS_MINUTE;
    default:
      return d / MS_SECOND;
  }
}

/** dayjs' fromNow() for a UTC instant (milliseconds). */
export function fromNow(ms: number, now: number = Date.now()): string {
  let result = 0;
  let out = "";
  let isFuture = false;
  for (let i = 0; i < THRESHOLDS.length; i += 1) {
    let t = THRESHOLDS[i];
    if (t.d) result = diff(ms, now, t.d);
    const abs = Math.round(Math.abs(result));
    isFuture = result > 0;
    if (t.r === undefined || abs <= t.r) {
      if (abs <= 1 && i > 0) t = THRESHOLDS[i - 1];
      out = WORDS[t.l].replace("%d", String(abs));
      break;
    }
  }
  return isFuture ? `in ${out}` : `${out} ago`;
}

/** fromNow() for a "YYYY-MM-DD" date, read as midnight UTC like Kira' transaction timestamps. */
export function dateFromNow(isoDate: string, now?: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return fromNow(Date.UTC(y, (m || 1) - 1, d || 1), now);
}

/** Minutes between now and a "YYYY-MM-DD" date (negative in the future): Kira sorts Last Activity by this age. */
export function dateAgeMinutes(isoDate: string, now: number = Date.now()): number {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return (now - Date.UTC(y, (m || 1) - 1, d || 1)) / MS_MINUTE;
}
