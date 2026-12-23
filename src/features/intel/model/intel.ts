/**
 * Merges advisories and news into one stream, and decides for each entry how urgent it is for the
 * current project (DESIGN_SPEC.md §9). The backend decides what is affected; this only ranks it.
 */
import type { Advisory, Folder, NewsItem, PackageRow, Severity, Snapshot } from "@/shared/api";
import { folderName } from "@/shared/lib/folders";
import { toSeconds } from "@/shared/lib/format";
import type { Band } from "@/shared/lib/urgency";
import { mustRemove } from "@/features/packages";

const RANK: Record<Band, number> = { act: 0, today: 1, week: 2, fyi: 3 };

export interface Evidence {
  kind: "ok" | "unknown" | "no";
  text: string;
}

export interface IntelItem {
  id: string;
  kind: "advisory" | "news";
  title: string;
  summary: string;
  url: string;
  source: string;
  published: number;
  cves: string[];
  severity: Severity | null;
  exploited: boolean;
  band: Band;
  relevant: boolean;
  /** Why it matched, e.g. "in lockfile · next 14.2.3". */
  tag: string;
  /** One line about what it means for this project. */
  note: string;
  evidence: Evidence[];
  /** Package rows this entry concerns, for the fix. */
  rows: PackageRow[];
  folders: string[];
  /** Other reports of the same event. */
  related: { id: string; source: string; title: string; url: string; published: number }[];
}

const WEEK = 7 * 86400;
/** Round-ups name more CVEs than this without being about any of them. */
const ROUNDUP = 3;

/** One entry per event, led by the report that says most about the user's code. */
export function merge(items: IntelItem[]): IntelItem {
  if (items.length === 1) return items[0];
  const [lead, ...rest] = [...items].sort(
    (a, b) =>
      RANK[a.band] - RANK[b.band] ||
      Number(b.rows.length > 0) - Number(a.rows.length > 0) ||
      Number(b.relevant) - Number(a.relevant) ||
      b.published - a.published,
  );
  return {
    ...lead,
    published: Math.max(...items.map((i) => i.published)),
    exploited: items.some((i) => i.exploited),
    severity: lead.severity ?? rest.find((i) => i.severity)?.severity ?? null,
    cves: [...new Set([...lead.cves, ...rest.filter((i) => i.cves.length <= ROUNDUP).flatMap((i) => i.cves)])],
    folders: [...new Set(items.flatMap((i) => i.folders))],
    related: rest.sort((a, b) => b.published - a.published).map(({ id, source, title, url, published }) => ({ id, source, title, url, published })),
  };
}

/** How many sources besides the first one report this. */
export const otherSources = (i: IntelItem) => new Set([i.source, ...i.related.map((r) => r.source)]).size - 1;

/**
 * Every advisory and news report, one entry per event, most urgent first.
 * With a folder, urgency is judged for that project only.
 */
