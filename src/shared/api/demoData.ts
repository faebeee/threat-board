/**
 * The made-up board that demo mode shows instead of the backend's (see `demo.ts`): five invented projects with real,
 * well-known advisories, so screenshots look like a working day without showing anyone's code. Every time is counted
 * back from `now` (unix seconds), so the board always looks freshly checked, and the same `now` gives the same data.
 */
import type {
  AgentPrompt,
  Advisory,
  Briefing,
  BriefingMeta,
  ExposureAnswer,
  ExposureQuery,
  Finding,
  FixPlan,
  Folder,
  InstalledPackage,
  Inventory,
  LevelHistory,
  LevelPoint,
  NewsItem,
  PackageRow,
  Posture,
  RepoInfo,
  Risk,
  Severity,
  Service,
  Endpoint,
  Snapshot,
  Source,
  SummaryModels,
  Tier,
  Trend,
} from "./types";

const DAY = 86_400;
const HOUR = 3600;

const STOREFRONT = "/Users/demo/work/storefront";
const BILLING = "/Users/demo/work/billing-api";
const LEDGER = "/Users/demo/work/ledger-service";
const INSIGHTS = "github:acme/insights";
const DOCS = "/Users/demo/work/docs-site";

/** The demo projects in the order the board lists them. */
export const DEMO_FOLDER_IDS = [STOREFRONT, BILLING, LEDGER, INSIGHTS, DOCS] as const;

const NAMES: Record<string, string> = {
  [STOREFRONT]: "storefront",
  [BILLING]: "billing-api",
  [LEDGER]: "ledger-service",
  [INSIGHTS]: "insights",
  [DOCS]: "docs-site",
};

const LOCKFILE: Record<string, { path: string; ecosystem: string }> = {
  [STOREFRONT]: { path: "package-lock.json", ecosystem: "npm" },
  [BILLING]: { path: "pnpm-lock.yaml", ecosystem: "npm" },
  [LEDGER]: { path: "gradle.lockfile", ecosystem: "Maven" },
  [INSIGHTS]: { path: "uv.lock", ecosystem: "PyPI" },
  [DOCS]: { path: "package-lock.json", ecosystem: "npm" },
};

// ---- installed packages ----

const NPM = `react react-dom next typescript zod clsx date-fns uuid dotenv express cors helmet morgan pino prisma @prisma/client
stripe nodemailer bcrypt jsonwebtoken ioredis bullmq socket.io-client graphql @apollo/client swr tailwindcss postcss
autoprefixer @radix-ui/react-dialog @radix-ui/react-popover @tanstack/react-query framer-motion sharp chalk commander yargs
debug ms semver minimatch glob rimraf mkdirp lru-cache tslib picocolors nanoid escape-html cookie qs body-parser
raw-body iconv-lite safer-buffer content-type mime mime-types negotiator accepts vary on-finished finalhandler
send serve-static etag fresh depd http-errors statuses toidentifier setprototypeof inherits destroy encodeurl
merge-descriptors methods range-parser proxy-addr forwarded ipaddr.js type-is media-typer cookie-signature
array-flatten utils-merge parseurl ee-first unpipe bytes call-bind get-intrinsic has-symbols function-bind
es-errors gopd hasown side-channel object-inspect supports-color has-flag ansi-styles color-convert color-name
strip-ansi ansi-regex string-width emoji-regex wrap-ansi cliui y18n escalade get-caller-file require-directory
source-map source-map-js buffer-from picomatch braces fill-range to-regex-range is-number micromatch
fast-glob glob-parent is-glob is-extglob merge2 @nodelib/fs.stat @nodelib/fs.walk run-parallel queue-microtask
reusify fastq readdirp anymatch normalize-path binary-extensions is-binary-path chokidar fsevents postcss-value-parser
caniuse-lite browserslist electron-to-chromium node-releases update-browserslist-db @babel/core @babel/parser
@babel/types @babel/traverse @babel/generator @babel/template @babel/helper-plugin-utils @babel/runtime regenerator-runtime
js-tokens loose-envify scheduler object-assign prop-types react-is styled-jsx @swc/helpers busboy streamsearch
client-only caniuse-api engine.io-client engine.io-parser socket.io-parser @socket.io/component-emitter xmlhttprequest-ssl
form-data asynckit combined-stream delayed-stream proxy-from-env tough-cookie punycode universalify
@mapbox/node-pre-gyp node-addon-api detect-libc make-dir nopt abbrev npmlog gauge are-we-there-yet tar minipass chownr
fs-minipass minizlib yallist node-fetch whatwg-url tr46 webidl-conversions https-proxy-agent agent-base`.split(/\s+/);
const NPM_DEV = `eslint prettier vitest @vitejs/plugin-react vite jsdom @testing-library/react @testing-library/user-event
@types/node @types/react @typescript-eslint/parser @typescript-eslint/eslint-plugin eslint-plugin-react husky lint-staged
nodemon ts-node esbuild rollup @eslint/js globals optionator levn type-check prelude-ls deep-is fast-levenshtein
word-wrap esquery esrecurse estraverse esutils espree acorn acorn-jsx eslint-scope eslint-visitor-keys
file-entry-cache flat-cache keyv json-buffer imurmurhash natural-compare ignore strip-json-comments`.split(/\s+/);
const MAVEN = `org.springframework.boot:spring-boot-starter org.springframework.boot:spring-boot-starter-web
org.springframework.boot:spring-boot-starter-data-jpa org.springframework.boot:spring-boot-autoconfigure
org.springframework:spring-core org.springframework:spring-web org.springframework:spring-webmvc org.springframework:spring-beans
org.springframework:spring-context org.springframework:spring-aop org.springframework:spring-expression org.springframework:spring-jdbc
org.springframework.data:spring-data-jpa org.hibernate.orm:hibernate-core jakarta.persistence:jakarta.persistence-api
org.postgresql:postgresql com.zaxxer:HikariCP org.flywaydb:flyway-core com.fasterxml.jackson.core:jackson-databind
com.fasterxml.jackson.core:jackson-core com.fasterxml.jackson.core:jackson-annotations com.fasterxml.jackson.datatype:jackson-datatype-jsr310
org.apache.tomcat.embed:tomcat-embed-core org.apache.tomcat.embed:tomcat-embed-websocket ch.qos.logback:logback-classic
ch.qos.logback:logback-core org.slf4j:slf4j-api org.apache.logging.log4j:log4j-api org.apache.logging.log4j:log4j-to-slf4j
io.micrometer:micrometer-core io.micrometer:micrometer-observation org.hdrhistogram:HdrHistogram org.latencyutils:LatencyUtils
com.google.guava:guava com.google.guava:failureaccess org.checkerframework:checker-qual com.google.errorprone:error_prone_annotations
org.apache.commons:commons-lang3 commons-io:commons-io commons-codec:commons-codec org.apache.httpcomponents.client5:httpclient5
org.apache.httpcomponents.core5:httpcore5 io.projectreactor:reactor-core org.reactivestreams:reactive-streams
net.bytebuddy:byte-buddy org.jboss.logging:jboss-logging com.github.ben-manes.caffeine:caffeine io.jsonwebtoken:jjwt-api
org.mapstruct:mapstruct org.projectlombok:lombok jakarta.validation:jakarta.validation-api org.hibernate.validator:hibernate-validator`.split(/\s+/);
const MAVEN_DEV = `org.junit.jupiter:junit-jupiter org.junit.jupiter:junit-jupiter-api org.mockito:mockito-core org.assertj:assertj-core
org.springframework.boot:spring-boot-starter-test org.testcontainers:postgresql org.testcontainers:testcontainers net.bytebuddy:byte-buddy-agent
org.objenesis:objenesis org.opentest4j:opentest4j`.split(/\s+/);
const PYPI = `fastapi uvicorn pydantic pydantic-core starlette anyio sniffio idna httpx httpcore h11 certifi charset-normalizer
urllib3 sqlalchemy greenlet alembic mako markupsafe psycopg pandas numpy python-dateutil six pytz tzdata pyarrow
duckdb polars click rich markdown-it-py mdurl pygments typer structlog orjson tenacity redis celery kombu amqp vine
billiard boto3 botocore s3transfer jmespath jinja2 itsdangerous python-multipart email-validator dnspython`.split(/\s+/);
const PYPI_DEV = `pytest pluggy iniconfig packaging ruff mypy mypy-extensions typing-extensions coverage pytest-cov pytest-asyncio`.split(/\s+/);

