import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEndpoint, NOW } from "@/test/fixtures";
import { byState, certificateDays, describeCertificate, describeEndpoint, endpointsHealth } from "./endpoints";

const up = makeEndpoint();
const down = makeEndpoint({ id: "d", name: "api", status: "down", since: NOW - 7200, error: "answered with status 503" });
const ending = makeEndpoint({ id: "c", name: "docs", certExpires: NOW + 5 * 86_400 });
const fresh = makeEndpoint({ id: "n", name: "new", status: "", latency: 0, certExpires: 0 });

beforeEach(() => void vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

describe("describeEndpoint", () => {
  it("says how each address is doing", () => {
    expect(describeEndpoint(up)).toEqual({ state: "ok", text: "Up · 120 ms" });
    expect(describeEndpoint(down)).toEqual({ state: "error", text: "Down for 2 hours: answered with status 503" });
    expect(describeEndpoint(ending)).toEqual({ state: "warn", text: "Up, but its certificate ends in 5 days" });
    expect(describeEndpoint(makeEndpoint({ certExpires: NOW - 10 })).text).toBe("Up, but its certificate has expired");
    expect(describeEndpoint(makeEndpoint({ error: "timed out" })).state).toBe("warn");
    expect(describeEndpoint(fresh)).toEqual({ state: "off", text: "Not checked yet" });
  });
});

describe("certificates", () => {
  it("counts the days left", () => {
    expect(certificateDays(ending, NOW)).toBe(5);
    expect(certificateDays(fresh, NOW)).toBeNull();
    expect(describeCertificate(fresh)).toBe("");
    expect(describeCertificate(up)).toMatch(/^Certificate valid until /);
  });
});

describe("byState", () => {
  it("puts the worst first", () => {
    expect(byState([up, fresh, ending, down]).map((e) => e.name)).toEqual(["api", "docs", "new", "shop.example"]);
  });
});

describe("endpointsHealth", () => {
  it("sums up all addresses", () => {
    expect(endpointsHealth([])).toBeNull();
    expect(endpointsHealth([up])).toEqual({ state: "ok", text: "1 endpoint up" });
    expect(endpointsHealth([up, down, ending])).toEqual({ state: "error", text: "api is down" });
    expect(endpointsHealth([down, { ...down, id: "e" }, up])).toEqual({ state: "error", text: "2 of 3 endpoints down" });
    expect(endpointsHealth([up, ending])).toEqual({ state: "warn", text: "docs needs a look" });
    expect(endpointsHealth([fresh, ending, up])).toEqual({ state: "warn", text: "2 endpoints need a look" });
    expect(endpointsHealth([fresh, up])).toEqual({ state: "off", text: "1 endpoint not checked yet" });
  });
});
