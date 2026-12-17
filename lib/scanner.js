// Walks a local project folder, finds dependency manifests / lockfiles and
// returns a flat, de-duplicated list of { ecosystem, name, version, direct, file }.
// Ecosystem names follow OSV.dev (npm, PyPI, Go, crates.io, Packagist, RubyGems).

import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'vendor', 'dist', 'build', 'out', '.next',
  '.nuxt', '.venv', 'venv', 'env', '__pycache__', 'target', '.turbo', '.cache', 'coverage',
]);
const MAX_DEPTH = 6;

const PARSERS = {
  'package-lock.json': parseNpmLock,
  'npm-shrinkwrap.json': parseNpmLock,
  'yarn.lock': parseYarnLock,
  'pnpm-lock.yaml': parsePnpmLock,
  'package.json': parsePackageJson,
  'requirements.txt': parseRequirements,
  'poetry.lock': (t, f) => parseTomlPackages(t, f, 'PyPI'),
  'uv.lock': (t, f) => parseTomlPackages(t, f, 'PyPI'),
  'Pipfile.lock': parsePipfileLock,
  'go.mod': parseGoMod,
  'Cargo.lock': (t, f) => parseTomlPackages(t, f, 'crates.io'),
  'composer.lock': parseComposerLock,
  'Gemfile.lock': parseGemfileLock,
  'Dockerfile': parseDockerfile,
};

export async function scanProject(root) {
  const stat = await fs.stat(root).catch(() => null);
  if (!stat || !stat.isDirectory()) throw new Error(`Folder not found: ${root}`);

  const found = [];
  await walk(root, 0, found);

  // A lockfile is authoritative; package.json alone only gives ranges.
  const dirsWithNpmLock = new Set(
    found.filter((f) => /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(path.basename(f)))
      .map((f) => path.dirname(f)),
  );

  const deps = new Map();
  const directNames = new Set();
  const manifests = [];
  const images = [];

  for (const file of found) {
    const base = path.basename(file);
    const rel = path.relative(root, file) || base;
    const text = await fs.readFile(file, 'utf8').catch(() => null);
    if (text == null) continue;
    let parsed;
    try {
      parsed = parserFor(base)(text, rel);
    } catch (err) {
      manifests.push({ file: rel, error: err.message });
      continue;
    }
    if (isDockerfile(base)) {
      images.push(...parsed);
      manifests.push({ file: rel, count: parsed.length });
      continue;
    }
    if (base === 'package.json') {
      parsed.forEach((d) => directNames.add(`npm:${d.name}`));
      if (dirsWithNpmLock.has(path.dirname(file))) {
        manifests.push({ file: rel, count: parsed.length, note: 'direct deps (versions from lockfile)' });
        continue;
      }
    }
    manifests.push({ file: rel, count: parsed.length });
    for (const d of parsed) {
      if (!d.name || !d.version) continue;
      const key = `${d.ecosystem}:${d.name}@${d.version}`;
      const prev = deps.get(key);
      if (prev) {
        prev.files.add(rel);
        prev.direct ||= !!d.direct;
      } else {
        deps.set(key, { ...d, files: new Set([rel]) });
      }
    }
  }

  const list = [...deps.values()].map((d) => ({
    ecosystem: d.ecosystem,
    name: d.name,
    version: d.version,
    approximate: !!d.approximate,
    direct: !!d.direct || directNames.has(`${d.ecosystem}:${d.name}`),
    files: [...d.files],
  }));
  list.sort((a, b) => Number(b.direct) - Number(a.direct) || a.name.localeCompare(b.name));
  return { root, scannedAt: new Date().toISOString(), manifests, dependencies: list, images };
}

const isDockerfile = (name) => /^Dockerfile(\..+)?$|\.Dockerfile$/i.test(name);
const parserFor = (name) => PARSERS[name] || (isDockerfile(name) ? parseDockerfile : null);

async function walk(dir, depth, out) {
  if (depth > MAX_DEPTH) return;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) await walk(full, depth + 1, out);
    } else if (parserFor(e.name)) {
      out.push(full);
    }
  }
}

// ---------- npm ----------
function parseNpmLock(text) {
  const lock = JSON.parse(text);
  const out = [];
  if (lock.packages) {
    const root = lock.packages[''] || {};
    const direct = new Set([
      ...Object.keys(root.dependencies || {}),
      ...Object.keys(root.devDependencies || {}),
      ...Object.keys(root.optionalDependencies || {}),
    ]);
    for (const [p, info] of Object.entries(lock.packages)) {
      if (!p || !info.version || info.link) continue;
      const name = info.name || p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length);
      const isTop = p === `node_modules/${name}`;
      out.push({ ecosystem: 'npm', name, version: info.version, direct: isTop && direct.has(name), dev: !!info.dev });
    }
  } else if (lock.dependencies) {
    const rec = (deps, top) => {
      for (const [name, info] of Object.entries(deps)) {
        if (info.version) out.push({ ecosystem: 'npm', name, version: info.version, direct: top });
        if (info.dependencies) rec(info.dependencies, false);
      }
    };
    rec(lock.dependencies, true);
  }
  return out;
}