/** A dependency tree of `count` packages: the first `direct` declared, the rest pulled in by them, some development only. */
function tree(pool: string[], devPool: string[], ecosystem: string, count: number, direct: number, devCount: number): InstalledPackage[] {
  const out: InstalledPackage[] = [];
  const declared = pool.slice(0, direct);
  pool.slice(0, count).forEach((name, i) => {
    const isDirect = i < direct;
    const parent = declared[i % declared.length];
    const via = isDirect ? [] : i % 3 === 0 ? [parent, pool[direct + ((i * 7) % Math.max(1, count - direct))]].filter((v) => v !== name) : [parent];
    out.push({ ecosystem, name, version: version(name), direct: isDirect, dev: false, imported: isDirect && i % 2 === 0, via });
  });
  devPool.slice(0, devCount).forEach((name, i) => {
    out.push({ ecosystem, name, version: version(name), direct: i < 6, dev: true, imported: false, via: i < 6 ? [] : [devPool[i % 6]] });
  });
  return out;
}

/** A plausible version for a package, the same every time. */
function version(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `${(h % 9) + 1}.${(h >> 4) % 20}.${(h >> 9) % 12}`;
}

/** Puts the vulnerable packages of a project into its tree, where its rows say they are. */
function withVulnerable(list: InstalledPackage[], rows: PackageRow[]): InstalledPackage[] {
  const vulnerable = rows.map((r): InstalledPackage => ({
    ecosystem: r.ecosystem,
    name: r.name,
    version: r.installs[0].version,
    direct: r.direct,
    dev: r.dev,
    imported: r.importCount > 0,
    via: VIA[r.name] ?? [],
  }));
  const names = new Set(vulnerable.map((v) => v.name));
  return [...list.filter((p) => !names.has(p.name)), ...vulnerable];
}

/** The chain that pulls in each vulnerable package that is not declared. */
const VIA: Record<string, string[]> = {
  ws: ["socket.io-client", "engine.io-client"],
  "follow-redirects": ["axios"],
  "cross-spawn": ["eslint"],
  "path-to-regexp": ["express"],
  semver: ["bcrypt", "@mapbox/node-pre-gyp"],
  "org.yaml:snakeyaml": ["org.springframework.boot:spring-boot-starter"],
};

/** Every installed package of every demo project. */
export function demoInventory(): Inventory[] {
  const rows = demoRows();
  const of = (id: string) => rows.filter((r) => r.folderId === id);
  const trees: Record<string, InstalledPackage[]> = {
    [STOREFRONT]: tree(NPM, NPM_DEV, "npm", NPM.length, 28, 40),
    [BILLING]: tree(NPM.slice(9), NPM_DEV, "npm", 150, 18, 24),
    [LEDGER]: tree(MAVEN, MAVEN_DEV, "Maven", MAVEN.length, 14, MAVEN_DEV.length),
    [INSIGHTS]: tree(PYPI, PYPI_DEV, "PyPI", PYPI.length, 12, PYPI_DEV.length),
    [DOCS]: tree(NPM, NPM_DEV, "npm", 90, 10, 18),
  };
  return DEMO_FOLDER_IDS.map((id) => ({ folderId: id, packages: withVulnerable(trees[id], of(id)) }));
}

// ---- findings ----

interface AdvisoryInfo {
  id: string;
  cve: string;
  summary: string;
  description: string;
  severity: Severity;
  score: number;
  epss: number;
  fix: string;
  published: string;
  kev?: Finding["kev"];
}

