import { describe, expect, it } from "vitest";
// The backend's command list: the frontend must only call commands that exist.
// eslint-disable-next-line no-restricted-imports -- reads the Rust source as text, outside src/
import libRs from "../../../src-tauri/src/lib.rs?raw";
import { invokeMock } from "@/test/tauri";
import { api } from "./client";
import { makeSettings } from "@/test/fixtures";

const registered = new Set(
  /generate_handler!\[([^\]]*)\]/
    .exec(libRs)?.[1]
    .split(",")
    .map((name) => name.trim().split("::").pop())
    .filter(Boolean),
);

/** Calls every api function once with sample arguments. */
async function callAll() {
  await api.snapshot();
  await api.refresh();
  await api.addFolder("/work/shop");
  await api.addRepo("acme/shop", null);
  await api.githubUseGh();
  await api.githubSetToken("t");
  await api.githubDevice();
  await api.githubCancelDevice();
  await api.githubDisconnect();
  await api.githubRepos();
  await api.updateProject("f", { name: "", importance: "normal", checks: { codeScan: null, secretHistory: null, repoSettings: null, packageHealth: null } });
  await api.removeFolder("f");
  await api.dismiss("row", ["A"], { reason: "Accepted risk", status: "accepted", reviewDays: 90 });
  await api.restore("row", ["A"]);
  await api.exposure({ name: "lodash", ecosystem: "", versions: "", from: null, to: null });
  await api.exportReport("f", "openvex", "/tmp/x.json");
  await api.addSource("example.com");
  await api.removeSource("s");
  await api.toggleSource("s", false);
  await api.setXToken("t");
  await api.setSettings(makeSettings());
  await api.reveal("f", "a.ts");
  await api.markSeen();
  await api.scanImage("node:16");
  await api.summaryModels();
  await api.writeSummary();
  await api.briefings("lodash");
  await api.briefing("2026-12-18");
  await api.inventory();
  await api.trends();
  await api.threatHistory();
  await api.saveWeeklyReport("/tmp/report.md");
  await api.fixPlan("row");
  await api.startFix("row", true);
  await api.stopFix("run");
  await api.agentPrompt("f", "urgent");
  await api.trackSoftware({ folderId: "f", catalog: "1password", name: "", names: [], version: "" });
  await api.updateSoftware("f", "1password", "8.10.30");
  await api.untrackSoftware("f", "1password");
  await api.connectSoftware("1password", ["f"]);
  await api.ignoreSoftware("docker");
  await api.addService("GitHub", null);
  await api.setServiceProjects("s", ["f"]);
  await api.removeService("s");
  await api.addEndpoint({ url: "shop.example", folderId: "f", name: "", expectStatus: 0, expectText: "", own: true });
  await api.removeEndpoint("e");
}

describe("api", () => {
  it("calls only commands the backend registers", async () => {
    await callAll();
    const used = invokeMock.mock.calls.map(([command]) => command);
    expect(used).toHaveLength(Object.keys(api).length);
    expect(used.filter((c) => !registered.has(c))).toEqual([]);
  });

  it("passes arguments with the names the Rust handlers expect", async () => {
    await api.restore("row", ["A"]);
    await api.exportReport("f", "cyclonedx", "/tmp/x.json");
    await api.startFix("row", false);
    await api.addRepo("acme/shop", "main");
    await api.reveal("github:acme/shop", "src/a.ts", 12);
    expect(invokeMock).toHaveBeenCalledWith("set_dismissed", { rowKey: "row", advisories: ["A"], decision: { reason: null } });
    expect(invokeMock).toHaveBeenCalledWith("export_report", { folderId: "f", format: "cyclonedx", path: "/tmp/x.json" });
    expect(invokeMock).toHaveBeenCalledWith("start_fix", { target: "row", tests: false });
    expect(invokeMock).toHaveBeenCalledWith("add_repo", { repo: "acme/shop", branch: "main" });
    expect(invokeMock).toHaveBeenCalledWith("reveal", { folderId: "github:acme/shop", path: "src/a.ts", line: 12 });
  });
});
