import { describe, expect, it } from "vitest";
import type { Inventory } from "@/shared/api";
import { MACHINE_ID } from "@/shared/lib/folders";
import { makeFolder, makePackage } from "@/test/fixtures";
import { BANDS, blend, buildGlobe, depthOf, detail, ease, FOCUS_CAP, monogram, pick, placeLabels, projectSpots, type GlobeInput } from "./globe";
import { angleBetween, FRONT } from "./sphere";

const shop = makeFolder({ packageCount: 40 });
const panel = makeFolder({ id: "/work/panel", name: "acme-panel", packageCount: 20 });
const lodash = makePackage({ name: "lodash", tier: "act", severity: "critical" });
const lodashPanel = makePackage({ folderId: panel.id, name: "lodash", tier: "act", severity: "high" });
const qs = makePackage({ name: "qs", severity: "moderate", direct: false });
const pkg = (name: string, o: Partial<Inventory["packages"][number]> = {}) => ({
  ecosystem: "npm",
  name,
  version: "1.0.0",
  direct: false,
  dev: false,
  imported: false,
  via: [],
  ...o,
});
const inventory: Inventory[] = [
  {
    folderId: shop.id,
    packages: [
      pkg("lodash", { version: lodash.installs[0].version, direct: true }),
      pkg("react", { direct: true }),
      pkg("qs", { version: qs.installs[0].version }),
      pkg("vitest", { dev: true }),
    ],
  },
  { folderId: panel.id, packages: [pkg("lodash", { version: lodash.installs[0].version }), pkg("vue", { direct: true })] },
];
const input = (o: Partial<GlobeInput> = {}): GlobeInput => ({
  projects: [shop, panel],
  packages: [lodash, lodashPanel, qs],
  inventory,
  lit: () => true,
  focus: null,
  ...o,
});

describe("project names and depths", () => {
  it("makes a two-letter emblem from a name", () => {
    expect(monogram("acme-web")).toBe("AW");
    expect(monogram("shop")).toBe("SH");
    expect(monogram("docs site v2")).toBe("DS");
    expect(monogram("—")).toBe("?");
  });

  it("puts imported and declared packages close, development-only ones at the edge", () => {
    expect(depthOf({ direct: true, dev: false, imported: false })).toBe("direct");
    expect(depthOf({ direct: false, dev: false, imported: true })).toBe("direct");
    expect(depthOf({ direct: false, dev: false, imported: false })).toBe("indirect");
    expect(depthOf({ direct: true, dev: true, imported: false })).toBe("dev");
  });

  it("places a few projects round the front, and many over the whole globe", () => {
    expect(projectSpots(1)).toEqual([FRONT]);
    const four = projectSpots(4);
    expect(four.every((p) => p.z > 0.5)).toBe(true);
    expect(projectSpots(12).some((p) => p.z < 0)).toBe(true);
  });
});

describe("buildGlobe", () => {
  it("gives every project a region and keeps its packages inside it, deeper ones farther out", () => {
    const g = buildGlobe(input());
    expect(g.focus).toBeNull();
    expect(g.projects.map((p) => p.monogram)).toEqual(["SH", "AP"]);
    expect(g.projects[0].findings).toBe("1 crit · 1 med");
    expect(g.dots).toHaveLength(6);
    for (const d of g.dots) {
      const p = g.projects.find((x) => x.id === d.folderId);
      const share = angleBetween(p!.at, d.at) / p!.cap;
      expect(share).toBeGreaterThanOrEqual(BANDS[d.depth][0] - 1e-6);
      expect(share).toBeLessThanOrEqual(BANDS[d.depth][1] + 1e-6);
    }
    expect(g.rings.map((r) => r.key)).toEqual([`${shop.id}:region`, `${panel.id}:region`]);
  });

  it("puts a finding on its package's dot, and a shared one between its projects", () => {
    const g = buildGlobe(input());
    const qsDot = g.dots.find((d) => d.name === "qs");
    const qsFinding = g.findings.find((f) => f.name === "qs");
    expect(qsFinding?.at).toEqual(qsDot?.at);
    const shared = g.findings.find((f) => f.name === "lodash");
    expect(shared).toMatchObject({ folderIds: [shop.id, panel.id], severity: "critical", act: true });
    const [a, b] = g.projects.map((p) => angleBetween(p.at, shared!.at));
    expect(Math.abs(a - b)).toBeLessThan(0.2);
  });

  it("focuses on one project: alone at the front, its packages round the whole globe, its depths ringed", () => {
    const g = buildGlobe(input({ focus: panel.id }));
    expect(g.focus).toBe(panel.id);
    expect(g.projects).toHaveLength(1);
    expect(g.projects[0]).toMatchObject({ at: FRONT, cap: FOCUS_CAP });
    expect(g.dots.every((d) => d.folderId === panel.id)).toBe(true);
    expect(g.findings.map((f) => f.name)).toEqual(["lodash"]);
    expect(g.rings.map((r) => r.label)).toEqual(["Direct", "Indirect", "Development only"]);
    // A project that is gone shows them all again.
    expect(buildGlobe(input({ focus: "gone" })).focus).toBeNull();
  });

  it("keeps a package's dot under the same key in both views, so it can move from one to the other", () => {
    const all = buildGlobe(input());
    const one = buildGlobe(input({ focus: shop.id }));
    const keys = new Set(all.dots.filter((d) => d.folderId === shop.id).map((d) => d.key));
    expect(one.dots.every((d) => keys.has(d.key))).toBe(true);
  });

  it("shows stand-ins for packages until they are loaded, within the budget, direct ones first", () => {
    const g = buildGlobe(input({ inventory: null, maxDots: 30 }));
    expect(g.dots.every((d) => d.name === "")).toBe(true);
    expect(g.dots.length).toBeLessThanOrEqual(30 + 12);
    const many: Inventory[] = [{ folderId: shop.id, packages: [pkg("a", { direct: true }), ...Array.from({ length: 200 }, (_, i) => pkg(`p${i}`))] }];
    const small = buildGlobe(input({ projects: [shop], inventory: many, packages: [], maxDots: 20 }));
    expect(small.dots).toHaveLength(20);
    expect(small.dots[0].name).toBe("a");
  });

  it("lights only what the filter lets through, and draws this computer as a machine", () => {
    const g = buildGlobe(input({ lit: (r) => r.tier === "act", projects: [shop, { id: MACHINE_ID, name: "This computer", packageCount: 5 }] }));
    expect(g.findings.map((f) => f.name)).toEqual(["lodash"]);
    expect(g.projects[1].machine).toBe(true);
  });
});