const ADVISORIES: Record<string, AdvisoryInfo> = {
  log4shell: {
    id: "GHSA-jfh8-c2jp-5v3q",
    cve: "CVE-2021-44228",
    summary: "Remote code injection in Log4j",
    description:
      "Apache Log4j2 JNDI features used in configuration, log messages and parameters do not protect against attacker-controlled LDAP and other JNDI endpoints. An attacker who can control log messages can run arbitrary code loaded from LDAP servers.",
    severity: "critical",
    score: 10,
    epss: 0.944,
    fix: "2.15.0",
    published: "2021-12-10T00:00:00Z",
    kev: {
      name: "Apache Log4j2 Remote Code Execution Vulnerability",
      description:
        "Apache Log4j2 contains a vulnerability where JNDI features do not protect against attacker-controlled JNDI-related endpoints, allowing for remote code execution.",
      added: "2021-12-10",
      ransomware: true,
    },
  },
  log4jDos: {
    id: "GHSA-7rjr-3q55-vv33",
    cve: "CVE-2021-45046",
    summary: "Incomplete fix for Apache Log4j vulnerability",
    description:
      "The fix for CVE-2021-44228 in Log4j 2.15.0 was incomplete in certain non-default configurations, still allowing remote code execution in some environments.",
    severity: "critical",
    score: 9,
    epss: 0.943,
    fix: "2.16.0",
    published: "2021-12-14T00:00:00Z",
  },
  lodash: {
    id: "GHSA-35jh-r3h4-6jhm",
    cve: "CVE-2021-23337",
    summary: "Command Injection in lodash",
    description: "lodash versions prior to 4.17.21 are vulnerable to command injection via the template function.",
    severity: "high",
    score: 7.2,
    epss: 0.068,
    fix: "4.17.21",
    published: "2021-02-15T00:00:00Z",
  },
  axios: {
    id: "GHSA-wf5p-g6vw-rhxx",
    cve: "CVE-2023-45857",
    summary: "Axios Cross-Site Request Forgery Vulnerability",
    description:
      "Axios 1.5.1 reveals the confidential XSRF-TOKEN stored in cookies by including it in the X-XSRF-TOKEN header of every request made to any host, allowing attackers to view sensitive information.",
    severity: "moderate",
    score: 6.5,
    epss: 0.004,
    fix: "1.6.0",
    published: "2023-11-08T00:00:00Z",
  },
  ws: {
    id: "GHSA-3h5v-q93c-6h6q",
    cve: "CVE-2024-37890",
    summary: "ws affected by a DoS when handling a request with many HTTP headers",
    description: "A request with a number of headers exceeding the server.maxHeadersCount threshold could be used to crash a ws server.",
    severity: "high",
    score: 7.5,
    epss: 0.012,
    fix: "8.17.1",
    published: "2024-06-17T00:00:00Z",
  },
  followRedirects: {
    id: "GHSA-cxjh-pqwp-8mfp",
    cve: "CVE-2024-28849",
    summary: "follow-redirects' Proxy-Authorization header kept across hosts",
    description:
      "When using axios, follow-redirects clears the Authorization header during cross-domain redirect, but keeps the Proxy-Authorization header, which may contain credentials.",
    severity: "moderate",
    score: 6.5,
    epss: 0.002,
    fix: "1.15.6",
    published: "2024-03-14T00:00:00Z",
  },
  crossSpawn: {
    id: "GHSA-3xgq-45jj-v275",
    cve: "CVE-2024-21538",
    summary: "Regular Expression Denial of Service (ReDoS) in cross-spawn",
    description: "Versions of cross-spawn before 7.0.5 are vulnerable to Regular Expression Denial of Service due to improper input sanitization.",
    severity: "high",
    score: 7.5,
    epss: 0.003,
    fix: "7.0.5",
    published: "2024-11-08T00:00:00Z",
  },
  pathToRegexp: {
    id: "GHSA-9wv6-86v2-598j",
    cve: "CVE-2024-45296",
    summary: "path-to-regexp outputs backtracking regular expressions",
    description:
      "A bad regular expression is generated any time you have two parameters within a single segment, separated by something that is not a period. It can block the event loop.",
    severity: "high",
    score: 7.5,
    epss: 0.006,
    fix: "0.1.10",
    published: "2024-09-09T00:00:00Z",
  },
  semver: {
    id: "GHSA-c2qf-rxjj-qqgw",
    cve: "CVE-2022-25883",
    summary: "semver vulnerable to Regular Expression Denial of Service",
    description: "Versions of semver before 7.5.2 are vulnerable to ReDoS via the function new Range, when untrusted user data is provided as a range.",
    severity: "moderate",
    score: 5.3,
    epss: 0.005,
    fix: "7.5.2",
    published: "2023-06-21T00:00:00Z",
  },
  snakeyaml: {
    id: "GHSA-mjmj-j48q-9wg2",
    cve: "CVE-2022-1471",
    summary: "SnakeYaml Constructor Deserialization Remote Code Execution",
    description:
      "SnakeYaml's Constructor class does not restrict types which can be instantiated during deserialization. Deserializing YAML content provided by an attacker can lead to remote code execution.",
    severity: "high",
    score: 8.3,
    epss: 0.47,
    fix: "2.0",
    published: "2022-12-12T00:00:00Z",
  },
  jinja2: {
    id: "GHSA-gmj6-6f8f-6699",
    cve: "CVE-2024-56201",
    summary: "Jinja has a sandbox breakout through malicious filenames",
    description:
      "A bug in the Jinja compiler allows an attacker that controls both the content and filename of a template to execute arbitrary Python code, regardless of whether the sandbox is used.",
    severity: "moderate",
    score: 5.4,
    epss: 0.002,
    fix: "3.1.5",
    published: "2024-12-23T00:00:00Z",
  },
  requests: {
    id: "GHSA-9wx4-h78v-vm56",
    cve: "CVE-2024-35195",
    summary: "Requests Session object does not verify requests after making first request with verify=False",
    description:
      "When making requests through a Requests Session, if the first request is made with verify=False to disable cert verification, all subsequent requests to the same host will continue to ignore cert verification.",
    severity: "moderate",
    score: 5.6,
    epss: 0.001,
    fix: "2.32.0",
    published: "2024-05-20T00:00:00Z",
  },
};

function finding(a: AdvisoryInfo, tier: Tier, reach: Finding["reach"] = null): Finding {
  return {
    id: a.id,
    cve: a.cve,
    summary: a.summary,
    severity: a.severity,
    score: a.score,
    epss: a.epss,
    kev: a.kev ?? null,
    malware: false,
    informational: false,
    fix: a.fix,
    published: a.published,
    tier,
    dismissed: null,
    status: null,
    review: null,
    reopened: null,
    reach,
  };
}

interface RowInput {
  folderId: string;
  name: string;
  version: string;
  tier: Tier;
  reason: string;
  advisories: AdvisoryInfo[];
  fix: string;
  kind: "major" | "minor" | "patch";
  direct?: boolean;
  dev?: boolean;
  imports?: string[];
  calls?: { path: string; line: number; symbol: string }[];
  notes: string;
}

function row(o: RowInput): PackageRow {
  const { ecosystem, path } = LOCKFILE[o.folderId];
  const imports = o.imports ?? [];
  const worst = o.advisories[0];
  return {
    key: `${o.folderId}|${ecosystem}|${o.name}`,
    folderId: o.folderId,
    ecosystem,
    name: o.name,
    tier: o.tier,
    reason: o.reason,
    severity: worst.severity,
    exploited: o.advisories.some((a) => a.kev),
    malware: false,
    epss: Math.max(...o.advisories.map((a) => a.epss)),
    direct: o.direct ?? false,
    dev: o.dev ?? false,
    traceable: true,
    installs: [{ version: o.version, lockfile: path }],
    imports: imports.map((p, i) => ({ path: p, line: 3 + i * 4, test: p.includes("test") })),
    importCount: imports.length,
    fix: o.fix,
    upgrade: { from: o.version, to: o.fix, kind: o.kind, breaking: o.kind === "major", latest: null, notes: o.notes },
    unfixed: 0,
    advisories: o.advisories.map((a) => finding(a, o.tier, o.calls ? { symbols: [o.calls[0].symbol], calls: o.calls } : null)),
  };
}

