import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeService, NOW } from "@/test/fixtures";
import { affectedParts, byStatus, currentStatus, describeService, servicesHealth } from "./services";

const jira = makeService({ id: "jira", name: "Jira" });
const minor = makeService({ status: "minor", summary: "Partially Degraded Service" });
const down = makeService({ id: "npm", name: "npm", status: "critical", summary: "Major Service Outage" });
const unread = makeService({ id: "x", name: "Acme", error: "timed out", reached: NOW - 7200 });

beforeEach(() => void vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

describe("describeService", () => {
  it("uses the page's own words, with a dot for how bad it is", () => {
    expect(describeService(jira)).toEqual({ state: "ok", text: "All Systems Operational" });
    expect(describeService(minor)).toEqual({ state: "warn", text: "Partially Degraded Service" });
    expect(describeService(down).state).toBe("error");
    expect(describeService(makeService({ status: "maintenance", summary: "" }))).toEqual({ state: "warn", text: "Has a problem" });
    expect(describeService(makeService({ status: "unknown", summary: "" }))).toEqual({ state: "off", text: "Status unknown" });
  });

  it("does not claim a service works when its page can't be read", () => {
    expect(currentStatus(unread)).toBe("unknown");
    expect(describeService(unread)).toEqual({ state: "off", text: "Status unknown: timed out. Last read 2 hours ago" });
  });
});

describe("byStatus", () => {
  it("puts the worst first", () => {
    expect(byStatus([jira, unread, minor, down]).map((s) => s.name)).toEqual(["npm", "GitHub", "Acme", "Jira"]);
  });
});

describe("affectedParts", () => {
  it("names a few parts and counts the rest", () => {
    expect(affectedParts(makeService({ affected: ["A", "B"] }))).toBe("A, B");
    expect(affectedParts(makeService({ affected: ["A", "B", "C", "D", "E"] }))).toBe("A, B, C and 2 more");
    expect(affectedParts(jira)).toBe("");
  });
});

describe("servicesHealth", () => {
  it("sums up all services", () => {
    expect(servicesHealth([])).toBeNull();
    expect(servicesHealth([jira])).toEqual({ state: "ok", text: "1 service operational" });
    expect(servicesHealth([jira, unread])).toEqual({ state: "off", text: "1 of 2 services unknown" });
    expect(servicesHealth([jira, unread, minor])).toEqual({ state: "warn", text: "GitHub: Partially Degraded Service" });
    expect(servicesHealth([minor, down, jira])).toEqual({ state: "error", text: "npm and 1 more have problems" });
  });
});
