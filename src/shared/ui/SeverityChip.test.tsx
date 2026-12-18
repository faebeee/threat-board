import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SeverityChip } from "./SeverityChip";

it("SeverityChip colors by level", () => {
  render(<SeverityChip level="critical">CRIT 9.8</SeverityChip>);
  expect(screen.getByText("CRIT 9.8")).toHaveAttribute("data-level", "critical");
  expect(screen.getByText("CRIT 9.8")).toHaveClass("sev");
});