describe("blend", () => {
  const a = [
    { k: "stay", at: FRONT },
    { k: "leave", at: FRONT },
  ];
  const b = [
    { k: "stay", at: { x: 1, y: 0, z: 0 } },
    { k: "come", at: FRONT },
  ];

  it("moves what stays, fades out what leaves and fades in what arrives", () => {
    const mid = blend(a, b, (x) => x.k, 0.5);
    const by = (k: string) => mid.find((p) => p.item.k === k);
    expect(by("stay")?.at.x).toBeCloseTo(Math.SQRT1_2);
    expect(by("leave")?.alpha).toBe(0.5);
    expect(by("come")?.alpha).toBe(0.5);
    expect(blend(a, b, (x) => x.k, 1).map((p) => p.item.k)).toEqual(["stay", "come"]);
  });

  it("eases in and out", () => {
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(ease(0.1)).toBeLessThan(0.1);
  });
});

describe("detail", () => {
  it("names more the closer you look", () => {
    expect(detail(1, false, 6)).toMatchObject({ projectMeta: false, findingLabels: "serious", dotLabels: "none", versions: false });
    expect(detail(2, false, 6)).toMatchObject({ projectMeta: true, findingLabels: "all", dotLabels: "none" });
    expect(detail(4, false, 6).dotLabels).toBe("direct");
    expect(detail(7, false, 6).dotLabels).toBe("all");
    expect(detail(10, false, 6).versions).toBe(true);
    expect(detail(1, false, 3).projectMeta).toBe(true);
  });

  it("shows detail sooner when focused on one project, and grows dots with the zoom", () => {
    expect(detail(2, true, 1).dotLabels).toBe("direct");
    expect(detail(8, false, 2).dotRadius).toBeGreaterThan(detail(1, false, 2).dotRadius);
  });
});

describe("placeLabels", () => {
  it("keeps the most important labels that fit, without overlaps or leaving the stage", () => {
    const boxes = [
      { id: "low", x: 10, y: 10, w: 50, h: 12, priority: 1 },
      { id: "high", x: 30, y: 12, w: 50, h: 12, priority: 5 },
      { id: "apart", x: 200, y: 200, w: 40, h: 12, priority: 1 },
      { id: "outside", x: 390, y: 10, w: 40, h: 12, priority: 9 },
    ];
    expect(placeLabels(boxes, 400, 300).map((b) => b.id)).toEqual(["high", "apart"]);
    expect(placeLabels(boxes, 400, 300, 1).map((b) => b.id)).toEqual(["high"]);
  });

  it("moves a label to another place it offers when its own is taken", () => {
    const boxes = [
      { id: "first", x: 10, y: 10, w: 50, h: 12, priority: 5 },
      { id: "second", x: 20, y: 10, w: 50, h: 12, priority: 1, alts: [{ y: 40 }] },
    ];
    expect(placeLabels(boxes, 400, 300).map((b) => [b.id, b.y])).toEqual([
      ["first", 10],
      ["second", 40],
    ]);
  });
});

describe("pick", () => {
  it("picks the closest within reach, findings before projects before packages", () => {
    const targets = [
      { id: "dot:a", x: 100, y: 100, r: 6 },
      { id: "project:p", x: 104, y: 100, r: 20 },
      { id: "finding:f", x: 108, y: 100, r: 10 },
    ];
    expect(pick(targets, 101, 100)?.id).toBe("finding:f");
    expect(pick(targets.slice(0, 2), 101, 100)?.id).toBe("project:p");
    expect(pick(targets, 300, 300)).toBeNull();
  });
});