function parseYarnLock(text) {
  const out = [];
  const blocks = text.split(/\n(?=\S)/);
  for (const block of blocks) {
    const header = block.split('\n')[0];
    if (header.startsWith('#') || !header.trim()) continue;
    const first = header.replace(/:$/, '').split(',')[0].trim().replace(/^"|"$/g, '');
    const at = first.lastIndexOf('@');
    const name = at > 0 ? first.slice(0, at) : first;
    const v = block.match(/\n\s+version:?\s+"?([^"\n]+)"?/);
    if (name && v && !name.includes('@workspace') && !v[1].includes('use.local')) {
      out.push({ ecosystem: 'npm', name: name.replace(/^"/, ''), version: v[1].trim() });
    }
  }
  return out;
}

function parsePnpmLock(text) {
  const out = [];
  const section = text.split(/\n(?=packages:|snapshots:)/).find((s) => s.startsWith('packages:')) || '';
  const re = /^ {2}'?\/?((?:@[^/@\s]+\/)?[^@\s/']+)[@/](\d[^:('\s]*)/gm;
  let m;
  while ((m = re.exec(section))) out.push({ ecosystem: 'npm', name: m[1], version: m[2] });
  return out;
}

function parsePackageJson(text) {
  const pkg = JSON.parse(text);
  const out = [];
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [name, range] of Object.entries(pkg[field] || {})) {
      const m = String(range).match(/(\d+\.\d+\.\d+(?:-[\w.]+)?)/);
      out.push({ ecosystem: 'npm', name, version: m ? m[1] : null, direct: true, approximate: true });
    }
  }
  return out;
}

// ---------- Python ----------
function parseRequirements(text) {
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.split('#')[0].trim();
    const m = line.match(/^([A-Za-z0-9_.\-]+)(?:\[[^\]]*\])?\s*(==|>=|~=)\s*([\w.\-+]+)/);
    if (m) out.push({ ecosystem: 'PyPI', name: m[1].toLowerCase(), version: m[3], direct: true, approximate: m[2] !== '==' });
  }
  return out;
}

function parsePipfileLock(text) {
  const lock = JSON.parse(text);
  const out = [];
  for (const sec of ['default', 'develop']) {
    for (const [name, info] of Object.entries(lock[sec] || {})) {
      if (info.version) out.push({ ecosystem: 'PyPI', name: name.toLowerCase(), version: info.version.replace(/^==/, '') });
    }
  }
  return out;
}

// [[package]] blocks with name = "x" / version = "y" (poetry.lock, uv.lock, Cargo.lock)
function parseTomlPackages(text, _file, ecosystem) {
  const out = [];
  for (const block of text.split('[[package]]').slice(1)) {
    const name = block.match(/^name\s*=\s*"([^"]+)"/m);
    const version = block.match(/^version\s*=\s*"([^"]+)"/m);
    if (name && version) out.push({ ecosystem, name: ecosystem === 'PyPI' ? name[1].toLowerCase() : name[1], version: version[1] });
  }
  return out;
}

// ---------- Go ----------
function parseGoMod(text) {
  const out = [];
  const push = (line, direct) => {
    const m = line.trim().match(/^([^\s]+)\s+(v[^\s]+)/);
    if (m) out.push({ ecosystem: 'Go', name: m[1], version: m[2], direct: direct && !line.includes('// indirect') });
  };
  const block = text.match(/require\s*\(([\s\S]*?)\)/g) || [];
  for (const b of block) b.split('\n').slice(1, -1).forEach((l) => push(l, true));
  for (const m of text.matchAll(/^require\s+([^\s(]+\s+v[^\s]+.*)$/gm)) push(m[1], true);
  const goVer = text.match(/^go\s+(\d+\.\d+(?:\.\d+)?)/m);
  if (goVer) out.push({ ecosystem: 'Go', name: 'stdlib', version: goVer[1], direct: true });
  return out;
}

// ---------- PHP / Ruby ----------
function parseComposerLock(text) {
  const lock = JSON.parse(text);
  return [...(lock.packages || []), ...(lock['packages-dev'] || [])]
    .map((p) => ({ ecosystem: 'Packagist', name: p.name, version: String(p.version).replace(/^v/, '') }));
}

function parseGemfileLock(text) {
  const out = [];
  const specs = text.match(/^ {2}specs:\n([\s\S]*?)(?=\n\S|\n\n)/gm) || [];
  for (const s of specs) {
    for (const m of s.matchAll(/^ {4}([^\s(]+) \(([^)]+)\)$/gm)) out.push({ ecosystem: 'RubyGems', name: m[1], version: m[2] });
  }
  return out;
}

// ---------- Containers ----------
function parseDockerfile(text) {
  return [...text.matchAll(/^\s*FROM\s+(?:--\S+\s+)*([^\s]+)/gim)]
    .map((m) => m[1])
    .filter((img) => !/^\$|^scratch$/i.test(img));
}