/** The open vulnerable packages of the demo projects, most urgent first. */
export function demoRows(): PackageRow[] {
  const A = ADVISORIES;
  return [
    row({
      folderId: LEDGER,
      name: "org.apache.logging.log4j:log4j-core",
      version: "2.14.1",
      tier: "act",
      reason: "Attackers are exploiting this, and your code imports it",
      advisories: [A.log4shell, A.log4jDos],
      fix: "2.17.1",
      kind: "minor",
      direct: true,
      imports: ["src/main/java/com/acme/ledger/LedgerApplication.java", "src/main/java/com/acme/ledger/audit/AuditLog.java"],
      notes: "https://logging.apache.org/log4j/2.x/release-notes.html",
    }),
    row({
      folderId: STOREFRONT,
      name: "lodash",
      version: "4.17.20",
      tier: "act",
      reason: "Your code calls template, which the advisory names as affected",
      advisories: [A.lodash],
      fix: "4.17.21",
      kind: "patch",
      direct: true,
      imports: ["src/lib/email/render.ts", "src/app/checkout/summary.tsx"],
      calls: [{ path: "src/lib/email/render.ts", line: 18, symbol: "template" }],
      notes: "https://github.com/lodash/lodash/releases",
    }),
    row({
      folderId: LEDGER,
      name: "org.yaml:snakeyaml",
      version: "1.33",
      tier: "indirect",
      reason: "Only needed by another dependency",
      advisories: [A.snakeyaml],
      fix: "2.0",
      kind: "major",
      notes: "https://bitbucket.org/snakeyaml/snakeyaml/wiki/Changes",
    }),
    row({
      folderId: BILLING,
      name: "path-to-regexp",
      version: "0.1.7",
      tier: "indirect",
      reason: "Only needed by another dependency",
      advisories: [A.pathToRegexp],
      fix: "0.1.10",
      kind: "patch",
      notes: "https://github.com/pillarjs/path-to-regexp/releases",
    }),
    row({
      folderId: STOREFRONT,
      name: "ws",
      version: "8.17.0",
      tier: "indirect",
      reason: "Only needed by another dependency",
      advisories: [A.ws],
      fix: "8.17.1",
      kind: "patch",
      notes: "https://github.com/websockets/ws/releases",
    }),
    row({
      folderId: STOREFRONT,
      name: "axios",
      version: "1.5.1",
      tier: "used",
      reason: "Your code imports it",
      advisories: [A.axios],
      fix: "1.6.0",
      kind: "minor",
      direct: true,
      imports: ["src/lib/api/client.ts"],
      notes: "https://github.com/axios/axios/releases",
    }),
    row({
      folderId: BILLING,
      name: "axios",
      version: "1.5.1",
      tier: "used",
      reason: "Your code imports it",
      advisories: [A.axios],
      fix: "1.6.0",
      kind: "minor",
      direct: true,
      imports: ["src/integrations/tax.ts", "src/integrations/fx-rates.ts"],
      notes: "https://github.com/axios/axios/releases",
    }),
    row({
      folderId: INSIGHTS,
      name: "jinja2",
      version: "3.1.4",
      tier: "used",
      reason: "Your code imports it",
      advisories: [A.jinja2],
      fix: "3.1.5",
      kind: "patch",
      direct: true,
      imports: ["insights/reports/render.py"],
      notes: "https://github.com/pallets/jinja/releases",
    }),
    row({
      folderId: INSIGHTS,
      name: "requests",
      version: "2.31.0",
      tier: "used",
      reason: "You depend on it directly",
      advisories: [A.requests],
      fix: "2.32.0",
      kind: "minor",
      direct: true,
      notes: "https://github.com/psf/requests/releases",
    }),
    row({
      folderId: STOREFRONT,
      name: "follow-redirects",
      version: "1.15.5",
      tier: "indirect",
      reason: "Only needed by another dependency",
      advisories: [A.followRedirects],
      fix: "1.15.6",
      kind: "patch",
      notes: "https://github.com/follow-redirects/follow-redirects/releases",
    }),
    row({
      folderId: BILLING,
      name: "semver",
      version: "7.5.1",
      tier: "indirect",
      reason: "Only needed by another dependency",
      advisories: [A.semver],
      fix: "7.5.2",
      kind: "patch",
      notes: "https://github.com/npm/node-semver/releases",
    }),
    row({
      folderId: STOREFRONT,
      name: "cross-spawn",
      version: "7.0.3",
      tier: "dev",
      reason: "Only used by development tooling",
      advisories: [A.crossSpawn],
      fix: "7.0.5",
      kind: "patch",
      dev: true,
      notes: "https://github.com/moxystudio/node-cross-spawn/releases",
    }),
  ];
}

// ---- the snapshot ----

function folder(id: string, now: number, packages: number, extra: Partial<Folder> = {}): Folder {
  const lock = LOCKFILE[id];
  return {
    id,
    name: NAMES[id],
    ownName: NAMES[id],
    importance: "normal",
    checks: { codeScan: null, secretHistory: null, repoSettings: null, packageHealth: null },
    path: id.startsWith("github:") ? `/Users/demo/Library/Application Support/situation-board/repos/${NAMES[id]}` : id,
    lastScan: now - 4 * 60,
    error: null,
    packageCount: packages,
    unchecked: 0,
    lockfiles: [{ path: lock.path, ecosystem: lock.ecosystem, packageCount: packages, warning: null }],
    uncovered: [],
    remote: null,
    ...extra,
  };
}

function risk(o: Omit<Risk, "key" | "dismissed" | "review" | "reopened" | "url" | "fixable"> & Partial<Risk>): Risk {
  return { key: `${o.folderId}|risk|${o.id}`, url: "", dismissed: null, review: null, reopened: null, fixable: false, ...o };
}

const SOURCES = [
  ["supply-chain-weekly", "Supply Chain Weekly"],
  ["patch-desk", "The Patch Desk"],
  ["vuln-ledger", "Vuln Ledger"],
  ["open-source-watch", "Open Source Watch"],
  ["incident-wire", "Incident Wire"],
] as const;

function sources(now: number): Source[] {
  return SOURCES.map(([id, name], i) => ({
    id: `rss:${id}`,
    kind: "rss",
    name,
    target: `https://${id}.example/feed.xml`,
    enabled: true,
    lastFetch: now - (6 + i * 3) * 60,
    error: null,
  }));
}

/** Made-up services, so that no real one is shown with a problem it does not have. */
function demoService(now: number, name: string, o: Partial<Service> = {}): Service {
  const id = name.toLowerCase().replace(" ", "-");
  return {
    id,
    name,
    url: `https://${id}.example`,
    folderIds: [],
    feed: "",
    status: "ok",
    summary: "All Systems Operational",
    affected: [],
    incidents: [],
    maintenance: [],
    checked: now - 2 * 60,
    reached: now - 2 * 60,
    error: null,
    ...o,
  };
}

/** A made-up address of a demo project that is up. */
function demoEndpoint(now: number, host: string, folderId: string, o: Partial<Endpoint> = {}): Endpoint {
  const url = `https://${host}/`;
  return {
    id: url,
    name: host,
    url,
    folderId,
    expectStatus: 0,
    expectText: "",
    status: "ok",
    since: now - 12 * DAY,
    checked: now - 2 * 60,
    fails: 0,
    latency: 84,
    error: null,
    certExpires: now + 63 * DAY,
    audited: now - 3 * HOUR,
    issues: [],
    ...o,
  };
}

function news(now: number): NewsItem[] {
  const item = (n: number, source: string, title: string, summary: string, hoursAgo: number, cves: string[], mentions: NewsItem["mentions"]): NewsItem => ({
    id: `rss:${source}#${n}`,
    sourceId: `rss:${source}`,
    title,
    summary,
    url: `https://${source}.example/posts/${n}`,
    published: now - hoursAgo * HOUR,
    cves,
    group: "",
    mentions,
  });
  return [
    item(
      1,
      "incident-wire",
      "Log4Shell scanning surges again as botnets add it to their kits",
      "Honeypots saw a sharp rise in JNDI lookup probes this week. Unpatched Log4j 2 services remain a favourite way in.",
      3,
      ["CVE-2021-44228"],
      [{ label: "CVE-2021-44228", finding: true, folders: [LEDGER] }],
    ),
    item(
      2,
      "supply-chain-weekly",
      "Worm in npm steals tokens through post-install scripts",
      "A self-spreading package publishes copies of itself with stolen npm tokens. Teams should check install scripts and rotate tokens.",
      7,
      [],
      [],
    ),
    item(
      3,
      "patch-desk",
      "Template injection: why lodash.template still shows up in audits",
      "Older lodash versions are still common in front-end bundles, and template() with user input is the risky part.",
      11,
      ["CVE-2021-23337"],
      [{ label: "CVE-2021-23337", finding: true, folders: [STOREFRONT] }],
    ),
    item(
      4,
      "open-source-watch",
      "Axios maintainers ship a security release for SSRF in absolute URLs",
      "Requests built from untrusted input could reach internal hosts. Upgrade if your servers build URLs from user data.",
      20,
      [],
      [{ label: "axios", finding: false, folders: [STOREFRONT, BILLING] }],
    ),
    item(
      5,
      "vuln-ledger",
      "SnakeYAML deserialization bug keeps turning up in Spring services",
      "Version 2.0 changed the default constructor; services stuck on 1.x through older Spring Boot starters are still exposed.",
      28,
      ["CVE-2022-1471"],
      [{ label: "CVE-2022-1471", finding: true, folders: [LEDGER] }],
    ),
    item(
      6,
      "incident-wire",
      "Ransomware group exploits a VPN appliance zero-day",
      "Several hundred appliances were compromised before a patch shipped. CISA added the flaw to its catalogue.",
      34,
      [],
      [],
    ),
    item(
      7,
      "supply-chain-weekly",
      "Typosquats of popular Python packages pulled from PyPI",
      "Dozens of lookalike names for requests, urllib3 and fastapi carried a credential stealer.",
      46,
      [],
      [{ label: "requests", finding: false, folders: [INSIGHTS] }],
    ),
    item(
      8,
      "open-source-watch",
      "GitHub Actions: pin third-party actions to a commit",
      "A compromised tag in a popular action shows why version tags are not enough.",
      60,
      [],
      [],
    ),
  ];
}

