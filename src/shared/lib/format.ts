/** Text formatting shared by the whole UI. All times are unix seconds or ISO dates. */

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** Unix seconds from either unix seconds or an ISO date; 0 when the date can't be read. */
export const toSeconds = (when: number | string): number => (typeof when === "number" ? when : Date.parse(when) / 1000 || 0);

/** "5 minutes ago", "yesterday", or a date for anything older than about six weeks. */
export function ago(when: number | string): string {
  const seconds = toSeconds(when);
  if (!seconds) return "never";
  const diff = seconds - Date.now() / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "just now";
  if (abs < 3600) return relative.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 45) return relative.format(Math.round(diff / 86400), "day");
  return new Date(seconds * 1000).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
}

/** Compact age for dense lists: "now", "3m", "2h", "4d". Empty when the time is unknown. */
export function short(when: number | string): string {
  const seconds = toSeconds(when);
  if (!seconds) return "";
  const d = Math.max(0, Date.now() / 1000 - seconds);
  if (d < 60) return "now";
  if (d < 3600) return `${Math.round(d / 60)}m`;
  if (d < 86400) return `${Math.round(d / 3600)}h`;
  return `${Math.round(d / 86400)}d`;
}

/** "Dec 16, 2026", for dates where the time of day doesn't matter. Empty for 0. */
export const day = (seconds: number): string =>
  seconds ? new Date(seconds * 1000).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" }) : "";

/** "Dec 16, 2026, 8:04 PM" */
export const dateTime = (seconds: number): string => new Date(seconds * 1000).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });

/** "1 package", "2,304 packages". Pass the plural when it isn't just an added "s". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** Shortens long text at a fixed length with an ellipsis. */
export const truncate = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Readable text from anything a rejected promise carries. */
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
