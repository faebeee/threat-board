// Live intel sources. Each source returns normalized items:
// { id, source, title, summary, url, published, cves[], packages[{ecosystem,name,range,patched}], cvss, severity, kev, exploited }

export const DEFAULT_RSS = [
  { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { name: 'infosec.exchange #cve', url: 'https://infosec.exchange/tags/cve.rss' },
  { name: 'infosec.exchange #vulnerability', url: 'https://infosec.exchange/tags/vulnerability.rss' },
  { name: 'mastodon.social #cve', url: 'https://mastodon.social/tags/cve.rss' },
];

export const SOURCES = {
  kev: { label: 'CISA KEV', intervalMin: 60, fetch: fetchKev },
  github: { label: 'GitHub Advisories', intervalMin: 10, fetch: fetchGithub },
  nvd: { label: 'NVD', intervalMin: 30, fetch: fetchNvd },
  rss: { label: 'News & Mastodon', intervalMin: 5, fetch: fetchRss },
  x: { label: 'X / Twitter', intervalMin: 15, fetch: fetchX },
};

const UA = { 'user-agent': 'situation-board/0.1 (local security dashboard)' };
const CVE_RE = /CVE-\d{4}-\d{4,7}/gi;

export const extractCves = (text) => [...new Set((String(text).match(CVE_RE) || []).map((c) => c.toUpperCase()))];

// Full KEV catalog is kept so dependency findings can be flagged as "known exploited" too.
export const kevIndex = new Map();

async function fetchKev() {
  const data = await getJson('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json');
  kevIndex.clear();
  for (const v of data.vulnerabilities) kevIndex.set(v.cveID, v);
  const since = Date.now() - 45 * 864e5;
  return data.vulnerabilities
    .filter((v) => Date.parse(v.dateAdded) >= since)
    .map((v) => ({
      id: `kev:${v.cveID}`,
      source: 'kev',
      title: `${v.vendorProject} ${v.product}: ${v.vulnerabilityName}`,
      summary: `${v.shortDescription} Required action: ${v.requiredAction} (due ${v.dueDate}).` +
        (v.knownRansomwareCampaignUse === 'Known' ? ' Used in ransomware campaigns.' : ''),
      url: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
      published: new Date(v.dateAdded).toISOString(),
      cves: [v.cveID],
      packages: [],
      keywords: [v.vendorProject, v.product],
      kev: true,
      exploited: true,
    }));
}

const GH_ECO = { npm: 'npm', pip: 'PyPI', go: 'Go', rust: 'crates.io', composer: 'Packagist', rubygems: 'RubyGems', maven: 'Maven', nuget: 'NuGet' };

async function fetchGithub() {
  const headers = { ...UA, accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const list = await getJson('https://api.github.com/advisories?per_page=60&sort=published&direction=desc', { headers });
  return list.map((a) => {
    const score = a.cvss_severities?.cvss_v3?.score || a.cvss?.score || a.cvss_severities?.cvss_v4?.score || null;
    return {
      id: `ghsa:${a.ghsa_id}`,
      source: 'github',
      title: a.summary,
      summary: (a.description || '').replace(/\s+/g, ' ').slice(0, 600),
      url: a.html_url,
      published: a.published_at,
      cves: a.cve_id ? [a.cve_id] : extractCves(a.description),
      packages: (a.vulnerabilities || []).filter((v) => v.package).map((v) => ({
        ecosystem: GH_ECO[v.package.ecosystem] || v.package.ecosystem,
        name: v.package.name,
        range: v.vulnerable_version_range,
        patched: v.first_patched_version,
      })),
      cvss: score,
      severity: a.severity === 'moderate' ? 'medium' : a.severity,
      kev: false,
      exploited: false,
    };
  });
}

async function fetchNvd() {
  const end = new Date();
  const start = new Date(end - 2 * 864e5);
  const fmt = (d) => d.toISOString().replace('Z', '+00:00');
  const headers = { ...UA };
  if (process.env.NVD_API_KEY) headers.apiKey = process.env.NVD_API_KEY;
  const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=200&pubStartDate=${encodeURIComponent(fmt(start))}&pubEndDate=${encodeURIComponent(fmt(end))}`;
  const data = await getJson(url, { headers });
  return (data.vulnerabilities || []).map(({ cve }) => {
    const m = cve.metrics || {};
    const metric = (m.cvssMetricV31 || m.cvssMetricV30 || m.cvssMetricV40 || [])[0];
    const desc = (cve.descriptions || []).find((d) => d.lang === 'en')?.value || '';
    const cpes = [];
    for (const conf of cve.configurations || []) {
      for (const node of conf.nodes || []) {
        for (const c of node.cpeMatch || []) {
          const [, , , vendor, product] = c.criteria.split(':');
          cpes.push(vendor, product);
        }
      }
    }
    return {
      id: `nvd:${cve.id}`,
      source: 'nvd',
      title: `${cve.id}: ${desc.slice(0, 140)}${desc.length > 140 ? '…' : ''}`,
      summary: desc,
      url: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
      published: new Date(cve.published + 'Z').toISOString(),
      cves: [cve.id],
      packages: [],
      keywords: [...new Set(cpes.filter(Boolean).map((s) => s.replace(/_/g, ' ')))],
      cvss: metric?.cvssData?.baseScore ?? null,
      kev: (cve.cisaExploitAdd != null),
      exploited: cve.cisaExploitAdd != null,
    };
  });
}

async function fetchRss(config) {
  const feeds = config.sources.rss.feeds?.length ? config.sources.rss.feeds : DEFAULT_RSS;
  const results = await Promise.allSettled(feeds.map((f) => fetchOneFeed(f)));
  const items = [];
  const errors = [];
  results.forEach((r, i) => (r.status === 'fulfilled' ? items.push(...r.value) : errors.push(`${feeds[i].name}: ${r.reason.message}`)));
  if (!items.length && errors.length) throw new Error(errors.join('; '));
  return items;
}

async function fetchOneFeed(feed) {
  const res = await fetch(feed.url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const isAtom = /<feed[\s>]/.test(xml) && !/<rss[\s>]/.test(xml);
  const blocks = xml.split(isAtom ? /<entry[\s>]/ : /<item[\s>]/).slice(1, 40);
  const social = /mastodon|exchange|bsky|twitter|x\.com/i.test(feed.url);
  return blocks.map((b) => {
    const title = text(tag(b, 'title'));
    const body = text(tag(b, 'content:encoded') || tag(b, 'description') || tag(b, 'summary') || tag(b, 'content'));
    const link = isAtom ? (b.match(/<link[^>]*href="([^"]+)"/)?.[1] || '') : text(tag(b, 'link')) || text(tag(b, 'guid'));
    const date = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const shownTitle = title || body.slice(0, 140) + (body.length > 140 ? '…' : '');
    const all = `${title} ${body}`;
    return {
      id: `rss:${link || shownTitle}`,
      source: 'rss',
      feed: feed.name,
      social,
      title: shownTitle,
      summary: body.slice(0, 800),
      url: link,
      published: date ? new Date(text(date)).toISOString() : new Date().toISOString(),
      cves: extractCves(all),
      packages: [],
      exploited: EXPLOITED_RE.test(all),
    };
  }).filter((i) => i.title);
}

async function fetchX(config) {
  const token = process.env.X_BEARER_TOKEN;
  if (!token) throw new Error('Set X_BEARER_TOKEN to enable (X API access is paid)');
  const terms = (config.__techTerms || []).slice(0, 12).map((t) => (t.includes(' ') ? `"${t}"` : t));
  const query = `(CVE OR vulnerability OR "security advisory" OR exploit)${terms.length ? ` (${terms.join(' OR ')})` : ''} -is:retweet lang:en`;
  const url = `https://api.x.com/2/tweets/search/recent?max_results=50&tweet.fields=created_at&expansions=author_id&user.fields=username&query=${encodeURIComponent(query)}`;
  const data = await getJson(url, { headers: { authorization: `Bearer ${token}` } });
  const users = Object.fromEntries((data.includes?.users || []).map((u) => [u.id, u.username]));
  return (data.data || []).map((t) => ({
    id: `x:${t.id}`,
    source: 'x',
    feed: users[t.author_id] ? `@${users[t.author_id]}` : 'X',
    social: true,
    title: t.text.slice(0, 160),
    summary: t.text,
    url: `https://x.com/i/status/${t.id}`,
    published: t.created_at,
    cves: extractCves(t.text),
    packages: [],
    exploited: EXPLOITED_RE.test(t.text),
  }));
}

export const EXPLOITED_RE = /actively exploited|exploited in the wild|in-the-wild|zero[- ]day|0[- ]day|under active attack|mass exploitation/i;

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}

function text(s) {
  return decode(String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decode(s) {
  // Entities are decoded twice: feeds often double-encode HTML inside <description>.
  const once = (x) => x
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return once(once(s));
}

async function getJson(url, opts = {}) {
  const res = await fetch(url, { headers: UA, ...opts, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