function advisories(rows: PackageRow[], now: number): Advisory[] {
  const seen = new Map<string, Advisory>();
  for (const r of rows)
    for (const f of r.advisories) {
      const a = Object.values(ADVISORIES).find((x) => x.id === f.id);
      const known = seen.get(f.id);
      if (known) {
        if (!known.folders.includes(r.folderId)) known.folders.push(r.folderId);
        continue;
      }
      seen.set(f.id, {
        id: f.id,
        cve: f.cve,
        summary: f.summary,
        description: a?.description ?? "",
        severity: f.severity,
        kind: f.kev ? "exploited" : "reviewed",
        published: f.published,
        url: `https://github.com/advisories/${f.id}`,
        packages: [r.name],
        exploited: f.kev !== null,
        status: "affected",
        folders: [r.folderId],
        products: [],
      });
    }
  const elsewhere: Advisory = {
    id: "GHSA-demo-none-0001",
    cve: null,
    summary: "Prototype pollution in an unused templating helper",
    description: "A helper package none of your projects install.",
    severity: "high",
    kind: "reviewed",
    published: new Date((now - 5 * HOUR) * 1000).toISOString(),
    url: "https://github.com/advisories",
    packages: ["handlebars-helpers"],
    exploited: false,
    status: "none",
    folders: [],
    products: [],
  };
  return [...seen.values(), elsewhere];
}

function posture(
  now: number,
  o: {
    act: number;
    used: number;
    indirect: number;
    overdue: number;
    exploited: PackageRow[];
    chance: number;
    top: [string, number] | null;
    packages: number;
    direct: number;
    dev: number;
    ecosystems: string[];
    libyears: number;
  },
): Posture {
  return {
    exposure: {
      tiers: [
        {
          tier: "act",
          targetDays: 7,
          open: o.act,
          overdue: Math.min(o.act, o.overdue),
          oldest: o.act ? now - 19 * DAY : 0,
          oldestName: o.act ? (o.top?.[0] ?? "") : "",
        },
        { tier: "used", targetDays: 30, open: o.used, overdue: 0, oldest: o.used ? now - 12 * DAY : 0, oldestName: o.used ? "axios 1.5.1" : "" },
        {
          tier: "indirect",
          targetDays: 90,
          open: o.indirect,
          overdue: 0,
          oldest: o.indirect ? now - 41 * DAY : 0,
          oldestName: o.indirect ? "path-to-regexp 0.1.7" : "",
        },
      ],
      exploited: o.exploited.map((r) => ({ key: r.key, folderId: r.folderId, name: `${r.name} ${r.installs[0].version}`, since: now - 19 * DAY })),
      chance: o.chance,
      expected: o.chance * 1.1,
      scored: o.act + o.used + o.indirect,
      top: o.top,
      fixed: [
        { tier: "act", fixed: 3, medianDays: 2, onTime: 3 },
        { tier: "used", fixed: 7, medianDays: 11, onTime: 6 },
        { tier: "indirect", fixed: 12, medianDays: 34, onTime: 11 },
      ],
      since: now - 180 * DAY,
    },
    surface: {
      packages: o.packages,
      direct: o.direct,
      indirect: o.packages - o.direct - o.dev,
      dev: o.dev,
      ecosystems: o.ecosystems,
      actions: 9,
      scripts: 4,
      npmDirect: o.direct,
      npmKnown: Math.round(o.direct * 0.8),
      maintainers: Math.round(o.direct * 1.4),
      singleMaintainer: Math.round(o.direct * 0.3),
      provenance: Math.round(o.direct * 0.25),
      libyears: o.libyears,
      dated: o.direct,
      behind: Math.round(o.direct * 0.45),
      lagging: [
        { name: "express", version: "4.18.2", latest: "5.1.0", years: 1.6 },
        { name: "next", version: "13.5.6", latest: "15.1.3", years: 1.2 },
      ],
    },
    coverage: {
      packages: o.packages,
      checked: o.packages,
      unreadable: [],
      uncovered: [],
      failed: [],
      oldestCheck: now - 4 * 60,
      blind: ["Helm templates, and values that Terraform reads from variables or modules, are not resolved."],
    },
  };
}

