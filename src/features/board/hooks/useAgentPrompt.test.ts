import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type Snapshot } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { useAgentPrompt } from "./useAgentPrompt";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(SnapshotProvider, { snapshot, children });
const prompt = { text: "# Fix the security findings in shop", packages: 1, risks: 0 };

describe("useAgentPrompt", () => {
  it("loads the prompt for the project and scope, and again when the board changes", async () => {
    const load = vi.spyOn(api, "agentPrompt").mockResolvedValue(prompt);
    const { result, rerender } = renderHook(({ scope }) => useAgentPrompt("f", scope), { wrapper, initialProps: { scope: "urgent" as const } });
    expect(result.current).toEqual({ prompt: null, error: null });
    await waitFor(() => expect(result.current.prompt).toEqual(prompt));
    expect(load).toHaveBeenLastCalledWith("f", "urgent");
    snapshot = makeSnapshot({ lastCheck: NOW });
    rerender({ scope: "urgent" });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("says why the prompt could not be written", async () => {
    vi.spyOn(api, "agentPrompt").mockRejectedValue("This project is no longer monitored");
    const { result } = renderHook(() => useAgentPrompt("gone", "all"), { wrapper });
    await waitFor(() => expect(result.current.error).toBe("This project is no longer monitored"));
  });
});
