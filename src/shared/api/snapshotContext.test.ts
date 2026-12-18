import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useSnapshot } from "./snapshotContext";

describe("useSnapshot", () => {
  it("needs a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useSnapshot())).toThrow("useSnapshot needs a <SnapshotProvider> above it");
  });
});
