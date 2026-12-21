import type { Coverage, Posture, Surface, TierAge } from "@/shared/api";

const DAY = 86_400;

/** What each tier with a target is called on the board. */
export const TIER_NAME: Record<TierAge["tier"], string> = { act: "Act now", used: "In your code", indirect: "Indirect" };

/** A share as a whole percentage: 0.123 → "12%". Below 1% but above 0 shows "<1%". */
export function percent(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/** `part` of `whole` as a percentage, "0%" when there is no whole. */
export const shareOf = (part: number, whole: number): string => percent(whole > 0 ? part / whole : 0);

/** Whole days from `since` to `now`, never below 0. */
export const daysSince = (since: number, now: number): number => Math.max(0, Math.floor((now - since) / DAY));

/** Whole days from `since` until now, like `ago()` reads the clock. */
export const daysAgo = (since: number): number => daysSince(since, Date.now() / 1000);

/** "1 day", "12 days". */
export const days = (n: number): string => `${n.toLocaleString("en")} ${n === 1 ? "day" : "days"}`;

/** "2.4 years", "under a month" for less than a twelfth of a year. */
export function years(n: number): string {
  if (n < 1 / 12) return "under a month";
  return `${n.toFixed(1)} ${n.toFixed(1) === "1.0" ? "year" : "years"}`;
}

/** Open findings past their target, over all tiers. */
export const overdue = (p: Posture): number => p.exposure.tiers.reduce((n, t) => n + t.overdue, 0);

/** Open findings in tiers with a target. */
export const openWithTarget = (p: Posture): number => p.exposure.tiers.reduce((n, t) => n + t.open, 0);

/** The longest an exploited finding has been installed while listed, in days; 0 with none. */
export const longestExploited = (p: Posture): number => Math.max(0, ...p.exposure.exploited.map((e) => daysAgo(e.since)));

/** Share of installed packages that were matched against the vulnerability databases; 1 with none installed. */
export const checkedShare = (c: Coverage): number => (c.packages > 0 ? c.checked / c.packages : 1);

/** Whether the publishers of a project's direct npm dependencies are known at all. */
export const knowsPublishers = (s: Surface): boolean => s.npmKnown > 0;

/** Things the checks could not read, as lines: unreadable lockfiles, files not covered, failed projects. */
export function gaps(c: Coverage): string[] {
  return [
    ...c.failed.map(([name, error]) => `${name} could not be checked: ${error}`),
    ...c.unreadable.map(([path, why]) => `${path}: ${why}`),
    ...c.uncovered.map((path) => `${path} is not read`),
  ];
}
