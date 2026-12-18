import { describe, expect, it } from "vitest";
import { decision, type TriageReason } from "./triage";

const REASONS: TriageReason[] = [{ label: "Wrong match", status: "wrong_match", reviewDays: 0 }];

describe("decision", () => {
  it("carries the status of the chosen reason and the review period", () => {
    expect(decision(REASONS, "Wrong match", 30)).toEqual({ reason: "Wrong match", status: "wrong_match", reviewDays: 30 });
  });

  it("falls back to other for a reason it does not know", () => {
    expect(decision(REASONS, "Something", 0).status).toBe("other");
  });
});