export function buildIntel(board: Snapshot, folder: Folder | null): IntelItem[] {
  const inScope = (ids: string[]) => (folder ? ids.includes(folder.id) : ids.length > 0);
  const names = (ids: string[]) =>
    ids
      .filter((id) => !folder || id === folder.id)
      .map((id) => folderName(board.folders, id))
      .filter(Boolean)
      .join(", ");
  const rows = board.packages.filter((p) => p.tier !== "dismissed" && (!folder || p.folderId === folder.id));
  const rowsFor = (pkgs: string[], cve: string | null) =>
    rows.filter((r) => pkgs.includes(r.name) || (cve && r.advisories.some((a) => a.cve === cve && !a.dismissed)));

  // News comes grouped by event; an advisory joins the reports that are about its CVE.
  const groups = new Map<string, IntelItem[]>();
  const groupOfCve = new Map<string, string>();
  const join = (key: string, item: IntelItem) => groups.set(key, [...(groups.get(key) ?? []), item]);
  for (const n of board.news) {
    const key = n.group || n.id;
    join(key, fromNews(n));
    if (n.cves.length <= ROUNDUP) for (const c of n.cves) if (!groupOfCve.has(c)) groupOfCve.set(c, key);
  }
  for (const a of board.advisories) join((a.cve && groupOfCve.get(a.cve)) || `adv:${a.id}`, fromAdvisory(a));
  const out = [...groups.values()].map(merge);

  out.sort((a, b) => RANK[a.band] - RANK[b.band] || b.published - a.published);
  return out;

  function fromAdvisory(a: Advisory): IntelItem {
    const here = a.status !== "none" && inScope(a.folders);
    const hit = here ? rowsFor(a.packages, a.cve) : [];
    const sev: Severity = a.severity || "unknown";
    const evidence: Evidence[] = [];
    let band: Band = "fyi";
    let tag = "not in your stack";
    let note = "";
    let relevant = false;
    const pkgList = a.packages.slice(0, 3).join(", ");

    const product = a.products?.join(", ") ?? "";
    if (here && product && hit.length === 0 && (a.status === "affected" || a.status === "uses")) {
      // Tracked software outside the lockfiles: an affected version, or an exploited flaw in something you use.
      relevant = true;
      const affected = a.status === "affected";
      band = affected ? (a.exploited ? "act" : sev === "critical" || sev === "high" ? "today" : "week") : "today";
      tag = affected ? `you use ${product} · affected version` : `you use ${product}`;
      note = affected
        ? `The version of ${product} you use is affected. Update it.`
        : `CISA lists this as exploited in ${product}, which you use. Make sure it is up to date.`;
      evidence.push({ kind: "ok", text: `You track ${product} as software of ${names(a.folders)}` });
      evidence.push(
        affected
          ? { kind: "ok", text: "The version you use is affected" }
          : { kind: "unknown", text: "Your version was not checked against it. Set the version in the project settings to know" },
      );
    } else if (here && a.status === "affected") {
      relevant = true;
      const row = hit[0];
      const version = row ? row.installs[0]?.version : "";
      tag = row ? `${row.direct ? "in lockfile" : "transitive"} · ${row.name} ${version}` : `affects ${names(a.folders)}`;
      if (a.kind === "malware" || a.exploited || hit.some((r) => r.tier === "act")) band = "act";
      else if (sev === "critical" || sev === "high") band = "today";
      else band = "week";
      if (hit.length && hit.every((r) => r.tier === "dev")) band = band === "act" ? "today" : "week";
      note = row
        ? mustRemove(row)
          ? `Remove ${row.name}: it is a malicious package.`
          : row.fix
            ? `${row.reason}. Update to ${row.fix} or later.`
            : `${row.reason}. No fixed version yet.`
        : `Affects ${names(a.folders)}.`;
      for (const r of hit.slice(0, 3)) {
        evidence.push({ kind: "ok", text: `${r.name} ${r.installs.map((i) => i.version).join(", ")} is installed (${r.installs[0]?.lockfile})` });
        evidence.push({ kind: "ok", text: `Installed version is affected. ${r.reason}` });
        if (r.importCount > 0)
          evidence.push({ kind: "ok", text: `Imported in ${r.importCount} file${r.importCount === 1 ? "" : "s"}, e.g. ${r.imports[0]?.path}` });
        else if (r.traceable) evidence.push({ kind: "unknown", text: "No import found. It may still run through another package" });
      }
    } else if (here && a.status === "past") {
      relevant = true;
      band = "act";
      tag = "was installed earlier";
      note = `A malicious version of ${pkgList} was in a lockfile of ${names(a.folders)} earlier. See Past exposure under Other risks.`;
      evidence.push({ kind: "ok", text: `The git history of ${names(a.folders)} shows an affected version of ${pkgList}` });
      evidence.push({ kind: "no", text: "It is no longer in the lockfile" });
    } else if (here && a.status === "installed") {
      relevant = true;
      tag = `installed · not affected`;
      note = `${pkgList} is installed in ${names(a.folders)}, in a version this advisory does not affect.`;
      evidence.push({ kind: "ok", text: `${pkgList} is installed in ${names(a.folders)}` });
      evidence.push({ kind: "no", text: "The installed version is outside the affected range" });
    } else {
      if (pkgList) {
        evidence.push({ kind: "no", text: `${pkgList} is not installed in ${folder ? folder.name : "any project"}` });
      }
    }
    if (a.exploited) evidence.push({ kind: "ok", text: "Listed by CISA as exploited in attacks" });

    return {
      id: `adv:${a.id}`,
      kind: "advisory",
      title: a.summary || a.id,
      summary: a.description,
      url: a.url,
      source: a.kind === "exploited" ? "CISA KEV" : a.kind === "malware" ? "GitHub · malware" : "GitHub Advisories",
      published: toSeconds(a.published),
      cves: a.cve ? [a.cve] : [],
      severity: sev,
      exploited: a.exploited,
      band,
      relevant,
      tag,
      note,
      evidence,
      rows: hit,
      folders: a.folders,
      related: [],
    };
  }

  function fromNews(n: NewsItem): IntelItem {
    const mentions = n.mentions.filter((m) => inScope(m.folders));
    const findings = mentions.filter((m) => m.finding && !m.product);
    const pkgs = mentions.filter((m) => !m.finding && !m.product);
    const products = mentions.filter((m) => m.product);
    const source = board.sources.find((s) => s.id === n.sourceId)?.name ?? "News";
    const evidence: Evidence[] = [];
    let band: Band = "fyi";
    let tag = "not in your stack";
    let note = "";
    let hit: PackageRow[] = [];
    const fresh = Date.now() / 1000 - n.published < WEEK;

    if (findings.length) {
      hit = rowsFor([], findings[0].label);
      band = hit.some((r) => r.tier === "act") ? "act" : "today";
      const r = hit[0];
      tag = r ? `${findings[0].label} · ${r.name} ${r.installs[0]?.version ?? ""}` : `${findings[0].label} · in your findings`;
      note = r ? `${r.reason}.${r.fix ? ` Update to ${r.fix} or later.` : ""}` : `Names ${findings[0].label}, which affects ${names(findings[0].folders)}.`;
      for (const f of findings) evidence.push({ kind: "ok", text: `${f.label} affects ${names(f.folders)}` });
    }
    if (pkgs.length) {
      if (band === "fyi") {
        band = "week";
        tag = `mentions ${pkgs[0].label}`;
        note = `Mentions ${pkgs.map((p) => p.label).join(", ")}, installed in ${names(pkgs[0].folders)}.`;
      }
      for (const p of pkgs)
        evidence.push({ kind: "unknown", text: `Mentions ${p.label}, installed in ${names(p.folders)}. Read on to see whether your version is concerned` });
    }
    if (products.length) {
      const hit = products.find((p) => p.finding);
      const label = products.map((p) => p.label).join(", ");
      if (hit && RANK[band] > RANK.today) {
        band = "today";
        tag = `you use ${hit.label}`;
        note = `Names a vulnerability in ${hit.label}, which you use. Make sure it is up to date.`;
      } else if (band === "fyi") {
        band = n.cves.length ? "today" : "week";
        tag = `you use ${products[0].label}`;
        note = `About ${label}, which you use. Read on to see whether your version is concerned.`;
      }
      for (const p of products)
        evidence.push(
          p.finding
            ? { kind: "ok", text: `A vulnerability it names concerns ${p.label}, which you use` }
            : { kind: "unknown", text: `Mentions ${p.label}, which you use` },
        );
    }
    if (!fresh && band === "week") band = "fyi";

    return {
      id: `news:${n.id}`,
      kind: "news",
      title: n.title,
      summary: n.summary,
      url: n.url,
      source,
      published: n.published,
      cves: n.cves,
      severity: null,
      exploited: false,
      band,
      relevant: band !== "fyi" || mentions.length > 0,
      tag,
      note,
      evidence,
      rows: hit,
      folders: [...new Set(mentions.flatMap((m) => m.folders))],
      related: [],
    };
  }
}

/** The stream as shown: only relevant reports unless all are wanted, matching the search, which includes related reports. */
export function filterIntel(items: IntelItem[], onlyRelevant: boolean, query: string): IntelItem[] {
  const q = query.trim().toLowerCase();
  return items.filter(
    (i) =>
      (!onlyRelevant || i.relevant) &&
      (!q || `${i.title} ${i.summary} ${i.cves.join(" ")} ${i.tag} ${i.related.map((r) => r.title).join(" ")}`.toLowerCase().includes(q)),
  );
}