/** The demo board, as the backend would send it at `now`. */
export function demoSnapshot(now: number): Snapshot {
  const rows = demoRows();
  const inventory = demoInventory();
  const count = (id: string) => inventory.find((i) => i.folderId === id)?.packages.length ?? 0;
  const folders = [
    folder(STOREFRONT, now, count(STOREFRONT), { uncovered: ["Dockerfile"], importance: "critical" }),
    folder(BILLING, now, count(BILLING)),
    folder(LEDGER, now, count(LEDGER)),
    folder(INSIGHTS, now, count(INSIGHTS), { remote: { repo: "acme/insights", branch: "main", private: true, head: "4f2c9e1", fetched: now - 6 * 60 } }),
    folder(DOCS, now, count(DOCS)),
  ];
  const projectPosture = (id: string) => {
    const mine = rows.filter((r) => r.folderId === id);
    const tier = (t: Tier) => mine.filter((r) => r.tier === t).length;
    const top = [...mine].sort((a, b) => (b.epss ?? 0) - (a.epss ?? 0))[0];
    const pkgs = inventory.find((i) => i.folderId === id)?.packages ?? [];
    return {
      folderId: id,
      ...posture(now, {
        act: tier("act"),
        used: tier("used"),
        indirect: tier("indirect"),
        overdue: tier("act"),
        exploited: mine.filter((r) => r.exploited),
        chance: top ? Math.min(0.97, (top.epss ?? 0) * 1.05) : 0,
        top: top ? [`${top.name} ${top.installs[0].version}`, top.epss ?? 0] : null,
        packages: pkgs.length,
        direct: pkgs.filter((p) => p.direct && !p.dev).length,
        dev: pkgs.filter((p) => p.dev).length,
        ecosystems: [LOCKFILE[id].ecosystem],
        libyears: Math.round(pkgs.length * 0.04 * 10) / 10,
      }),
    };
  };
  const all = posture(now, {
    act: rows.filter((r) => r.tier === "act").length,
    used: rows.filter((r) => r.tier === "used").length,
    indirect: rows.filter((r) => r.tier === "indirect").length,
    overdue: 1,
    exploited: rows.filter((r) => r.exploited),
    chance: 0.96,
    top: ["org.apache.logging.log4j:log4j-core 2.14.1", 0.944],
    packages: inventory.reduce((n, i) => n + i.packages.length, 0),
    direct: inventory.reduce((n, i) => n + i.packages.filter((p) => p.direct && !p.dev).length, 0),
    dev: inventory.reduce((n, i) => n + i.packages.filter((p) => p.dev).length, 0),
    ecosystems: ["npm", "Maven", "PyPI"],
    libyears: 31.4,
  });
  const key = (id: string, name: string) => rows.find((r) => r.folderId === id && r.name === name)?.key ?? "";

  return {
    folders,
    packages: rows,
    advisories: advisories(rows, now),
    news: news(now),
    sources: sources(now),
    settings: {
      intervalMinutes: 60,
      xIntervalMinutes: 180,
      notifications: true,
      releaseDates: true,
      packageHealth: true,
      codeScan: true,
      summaryProvider: "apple",
      summaryModel: "",
      briefingMinute: 360,
      machine: true,
      extensionLookup: false,
      updates: true,
      nvd: false,
      secretHistory: true,
      repoSettings: true,
    },
    lastCheck: now - 4 * 60,
    errors: [],
    hasXToken: false,
    risks: [
      risk({
        id: "secret:stripe",
        folderId: STOREFRONT,
        kind: "secret",
        severity: "critical",
        title: "Stripe live key in .env.production",
        detail: "A value that looks like a Stripe live secret key is in a file that git does not ignore.",
        advice: "Roll the key in the Stripe dashboard, then load it from your secret store instead of the repository.",
        places: [{ path: ".env.production", line: 4 }],
      }),
      risk({
        id: "pipeline:prt",
        folderId: INSIGHTS,
        kind: "pipeline",
        severity: "high",
        title: "Pull request code run with secrets",
        detail:
          "preview.yml runs on pull_request_target and checks out the pull request's own code, so anyone who opens a pull request can read the workflow's secrets.",
        advice: "Run untrusted code on pull_request instead, or check out the base branch only.",
        places: [{ path: ".github/workflows/preview.yml", line: 12 }],
        fixable: false,
      }),
      risk({
        id: "eol:spring-boot",
        folderId: LEDGER,
        kind: "eol",
        severity: "high",
        title: "Spring Boot 2.7 is out of support",
        detail: "Open-source support for Spring Boot 2.7 ended on 24 November 2023. It gets no more security fixes.",
        advice: "Plan the move to Spring Boot 3.4.",
        places: [{ path: "build.gradle.kts", line: 3 }],
        url: "https://endoflife.date/spring-boot",
      }),
      risk({
        id: "infra:docker-root",
        folderId: LEDGER,
        kind: "infra",
        severity: "low",
        title: "The container in Dockerfile runs as root",
        detail: "Nothing in the Dockerfile switches to another user. Someone who breaks into the app then has every right inside the container.",
        advice: "Create a user and add USER before the last CMD or ENTRYPOINT.",
        places: [{ path: "Dockerfile", line: 1 }],
      }),
      risk({
        id: "action:checkout",
        folderId: BILLING,
        kind: "action",
        severity: "moderate",
        title: "Third-party action not pinned to a commit",
        detail: "deploy.yml uses some-org/setup-deploy@v2. Whoever controls that tag controls what runs in your pipeline.",
        advice: "Pin it to a full commit SHA and let Dependabot update it.",
        places: [{ path: ".github/workflows/deploy.yml", line: 27 }],
        fixable: true,
      }),
      risk({
        id: "release:ui-kit",
        folderId: STOREFRONT,
        kind: "release",
        severity: "low",
        title: "@radix-ui/react-popover was released 2 days ago",
        detail: "Most malicious releases are found within days. This one is new enough to keep an eye on.",
        advice: "Nothing to do now; it leaves the list after 7 days.",
        places: [{ path: "package-lock.json", line: 0 }],
      }),
    ],
    endpoints: [
      demoEndpoint(now, "shop.acme.example", STOREFRONT),
      demoEndpoint(now, "ledger.acme.example", LEDGER, { latency: 213, certExpires: now + 9 * DAY }),
      demoEndpoint(now, "docs.acme.example", DOCS, { latency: 41 }),
    ],
    attackPaths: [
      {
        id: `${LEDGER}|path|package`,
        folderId: LEDGER,
        severity: "critical",
        title: "Into ledger-service through log4j-core",
        steps: [
          { text: "Anyone can reach ledger.acme.example", link: "" },
          { text: "ledger-service uses a package attackers exploit: log4j-core 2.14.1", link: `package:${key(LEDGER, "org.apache.logging.log4j:log4j-core")}` },
          { text: "The container in Dockerfile runs as root", link: `risk:${LEDGER}|risk|infra:docker-root` },
        ],
        fix: "Update log4j-core to 2.17.1",
        fixLink: `package:${key(LEDGER, "org.apache.logging.log4j:log4j-core")}`,
      },
    ],
    images: [
      {
        key: `${STOREFRONT}|image|node:18-alpine`,
        folderId: STOREFRONT,
        image: "node:18-alpine",
        floating: true,
        places: [{ path: "Dockerfile", line: 1 }],
        notes: ["The tag moves: a rebuild can pull different code. Pin a digest."],
        scan: {
          at: now - 2 * HOUR,
          running: false,
          error: null,
          critical: 0,
          high: 2,
          other: 11,
          fixable: 9,
          top: [
            {
              id: "CVE-2024-6119",
              package: "libssl3",
              installed: "3.1.4-r5",
              fixed: "3.1.7-r0",
              severity: "high",
              title: "openssl: possible denial of service in X.509 name checks",
            },
          ],
        },
      },
    ],
    changes: {
      since: now - 2 * DAY,
      new: [
        {
          key: key(STOREFRONT, "lodash"),
          risk: false,
          folderId: STOREFRONT,
          title: "lodash 4.17.20",
          detail: "Your code calls template, which the advisory names as affected",
          rank: 0,
        },
        { key: `${INSIGHTS}|risk|pipeline:prt`, risk: true, folderId: INSIGHTS, title: "Pull request code run with secrets", detail: "preview.yml", rank: 1 },
      ],
      worse: [
        { key: key(LEDGER, "org.yaml:snakeyaml"), risk: false, folderId: LEDGER, title: "org.yaml:snakeyaml 1.33", detail: "EPSS rose to 47 %", rank: 2 },
      ],
      resolved: [
        { key: `${BILLING}|npm|body-parser`, risk: false, folderId: BILLING, title: "body-parser 1.20.2", detail: "Updated to 1.20.3", rank: 3 },
        { key: `${DOCS}|npm|micromatch`, risk: false, folderId: DOCS, title: "micromatch 4.0.5", detail: "Updated to 4.0.8", rank: 4 },
      ],
    },
    fixes: [
      {
        id: "demo-run-1",
        target: `${BILLING}|npm|body-parser`,
        title: "Update body-parser to 1.20.3",
        branch: "situation-board/update-body-parser-to-1.20.3",
        status: "passed",
        message: "The change is committed and your tests pass",
        log: "$ pnpm update body-parser@1.20.3\n$ pnpm test\n✓ 214 tests passed",
        started: now - 26 * HOUR,
        finished: now - 26 * HOUR + 140,
      },
    ],
    summary: {
      at: now - 3 * HOUR,
      headline: "Log4Shell is still open in ledger-service, and lodash in storefront now needs a patch.",
      points: [
        {
          text: "ledger-service runs log4j-core 2.14.1, which attackers exploit. Update to 2.17.1.",
          link: `package:${key(LEDGER, "org.apache.logging.log4j:log4j-core")}`,
        },
        { text: "storefront calls lodash template, named in CVE-2021-23337. A patch release fixes it.", link: `package:${key(STOREFRONT, "lodash")}` },
        { text: "A Stripe live key sits in storefront's .env.production.", link: `risk:${STOREFRONT}|risk|secret:stripe` },
        { text: "Log4Shell scanning surged again this week.", link: "news:rss:incident-wire#1" },
      ],
      model: "Apple Intelligence",
      briefing: dayId(now),
    },
    machine: { scanned: now - HOUR, tools: 37, extensions: 24, mcpServers: 3, credentials: 2 },
    software: {
      products: [
        {
          id: "docker-desktop",
          folderId: STOREFRONT,
          name: "Docker Desktop",
          kind: "app",
          version: "4.36.0",
          setVersion: "",
          foundVersion: "4.36.0",
          foundAt: "/Applications/Docker.app",
          projects: [STOREFRONT],
          covers: ["news", "feed", "nvd", "support"],
          names: ["Docker Desktop"],
          checked: now - HOUR,
          error: null,
          vulnerabilities: 0,
          support: null,
          latest: "4.37.1",
        },
        {
          id: "postgresql",
          folderId: LEDGER,
          name: "PostgreSQL",
          kind: "platform",
          version: "14.11",
          setVersion: "14.11",
          foundVersion: "",
          foundAt: "",
          projects: [LEDGER, BILLING],
          covers: ["news", "cisa", "osv", "support"],
          names: ["PostgreSQL", "Postgres"],
          checked: now - HOUR,
          error: null,
          vulnerabilities: 2,
          support: "Support for 14 ends on 12 November 2026",
          latest: "14.15",
        },
        {
          id: "vscode",
          folderId: "",
          name: "Visual Studio Code",
          kind: "app",
          version: "1.96.2",
          setVersion: "",
          foundVersion: "1.96.2",
          foundAt: "/Applications/Visual Studio Code.app",
          projects: [],
          covers: ["news", "feed", "nvd"],
          names: ["Visual Studio Code", "VS Code"],
          checked: now - HOUR,
          error: null,
          vulnerabilities: 0,
          support: null,
          latest: null,
        },
      ],
      suggestions: [{ id: "redis", name: "Redis", kind: "platform", version: "", place: "", projects: [BILLING] }],
      catalog: [
        { id: "docker-desktop", name: "Docker Desktop", kind: "app", names: ["Docker Desktop"] },
        { id: "postgresql", name: "PostgreSQL", kind: "platform", names: ["PostgreSQL", "Postgres"] },
        { id: "redis", name: "Redis", kind: "platform", names: ["Redis"] },
        { id: "vscode", name: "Visual Studio Code", kind: "app", names: ["Visual Studio Code", "VS Code"] },
      ],
    },
    services: {
      watched: [
        demoService(now, "Acme Deploy", {
          folderIds: [STOREFRONT, BILLING],
          status: "minor",
          summary: "Partially Degraded Service",
          affected: ["Build queue", "Webhooks"],
          incidents: [{ name: "Builds start late", url: "https://acme-deploy.example/incidents/1", phase: "identified", started: now - 38 * 60 }],
        }),
        demoService(now, "Acme Git"),
        demoService(now, "Acme Tickets"),
        demoService(now, "Acme Registry", { folderIds: [STOREFRONT] }),
      ],
      suggestions: [],
    },
    histories: [STOREFRONT, BILLING, LEDGER, DOCS].map((id, i) => ({
      folderId: id,
      built: now - 5 * HOUR,
      commits: 1840 - i * 390,
      since: now - (900 - i * 120) * DAY,
      error: null,
    })),
    github: { login: "demo-user", method: "gh", error: null, deviceFlow: true },
    githubDevice: null,
    hasTrivy: true,
    hasOpengrep: false,
    writingSummary: false,
    summaryError: null,
    update: null,
    posture: { all, projects: DEMO_FOLDER_IDS.map(projectPosture) },
  };
}

