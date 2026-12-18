// Merges advisories and news into one stream, and decides for each entry how urgent it is for the
// current project (DESIGN_SPEC.md §9). The backend decides what is affected; this only ranks it.
import type { Advisory, Folder, NewsItem, PackageRow, Risk, Service, Severity, Snapshot } from "./api";
import { mustRemove, toSeconds } from "./ui";

export type Band = "act" | "today" | "week" | "fyi";
export const BAND_LABEL: Record<Band, string> = { act: "Act now", today: "Today", week: "This week", fyi: "FYI" };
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
function merge(items: IntelItem[]): IntelItem {
  if (items.length === 1) return items[0];
  const [lead, ...rest] = [...items].sort(
    (a, b) => RANK[a.band] - RANK[b.band] || Number(b.rows.length > 0) - Number(a.rows.length > 0) || Number(b.relevant) - Number(a.relevant) || b.published - a.published,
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

function wordIn(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])${escaped}($|[^\\w-])`, "i").test(text);
}

/** Services named in a text, for the services that opted in to count mentions. */
export function serviceMentions(text: string, services: Service[]): Service[] {
  return services.filter((s) => s.countMentions && !s.hidden && s.name.length >= 3 && wordIn(text, s.name));
}

export function buildIntel(board: Snapshot, folder: Folder | null): IntelItem[] {
  const inScope = (ids: string[]) => (folder ? ids.includes(folder.id) : ids.length > 0);
  const names = (ids: string[]) =>
    ids
      .filter((id) => !folder || id === folder.id)
      .map((id) => board.folders.find((f) => f.id === id)?.name)
      .filter(Boolean)
      .join(", ");
  const rows = board.packages.filter((p) => p.tier !== "dismissed" && (!folder || p.folderId === folder.id));
  const services = board.services.filter((s) => !folder || s.folderId === folder.id);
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
    const sev = (a.severity as Severity) || "unknown";
    const evidence: Evidence[] = [];
    let band: Band = "fyi";
    let tag = "not in your stack";
    let note = "";
    let relevant = false;
    const pkgList = a.packages.slice(0, 3).join(", ");

    if (here && a.status === "affected") {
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
        if (r.importCount > 0) evidence.push({ kind: "ok", text: `Imported in ${r.importCount} file${r.importCount === 1 ? "" : "s"}, e.g. ${r.imports[0]?.path}` });
        else if (r.traceable) evidence.push({ kind: "unknown", text: "No import found. It may still run through another package" });
      }
    } else if (here && a.status === "installed") {
      relevant = true;
      tag = `installed · not affected`;
      note = `${pkgList} is installed in ${names(a.folders)}, in a version this advisory does not affect.`;
      evidence.push({ kind: "ok", text: `${pkgList} is installed in ${names(a.folders)}` });
      evidence.push({ kind: "no", text: "The installed version is outside the affected range" });
    } else {
      const svc = serviceMentions(`${a.summary} ${a.description}`, services);
      if (svc.length) {
        relevant = true;
        band = a.exploited ? "today" : "week";
        tag = `provider · ${svc[0].name}`;
        note = `Mentions ${svc[0].name}, which is on your radar.`;
        evidence.push({ kind: "unknown", text: `Mentions ${svc.map((s) => s.name).join(", ")}. Check whether it applies to how you use it` });
      } else if (pkgList) {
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
    const findings = mentions.filter((m) => m.finding);
    const pkgs = mentions.filter((m) => !m.finding);
    const svc = serviceMentions(`${n.title} ${n.summary}`, services);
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
      for (const p of pkgs) evidence.push({ kind: "unknown", text: `Mentions ${p.label}, installed in ${names(p.folders)}. Read on to see whether your version is concerned` });
    }
    if (svc.length) {
      if (band === "fyi") {
        band = "week";
        tag = `provider · ${svc[0].name}`;
        note = `Mentions ${svc[0].name}, which is on your radar.`;
      }
      for (const s of svc) evidence.push({ kind: "unknown", text: `Mentions ${s.name}${s.role ? ` (${s.role})` : ""}, which is on your radar` });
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
      relevant: band !== "fyi" || mentions.length > 0 || svc.length > 0,
      tag,
      note,
      evidence,
      rows: hit,
      folders: [...new Set(mentions.flatMap((m) => m.folders))],
      related: [],
    };
  }
}

export type Threat = { level: "severe" | "elevated" | "guarded" | "clear"; label: string; why: string };

export function threatLevel(rows: PackageRow[], services: Service[], intel: IntelItem[], risks: Risk[] = []): Threat {
  const open = rows.filter((r) => r.tier !== "dismissed");
  const kevDirect = open.find((r) => r.tier === "act" && r.direct && !r.dev && (r.exploited || r.malware));
  if (kevDirect)
    return { level: "severe", label: "SEVERE", why: `${kevDirect.name}: ${mustRemove(kevDirect) ? "malicious package" : kevDirect.malware ? "compromised by attackers" : "exploited in attacks"}, used directly` };
  const act = open.filter((r) => r.tier === "act");
  const down = services.find((s) => !s.hidden && s.health?.state === "incident");
  const actNews = intel.find((i) => i.band === "act");
  if (act.length) return { level: "elevated", label: "ELEVATED", why: `${act.length} package${act.length === 1 ? " needs" : "s need"} action` };
  if (actNews) return { level: "elevated", label: "ELEVATED", why: `New report: ${actNews.title}` };
  const risk = risks.find((r) => !r.dismissed && (r.severity === "critical" || r.severity === "high"));
  if (risk) return { level: "elevated", label: "ELEVATED", why: risk.title };
  if (down) return { level: "elevated", label: "ELEVATED", why: `${down.name} has an incident` };
  const serious = open.find((r) => r.severity === "critical" || r.severity === "high");
  if (serious) return { level: "elevated", label: "ELEVATED", why: `${serious.name}: ${serious.severity} vulnerability` };
  if (open.length) return { level: "guarded", label: "GUARDED", why: `${open.length} lower-risk finding${open.length === 1 ? "" : "s"} open` };
  const lesser = risks.filter((r) => !r.dismissed && r.severity === "moderate").length;
  if (lesser) return { level: "guarded", label: "GUARDED", why: `${lesser} other risk${lesser === 1 ? "" : "s"} to look at` };
  return { level: "clear", label: "CLEAR", why: "No open findings" };
}
