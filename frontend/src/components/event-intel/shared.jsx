import { cn } from "@/lib/utils";

// Fixed time zone, so the server and the browser render the same date.
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Colombo" });
const longDateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Colombo" });
const yearOf = (date) => new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Asia/Colombo" }).format(date);
// The year is only written when it is not the current one.
export const day = (value) => {
  const date = new Date(value);
  return (yearOf(date) === yearOf(new Date()) ? dateFormat : longDateFormat).format(date);
};

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

export const isWebAddress = (url) => /^https?:\/\//i.test(url ?? "");

// "ReliefWeb (UN OCHA)" -> "ReliefWeb"
export const shortSource = (report) => report.source?.replace(/\s*\(.*\)$/, "") ?? "Source not stated";

export function HeatSwatch({ level, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2.5 shrink-0 rounded-[2px]", className)}
      style={{ background: `var(--heat-${level})` }}
    />
  );
}

// How strongly one event is reported in a district.
export function signal({ warningOnly, count, reason }) {
  if (warningOnly) return "warning only";
  return reason.caseShare !== null ? `${reason.caseShare}% of cases` : plural(count, "report");
}

// What an event's reports say about one district, in a few words.
export function districtStatus({ count, warningOnly, mentions }) {
  if (count > 0 && warningOnly) return `warning issued (${plural(count, "report")})`;
  if (count > 0) return `affected in ${plural(count, "report")}`;
  if (mentions > 0) return `named in ${plural(mentions, "report")}, but not as affected`;
  return "not reported here";
}
