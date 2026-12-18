import type { BriefingCounts, BriefingMeta } from "@/shared/api";
import { plural } from "@/shared/lib/format";

const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" });
const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" });

/** "Thu, Dec 17, 6:00 AM to Fri, Dec 18, 6:00 AM": the 24 hours a briefing covers. */
export function periodLabel(from: number, to: number): string {
  return `${date(from)}, ${clock(from)} to ${date(to)}, ${clock(to)}`;
}

/** The title of a briefing in the list: the weekday and date its period ends on, "Fri, Dec 18". */
export const briefingDay = (b: Pick<BriefingMeta, "to">): string => date(b.to);

/** "2 new, 1 resolved, 3 need action": what a briefing counts, leaving out what is zero. */
export function countsLine(c: BriefingCounts): string {
  const parts = [
    c.new > 0 && `${c.new} new`,
    c.resolved > 0 && `${c.resolved} resolved`,
    c.open > 0 && `${c.open} ${c.open === 1 ? "needs" : "need"} action`,
    c.news > 0 && plural(c.news, "news report"),
  ].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(", ") : "Quiet";
}

/** A month of briefings in the list, newest first. */
export interface BriefingMonth {
  /** "December 2026" */
  label: string;
  briefings: BriefingMeta[];
}

/** Groups briefings, already newest first, by the month their period ends in. */
export function byMonth(list: BriefingMeta[]): BriefingMonth[] {
  const months: BriefingMonth[] = [];
  for (const b of list) {
    const label = new Date(b.to * 1000).toLocaleDateString("en", { month: "long", year: "numeric" });
    const last = months[months.length - 1] as BriefingMonth | undefined;
    if (last?.label === label) last.briefings.push(b);
    else months.push({ label, briefings: [b] });
  }
  return months;
}
