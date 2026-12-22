import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { invokeMock } from "@/test/tauri";
import { api } from "./client";
import { DEMO_REFUSAL, demoInvoke, isDemo, onDemoChange, setDemo, useDemo } from "./demo";
import { DEMO_FOLDER_IDS } from "./demoData";

describe("demo mode", () => {
  it("is off until turned on, and is remembered", () => {
    expect(isDemo()).toBe(false);
    setDemo(true);
    expect(isDemo()).toBe(true);
    expect(localStorage.getItem("demo")).toBe("on");
    setDemo(false);
    expect(isDemo()).toBe(false);
    expect(localStorage.getItem("demo")).toBeNull();
  });

  it("tells listeners when it changes, until they stop listening", () => {
    const handler = vi.fn();
    const off = onDemoChange(handler);
    setDemo(true);
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    setDemo(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("renders components again when it changes", () => {
    const { result } = renderHook(() => useDemo());
    expect(result.current).toBe(false);
    act(() => setDemo(true));
    expect(result.current).toBe(true);
  });

  it("answers the api from the demo data instead of the backend", async () => {
    setDemo(true);
    const snapshot = await api.snapshot();
    expect(snapshot.folders.map((f) => f.id)).toEqual([...DEMO_FOLDER_IDS]);
    expect(await api.inventory()).toHaveLength(DEMO_FOLDER_IDS.length);
    expect(invokeMock).not.toHaveBeenCalled();
    setDemo(false);
    await api.snapshot();
    expect(invokeMock).toHaveBeenCalledWith("snapshot");
  });
});

describe("demoInvoke", () => {
  it("answers every command that reads", async () => {
    const query = { name: "lodash", ecosystem: "", versions: "", from: null, to: null };
    const [briefings] = await Promise.all([demoInvoke<{ id: string }[]>("briefings", { query: "" })]);
    const answers = await Promise.all([
      demoInvoke("threat_history"),
      demoInvoke("trends"),
      demoInvoke("briefing", { id: briefings[0].id }),
      demoInvoke("exposure", { query }),
      demoInvoke("fix_plan", { target: "x" }),
      demoInvoke("agent_prompt", { folderId: DEMO_FOLDER_IDS[0], scope: "all" }),
      demoInvoke("summary_models"),
      demoInvoke("github_repos"),
    ]);
    expect(answers.every((a) => a !== undefined && a !== null)).toBe(true);
  });

  it("does nothing for a check or marking the board seen, and refuses every change", async () => {
    await expect(demoInvoke("refresh")).resolves.toBeUndefined();
    await expect(demoInvoke("mark_seen")).resolves.toBeUndefined();
    await expect(demoInvoke("remove_folder", { id: DEMO_FOLDER_IDS[0] })).rejects.toBe(DEMO_REFUSAL);
    await expect(demoInvoke("set_settings", {})).rejects.toBe(DEMO_REFUSAL);
  });
});
