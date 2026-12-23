import { describe, expect, it } from "vitest";
import { makeEndpoint, makeService } from "@/test/fixtures";
import { ORBIT, satelliteAt, satelliteKey, satellitesOf } from "./satellites";

const stage = { cx: 400, cy: 250, radius: 200 };

describe("satellitesOf", () => {
  it("keeps the order, so each stays in place when its state changes", () => {
    const services = [makeService(), makeService({ id: "npm", name: "npm", status: "major", summary: "Partial System Outage" })];
    expect(satellitesOf([makeEndpoint({ status: "down", error: "timed out", since: Date.now() / 1000 - 7200 })], services)).toEqual([
      { kind: "endpoint", id: "https://shop.example/", name: "shop.example", folderIds: ["/work/shop"], state: "error", text: "Down for 2 hours: timed out" },
      { kind: "service", id: "github", name: "GitHub", folderIds: [], state: "ok", text: "All Systems Operational" },
      { kind: "service", id: "npm", name: "npm", folderIds: [], state: "error", text: "Partial System Outage" },
    ]);
  });
});

describe("satelliteKey", () => {
  it("tells an endpoint from a service", () => {
    expect(satelliteKey({ kind: "endpoint", id: "https://a.example/" })).toBe("endpoint:https://a.example/");
  });
});

describe("satelliteAt", () => {
  it("stands them outside the globe on the left, top to bottom, however the globe is turned", () => {
    const spots = [0, 1, 2, 3].map((i) => satelliteAt(i, 4, { yaw: 0, pitch: 0, zoom: 1 }, stage));
    for (const p of spots) expect(Math.hypot(p.x - 400, p.y - 250)).toBeCloseTo(200 * ORBIT);
    expect(spots.map((p) => p.y)).toEqual(spots.map((p) => p.y).sort((a, b) => a - b));
    expect(satelliteAt(2, 4, { yaw: 2, pitch: 1, zoom: 1 }, stage)).toEqual(spots[2]);
  });

  it("keeps many of them clear of the callout cards on the right", () => {
    for (let i = 0; i < 17; i++) expect(satelliteAt(i, 17, { yaw: 0, pitch: 0, zoom: 1 }, stage).x).toBeLessThan(400);
  });

  it("moves out with the zoom", () => {
    expect(satelliteAt(0, 1, { yaw: 0, pitch: 0, zoom: 2 }, stage).x - 400).toBeCloseTo(2 * (satelliteAt(0, 1, { yaw: 0, pitch: 0, zoom: 1 }, stage).x - 400));
  });
});