// ---- history over time ----

type Counts = Pick<LevelPoint, "act" | "critical" | "high" | "moderate" | "low">;

const LEVEL_WHY: Record<LevelPoint["level"], string> = {
  severe: "Attackers exploit a vulnerability in your code",
  elevated: "High-severity findings are open",
  guarded: "Moderate findings are open",
  clear: "Nothing open needs attention",
};

/** The recorded threat levels of each demo project over the last weeks: a story with a few turns. */
export function demoThreatHistory(now: number): LevelHistory[] {
  const point = (daysAgo: number, level: LevelPoint["level"], c: Counts): LevelPoint => ({ at: now - daysAgo * DAY, level, why: LEVEL_WHY[level], ...c });
  return [
    {
      folderId: STOREFRONT,
      points: [
        point(40, "elevated", { act: 0, critical: 0, high: 3, moderate: 2, low: 1 }),
        point(26, "elevated", { act: 0, critical: 0, high: 2, moderate: 2, low: 0 }),
        point(15, "guarded", { act: 0, critical: 0, high: 1, moderate: 2, low: 0 }),
        point(2, "severe", { act: 1, critical: 0, high: 3, moderate: 2, low: 0 }),
      ],
    },
    {
      folderId: BILLING,
      points: [
        point(38, "elevated", { act: 0, critical: 0, high: 2, moderate: 2, low: 1 }),
        point(1, "elevated", { act: 0, critical: 0, high: 1, moderate: 2, low: 0 }),
      ],
    },
    {
      folderId: LEDGER,
      points: [
        point(45, "elevated", { act: 0, critical: 0, high: 1, moderate: 0, low: 0 }),
        point(19, "severe", { act: 1, critical: 1, high: 1, moderate: 0, low: 0 }),
      ],
    },
    {
      folderId: INSIGHTS,
      points: [
        point(33, "clear", { act: 0, critical: 0, high: 0, moderate: 0, low: 0 }),
        point(21, "guarded", { act: 0, critical: 0, high: 0, moderate: 1, low: 0 }),
        point(6, "guarded", { act: 0, critical: 0, high: 0, moderate: 2, low: 0 }),
      ],
    },
    {
      folderId: DOCS,
      points: [
        point(30, "guarded", { act: 0, critical: 0, high: 0, moderate: 1, low: 0 }),
        point(2, "clear", { act: 0, critical: 0, high: 0, moderate: 0, low: 0 }),
      ],
    },
  ];
}

/** Each demo project's open findings for the last 14 days, oldest first. */
export function demoTrends(): Trend[] {
  return [
    { folderId: STOREFRONT, counts: [6, 6, 6, 5, 5, 5, 4, 4, 4, 4, 4, 5, 6, 6] },
    { folderId: BILLING, counts: [5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3] },
    { folderId: LEDGER, counts: [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2] },
    { folderId: INSIGHTS, counts: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2] },
    { folderId: DOCS, counts: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0] },
  ];
}

// ---- briefings ----

