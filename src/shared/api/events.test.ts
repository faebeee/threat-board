import { describe, expect, it, vi } from "vitest";
import { makeFixRun } from "@/test/fixtures";
import { emit, listenerCount } from "@/test/tauri";
import { onChanged, onFixRun, onProgress, unsubscribe } from "./events";

describe("events", () => {
  it("delivers the payload of each backend event", async () => {
    const changed = vi.fn();
    const progress = vi.fn();
    const fix = vi.fn();
    await Promise.all([onChanged(changed), onProgress(progress), onFixRun(fix)]);
    const run = makeFixRun();
    emit("changed");
    emit("progress", { message: "Checking shop" });
    emit("fix", run);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledWith("Checking shop");
    expect(fix).toHaveBeenCalledWith(run);
  });

  it("unsubscribes even before the subscription is ready", async () => {
    const subscription = onChanged(() => {});
    unsubscribe(subscription);
    await subscription;
    await Promise.resolve();
    expect(listenerCount("changed")).toBe(0);
  });
});
