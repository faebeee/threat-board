import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ThreatCard } from "./ThreatCard";

it("ThreatCard shows the level and why, colored by the level", () => {
  render(<ThreatCard threat={{ level: "severe", label: "SEVERE", why: "lodash: exploited in attacks, used directly" }} />);
  const card = screen.getByRole("status");
  expect(card).toHaveAttribute("data-level", "severe");
  expect(card).toHaveTextContent("Threat levelSEVERElodash: exploited in attacks, used directly");
});
