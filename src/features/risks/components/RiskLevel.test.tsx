import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RiskLevel } from "./RiskLevel";

describe("RiskLevel", () => {
  it("shows a short chip in tables and a long one in sheets", () => {
    render(
      <>
        <RiskLevel severity="high" />
        <RiskLevel severity="moderate" long />
      </>,
    );
    expect(screen.getByText("HIGH")).toHaveAttribute("data-level", "high");
    expect(screen.getByText("Medium")).toHaveAttribute("data-level", "moderate");
  });

  it("outlines notes like unrated findings", () => {
    render(
      <>
        <RiskLevel severity="note" />
        <RiskLevel severity="note" long />
      </>,
    );
    expect(screen.getByText("NOTE")).toHaveAttribute("data-level", "unknown");
    expect(screen.getByText("Note")).toHaveAttribute("data-level", "unknown");
  });
});
