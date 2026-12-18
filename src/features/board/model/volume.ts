import type { IntelItem } from "@/features/intel";

export interface Hour {
  /** Unix seconds at the start of the hour. */
  start: number;
  /** Reports that concern the code in view. */
  relevant: number;
  /** Reports that need action now. */
  act: number;
  /** Everything else. */
  other: number;
}

/** The last 24 hours of intel, one bucket per hour ending now, oldest first (DESIGN_SPEC.md §16.4 "Intel, last 24 hours"). */
export function hourly(items: IntelItem[], now = Date.now() / 1000, hours = 24): Hour[] {
  // Rolling hours that end now, so the last bar is always the most recent hour.
  const from = now - hours * 3600;
  const buckets: Hour[] = Array.from({ length: hours }, (_, i) => ({ start: from + i * 3600, relevant: 0, act: 0, other: 0 }));
  for (const item of items) {
    const i = Math.floor((item.published - from) / 3600);
    if (i < 0 || i >= hours) continue;
    const b = buckets[i];
    if (item.band === "act") b.act++;
    else if (item.relevant && item.band !== "fyi") b.relevant++;
    else b.other++;
  }
  return buckets;
}
