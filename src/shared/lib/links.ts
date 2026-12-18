/** What a side sheet on the board shows. */
export type SheetTarget = { kind: "package" | "risk" | "image"; key: string } | { kind: "intel"; id: string } | { kind: "changes" };

/**
 * Turns a link of the daily summary into a sheet to open.
 * Links look like `package:<key>`, `risk:<key>`, `news:<id>` or `changes:`; others (such as `more:`) open nothing.
 */
export function parseSummaryLink(link: string): SheetTarget | null {
  const at = link.indexOf(":");
  if (at < 0) return null;
  const kind = link.slice(0, at);
  const rest = link.slice(at + 1);
  if (kind === "package" || kind === "risk") return { kind, key: rest };
  if (kind === "news") return { kind: "intel", id: link };
  if (kind === "changes") return { kind: "changes" };
  return null;
}

/** Summary links that point at something the board can open. */
export const isOpenableLink = (link: string): boolean => parseSummaryLink(link) !== null;
