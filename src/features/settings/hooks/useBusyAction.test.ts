import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBusyAction } from "./useBusyAction";

describe("useBusyAction", () => {
  it("is busy with one form while its job runs", async () => {
    const { result } = renderHook(() => useBusyAction<"source" | "token">());
    let finish: () => void = () => {};
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = result.current.run("source", () => new Promise<void>((resolve) => (finish = resolve)));
    });
    expect(result.current.busy).toBe("source");
    await act(async () => {
      finish();
      await done;
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("keeps the error next to the form that failed, until it runs again", async () => {
    const { result } = renderHook(() => useBusyAction<"source" | "token">());
    await act(() => result.current.run("token", () => Promise.reject(new Error("Not a valid token"))));
    expect(result.current.error).toEqual({ at: "token", text: "Not a valid token" });
    await act(() => result.current.run("token", () => Promise.resolve()));
    expect(result.current.error).toBeNull();
  });
});
