import { describe, expect, it } from "vitest";
import { isSerious, RATED_SEVERITIES, SEVERITY_LABEL, SEVERITY_SHORT } from "./severity";

describe("severity", () => {
  it("calls moderate Medium, as the design does", () => {
    expect(SEVERITY_LABEL.moderate).toBe("Medium");
    expect(SEVERITY_SHORT.moderate).toBe("MED");
  });

  it("rates four severities, most severe first", () => {
    expect(RATED_SEVERITIES).toEqual(["critical", "high", "moderate", "low"]);
  });

  it("counts critical and high as serious", () => {
    expect(["critical", "high", "moderate", "low", "unknown"].filter(isSerious)).toEqual(["critical", "high"]);
  });
});
