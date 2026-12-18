import type { Source } from "@/shared/api";
import { ago } from "@/shared/lib/format";

/** "Read 3 minutes ago", "Paused", or the error of the last read. */
export function describeSource(s: Source): string {
  if (!s.enabled) return "Paused";
  if (s.error) return s.error;
  return s.lastFetch ? `Read ${ago(s.lastFetch)}` : "Not read yet";
}
