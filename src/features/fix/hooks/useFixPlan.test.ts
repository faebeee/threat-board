import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type FixPlan } from "@/shared/api";
import { useFixPlan } from "./useFixPlan";

const plan: FixPlan = { title: "Update", command: "npm install lodash@4.17.21", steps: [], tests: null, blocked: null };

describe("useFixPlan", () => {
  it("loads the plan for a target", async () => {
    const fixPlan = vi.spyOn(api, "fixPlan").mockResolvedValue(plan);
    const { result } = renderHook(() => useFixPlan("row"));
    expect(result.current).toMatchObject({ plan: null, error: "" });
    await waitFor(() => expect(result.current.plan).toBe(plan));
    expect(fixPlan).toHaveBeenCalledWith("row");
  });

  it("returns why the plan could not be made", async () => {
    vi.spyOn(api, "fixPlan").mockRejectedValue("Not a git repository");
    const { result } = renderHook(() => useFixPlan("row"));
    await waitFor(() => expect(result.current.error).toBe("Not a git repository"));
  });

  it("drops the old plan while the plan for a new target loads", async () => {
    const other: FixPlan = { ...plan, command: "pip install django==4.2" };
    let resolveOther: (p: FixPlan) => void = () => {};
    vi.spyOn(api, "fixPlan")
      .mockResolvedValueOnce(plan)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOther = resolve)));
    const { result, rerender } = renderHook(({ target }) => useFixPlan(target), { initialProps: { target: "a" } });
    await waitFor(() => expect(result.current.plan).toBe(plan));
    rerender({ target: "b" });
    expect(result.current.plan).toBeNull();
    resolveOther(other);
    await waitFor(() => expect(result.current.plan).toBe(other));
  });
});
