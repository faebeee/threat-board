// Matches scanned dependencies against OSV.dev (aggregates GitHub Advisories,
// PyPA, Go, RustSec, etc.) and returns findings with severity and fix versions.

import { cvssScore, severityFromScore } from './cvss.js';

const OSV = 'https://api.osv.dev/v1';
const detailCache = new Map();

export async function matchDependencies(dependencies) {
  const exact = dependencies.filter((d) => d.version);
  const findings = [];
  for (let i = 0; i < exact.length; i += 500) {
    const chunk = exact.slice(i, i + 500);
    const res = await fetchJson(`${OSV}/querybatch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        queries: chunk.map((d) => ({ package: { name: d.name, ecosystem: d.ecosystem }, version: d.version })),
      }),
    });
    res.results.forEach((r, idx) => {
      for (const v of r.vulns || []) findings.push({ dep: chunk[idx], id: v.id });
    });
  }

  const ids = [...new Set(findings.map((f) => f.id))];
  await pool(ids, 8, getVuln);

  // One row per (vulnerability, package@version); aliases collapsed so a GHSA and its CVE aren't double counted.
  const rows = new Map();
  for (const f of findings) {
    const v = detailCache.get(f.id);
    if (!v || v.withdrawn) continue;
    const key = `${canonicalId(v)}|${f.dep.ecosystem}:${f.dep.name}@${f.dep.version}`;
    if (rows.has(key)) continue;
    rows.set(key, toFinding(v, f.dep));
  }
  return [...rows.values()].sort((a, b) => b.score - a.score);
}

export async function getVuln(id) {
  if (detailCache.has(id)) return detailCache.get(id);
  try {
    const v = await fetchJson(`${OSV}/vulns/${encodeURIComponent(id)}`);
    detailCache.set(id, v);
    return v;
  } catch {
    detailCache.set(id, null);
    return null;
  }
}

function canonicalId(v) {
  return [v.id, ...(v.aliases || [])].find((a) => a.startsWith('CVE-')) || v.id;
}

function toFinding(v, dep) {
  const { score, severity, vector } = severityOf(v);
  const affected = (v.affected || []).filter(
    (a) => a.package?.name?.toLowerCase() === dep.name.toLowerCase() && a.package?.ecosystem === dep.ecosystem,
  );
  const fixed = new Set();
  for (const a of affected) {
    for (const r of a.ranges || []) for (const e of r.events || []) if (e.fixed) fixed.add(e.fixed);
  }
  const cves = [v.id, ...(v.aliases || [])].filter((a) => a.startsWith('CVE-'));
  return {
    id: v.id,
    cve: cves[0] || null,
    aliases: v.aliases || [],
    summary: v.summary || (v.details || '').split('\n')[0].slice(0, 200),
    details: (v.details || '').slice(0, 2000),
    published: v.published,
    modified: v.modified,
    severity,
    score,
    vector,
    package: dep.name,
    ecosystem: dep.ecosystem,
    version: dep.version,
    approximate: dep.approximate,
    direct: dep.direct,
    files: dep.files,
    fixedIn: pickFix([...fixed], dep.version),
    allFixes: [...fixed],
    references: (v.references || []).slice(0, 6).map((r) => r.url),
    url: v.id.startsWith('GHSA-') ? `https://github.com/advisories/${v.id}` : `https://osv.dev/vulnerability/${v.id}`,
  };
}

export function severityOf(v) {
  let best = { score: 0, vector: null };
  for (const s of v.severity || []) {
    if (/^CVSS_V3/.test(s.type)) {
      const sc = cvssScore(s.score);
      if (sc != null && sc > best.score) best = { score: sc, vector: s.score };
    }
  }
  const label = (v.database_specific?.severity || '').toUpperCase();
  if (!best.score && label) {
    best.score = { CRITICAL: 9.5, HIGH: 8, MODERATE: 5.5, MEDIUM: 5.5, LOW: 2.5 }[label] || 0;
  }
  if (!best.score && (v.severity || []).some((s) => s.type === 'CVSS_V4')) best.score = 5;
  return { ...best, severity: severityFromScore(best.score) };
}

// The smallest fix version greater than the installed one (same major if possible).
function pickFix(fixes, current) {
  const newer = fixes.filter((f) => cmpVersion(f, current) > 0).sort(cmpVersion);
  const sameMajor = newer.find((f) => f.split('.')[0] === String(current).split('.')[0]);
  return sameMajor || newer[0] || null;
}

export function cmpVersion(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.\-+]/);
  const pb = String(b).replace(/^v/, '').split(/[.\-+]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

export async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      while (queue.length) await fn(queue.shift()).catch(() => {});
    }),
  );
}