/** The local date `now` falls on, as briefings name it. */
function dayId(now: number): string {
  const d = new Date(now * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const HEADLINES = [
  "Log4Shell is still open in ledger-service, and lodash in storefront now needs a patch.",
  "Quiet day: two moderate findings fixed in billing-api.",
  "A new pipeline risk in insights; nothing else changed.",
  "SnakeYAML in ledger-service is more likely to be exploited now.",
  "docs-site is clear after micromatch was updated.",
  "Three news reports about packages you use; no new findings.",
  "body-parser fixed on a branch, tests pass.",
];

/** The kept demo briefings, newest first, those whose headline holds every word of `query`. */
export function demoBriefings(now: number, query = ""): BriefingMeta[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return HEADLINES.map((headline, i): BriefingMeta => {
    const to = now - i * DAY - 4 * HOUR;
    return {
      id: dayId(to),
      from: to - DAY,
      to,
      written: to + 10 * 60,
      headline,
      model: i % 3 === 2 ? "" : "Apple Intelligence",
      counts: { new: (i * 3) % 4, resolved: (i * 2) % 3, open: 12, news: 3 + (i % 4) },
    };
  }).filter((b) => words.every((w) => b.headline.toLowerCase().includes(w)));
}

/** One demo briefing in full, or null when no demo briefing has that id. */
export function demoBriefing(now: number, id: string): Briefing | null {
  const meta = demoBriefings(now).find((b) => b.id === id);
  if (!meta) return null;
  const rows = demoRows();
  const keyOf = (name: string) => rows.find((r) => r.name === name)?.key ?? "";
  const snapshot = demoSnapshot(now);
  return {
    ...meta,
    points: snapshot.summary?.points ?? [],
    sections: [
      {
        kind: "new",
        title: "New or more urgent",
        more: 0,
        items: [
          {
            text: "lodash 4.17.20",
            detail: "Command Injection in lodash · your code calls template",
            project: "storefront",
            level: "high",
            url: "",
            link: `package:${keyOf("lodash")}`,
          },
          {
            text: "Pull request code run with secrets",
            detail: "preview.yml",
            project: "insights",
            level: "high",
            url: "",
            link: `risk:${INSIGHTS}|risk|pipeline:prt`,
          },
        ],
      },
      {
        kind: "resolved",
        title: "Resolved",
        more: 0,
        items: [{ text: "micromatch 4.0.5", detail: "Updated to 4.0.8", project: "docs-site", level: "good", url: "", link: "" }],
      },
      {
        kind: "open",
        title: "Still open",
        more: rows.length - 3,
        items: [
          {
            text: "org.apache.logging.log4j:log4j-core 2.14.1",
            detail: "Exploited in attacks · open for 19 days",
            project: "ledger-service",
            level: "critical",
            url: "",
            link: `package:${keyOf("org.apache.logging.log4j:log4j-core")}`,
          },
          {
            text: "org.yaml:snakeyaml 1.33",
            detail: "Remote code execution through deserialization",
            project: "ledger-service",
            level: "high",
            url: "",
            link: `package:${keyOf("org.yaml:snakeyaml")}`,
          },
        ],
      },
      {
        kind: "news",
        title: "In the news",
        more: 1,
        items: snapshot.news.slice(0, 3).map((n) => ({
          text: n.title,
          detail: SOURCES.find(([s]) => n.sourceId === `rss:${s}`)?.[1] ?? "",
          project: "",
          level: "note",
          url: n.url,
          link: `news:${n.id}`,
        })),
      },
    ],
  };
}

// ---- answers to the other questions ----

/** When `query.name` was in a demo lockfile, in the versions the demo projects install. */
export function demoExposure(now: number, query: ExposureQuery): ExposureAnswer {
  const name = query.name.trim().toLowerCase();
  const hits = demoInventory().flatMap((inv) =>
    inv.packages
      .filter((p) => p.name.toLowerCase() === name && (!query.ecosystem || p.ecosystem === query.ecosystem))
      .map((p, i) => ({
        folderId: inv.folderId,
        ecosystem: p.ecosystem,
        name: p.name,
        version: p.version,
        lockfile: LOCKFILE[inv.folderId].path,
        from: now - (200 + i * 40) * DAY,
        until: 0,
        script: false,
      })),
  );
  const searched = [STOREFRONT, BILLING, LEDGER, DOCS].map((id, i) => ({
    folderId: id,
    commits: 1840 - i * 390,
    since: now - (900 - i * 120) * DAY,
    error: null,
  }));
  return { hits, searched };
}

/** How the demo would fix a package row or risk. */
export function demoFixPlan(target: string): FixPlan {
  const r = demoRows().find((x) => x.key === target);
  if (!r) return { title: "Fix this by hand", command: null, steps: ["Open the file named in the details and follow the advice."], tests: null, blocked: null };
  const tool = r.ecosystem === "npm" ? (r.folderId === BILLING ? "pnpm" : "npm") : r.ecosystem === "PyPI" ? "uv" : "gradle";
  const command =
    tool === "gradle"
      ? `./gradlew dependencies --write-locks # after setting ${r.name}:${r.fix}`
      : tool === "uv"
        ? `uv lock --upgrade-package ${r.name}==${r.fix}`
        : `${tool} ${tool === "npm" ? "install" : "add"} ${r.name}@${r.fix}`;
  return {
    title: `Update ${r.name} to ${r.fix}`,
    command,
    steps: [
      `Create a branch from ${r.folderId === INSIGHTS ? "main" : "the current branch"}`,
      `Run \`${command}\``,
      "Check that the lockfile no longer has the vulnerable version",
    ],
    tests: tool === "gradle" ? "./gradlew test" : tool === "uv" ? "uv run pytest" : `${tool} test`,
    blocked: null,
  };
}

/** The prompt a coding agent would get for a demo project. */
export function demoAgentPrompt(folderId: string, scope: "urgent" | "all"): AgentPrompt {
  const rows = demoRows().filter((r) => r.folderId === folderId && (scope === "all" || r.tier === "act" || r.severity === "critical" || r.severity === "high"));
  const lines = rows.map((r) => `- **${r.name} ${r.installs[0].version}**: ${r.advisories[0].summary}. Update to ${r.fix}.`);
  const text = [
    `# Fix the open findings in ${NAMES[folderId] ?? folderId}`,
    "",
    rows.length ? "Update these packages, run the tests, and commit each fix on its own:" : "Nothing open needs fixing.",
    "",
    ...lines,
  ].join("\n");
  return { text, packages: rows.length, risks: folderId === STOREFRONT ? 1 : 0 };
}

/** The models a demo summary could be written with. */
export const demoSummaryModels = (): SummaryModels => ({ appleProblem: null, ollamaRunning: true, ollama: ["llama3.2:3b", "qwen2.5:7b"] });

/** Repositories the demo GitHub account can read. */
export function demoRepos(now: number): RepoInfo[] {
  const iso = (daysAgo: number) => new Date((now - daysAgo * DAY) * 1000).toISOString();
  return [
    { repo: "acme/insights", private: true, defaultBranch: "main", description: "Reporting and analytics jobs", pushed: iso(0) },
    { repo: "acme/storefront", private: true, defaultBranch: "main", description: "The online shop", pushed: iso(1) },
    { repo: "acme/design-tokens", private: false, defaultBranch: "main", description: "Colours, type and spacing for every app", pushed: iso(9) },
  ];
}
