import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAdvisory, makeFinding, makeFolder, makeNews, makePackage, makeSnapshot, makeSource, NOW } from "@/test/fixtures";
import { SOFTWARE_ID } from "@/shared/lib/folders";
import { buildIntel, filterIntel, otherSources, type IntelItem } from "./intel";

describe("buildIntel", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  const shop = makeFolder();
  const lodash = makePackage({ tier: "used", severity: "high" });

  it("ranks an advisory that affects an installed version for today", () => {
    const [item] = buildIntel(makeSnapshot({ advisories: [makeAdvisory()], packages: [lodash] }), null);
    expect(item).toMatchObject({ band: "today", relevant: true, tag: "in lockfile · lodash 4.17.15", rows: [lodash] });
    expect(item.note).toBe("Your code imports it. Update to 4.17.21 or later.");
    expect(item.evidence.map((e) => e.kind)).toEqual(["ok", "ok", "ok"]);
  });

  it("asks for action on malware, and says to remove it", () => {
    const bad = makePackage({ malware: true, tier: "act", fix: null });
    const [item] = buildIntel(makeSnapshot({ advisories: [makeAdvisory({ kind: "malware" })], packages: [bad] }), null);
    expect(item.band).toBe("act");
    expect(item.note).toBe("Remove lodash: it is a malicious package.");
  });

  it("lowers the band when only development dependencies are affected", () => {
    const dev = makePackage({ tier: "dev", dev: true });
    expect(buildIntel(makeSnapshot({ advisories: [makeAdvisory()], packages: [dev] }), null)[0].band).toBe("week");
  });

  it("keeps an installed but unaffected package relevant, without urgency", () => {
    const [item] = buildIntel(makeSnapshot({ advisories: [makeAdvisory({ status: "installed" })] }), null);
    expect(item).toMatchObject({ band: "fyi", relevant: true, tag: "installed · not affected" });
  });

  it("puts a malicious version that was installed earlier first", () => {
    const advisory = makeAdvisory({ kind: "malware", status: "past", packages: ["evil"] });
    const [item] = buildIntel(makeSnapshot({ advisories: [advisory] }), null);
    expect(item).toMatchObject({ band: "act", relevant: true, tag: "was installed earlier" });
    expect(item.note).toBe("A malicious version of evil was in a lockfile of shop earlier. See Past exposure under Other risks.");
  });

  it("judges a project on its own", () => {
    const other = makeFolder({ id: "/work/other", name: "other" });
    const snapshot = makeSnapshot({ folders: [shop, other], advisories: [makeAdvisory()], packages: [lodash] });
    expect(buildIntel(snapshot, other)[0]).toMatchObject({ band: "fyi", relevant: false });
    expect(buildIntel(snapshot, shop)[0].band).toBe("today");
  });

  it("merges reports of one event, led by the one about the user's code", () => {
    const snapshot = makeSnapshot({
      sources: [makeSource({ id: "a", name: "A" }), makeSource({ id: "b", name: "B" })],
      packages: [lodash],
      news: [
        makeNews({ id: "1", sourceId: "a", group: "g", published: NOW - 100, title: "Lodash flaw" }),
        makeNews({ id: "2", sourceId: "b", group: "g", published: NOW - 50, title: "Lodash flaw, more", cves: ["CVE-2021-23337"] }),
      ],
      advisories: [makeAdvisory()],
    });
    const items = buildIntel(snapshot, null);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("adv:GHSA-35jh-r3h4-6jhm");
    expect(items[0].related.map((r) => r.id)).toEqual(["news:2", "news:1"]);
    expect(items[0].published).toBe(NOW - 50);
    expect(otherSources(items[0])).toBe(2);
  });

  it("ranks news that names a finding, and lets old mentions fade", () => {
    const finding = makePackage({ advisories: [makeFinding({ cve: "CVE-1" })], tier: "act" });
    const snapshot = makeSnapshot({
      packages: [finding],
      news: [
        makeNews({ id: "hot", mentions: [{ label: "CVE-1", finding: true, folders: [shop.id] }] }),
        makeNews({ id: "old", published: NOW - 30 * 86400, mentions: [{ label: "lodash", finding: false, folders: [shop.id] }] }),
      ],
    });
    const byId = Object.fromEntries(buildIntel(snapshot, null).map((i) => [i.id, i]));
    expect(byId["news:hot"].band).toBe("act");
    expect(byId["news:old"]).toMatchObject({ band: "fyi", relevant: true });
  });

  it("ranks news and exploited flaws about the software you use", () => {
    const you = [SOFTWARE_ID];
    const snapshot = makeSnapshot({
      news: [
        makeNews({ id: "named", cves: [], mentions: [{ label: "1Password", finding: false, folders: you, product: true }] }),
        makeNews({ id: "hit", cves: ["CVE-9"], mentions: [{ label: "Docker Desktop", finding: true, folders: you, product: true }] }),
      ],
      advisories: [
        makeAdvisory({ id: "uses", cve: "CVE-7", packages: [], exploited: true, status: "uses", folders: you, products: ["Grafana"] }),
        makeAdvisory({ id: "affected", cve: "CVE-8", packages: [], exploited: true, status: "affected", folders: you, products: ["Grafana"] }),
      ],
    });
    const byId = Object.fromEntries(buildIntel(snapshot, null).map((i) => [i.id, i]));
    expect(byId["news:named"]).toMatchObject({ band: "week", relevant: true, tag: "you use 1Password" });
    expect(byId["news:hit"]).toMatchObject({ band: "today", tag: "you use Docker Desktop" });
    expect(byId["adv:uses"]).toMatchObject({ band: "today", relevant: true, tag: "you use Grafana" });
    expect(byId["adv:affected"]).toMatchObject({ band: "act", tag: "you use Grafana · affected version" });
  });

  it("sorts by urgency, then by date", () => {
    const snapshot = makeSnapshot({
      packages: [lodash],
      advisories: [makeAdvisory({ id: "fyi", cve: null, status: "none", packages: [] }), makeAdvisory()],
    });
    expect(buildIntel(snapshot, null).map((i) => i.band)).toEqual(["today", "fyi"]);
  });
});

describe("filterIntel", () => {
  const item = (o: Partial<IntelItem>): IntelItem => ({
    id: "x",
    kind: "news",
    title: "",
    summary: "",
    url: "",
    source: "",
    published: 0,
    cves: [],
    severity: null,
    exploited: false,
    band: "fyi",
    relevant: false,
    tag: "",
    note: "",
    evidence: [],
    rows: [],
    folders: [],
    related: [],
    ...o,
  });
  const mine = item({ id: "a", title: "Next.js bypass", relevant: true });
  const other = item({ id: "b", title: "Router flaw", related: [{ id: "c", source: "s", title: "Also about Next.js", url: "", published: 0 }] });

  it("keeps relevant reports, or all", () => {
    expect(filterIntel([mine, other], true, "")).toEqual([mine]);
    expect(filterIntel([mine, other], false, "")).toEqual([mine, other]);
  });

  it("searches related reports too", () => {
    expect(filterIntel([mine, other], false, "next.js")).toEqual([mine, other]);
  });
});
