import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CountUp } from "./CountUp";

describe("CountUp", () => {
  it("shows the value, and reaches a new value after it changes", async () => {
    const { rerender } = render(
      <span data-testid="n">
        <CountUp value={1200} />
      </span>,
    );
    expect(screen.getByTestId("n")).toHaveTextContent("1,200");
    rerender(
      <span data-testid="n">
        <CountUp value={5} />
      </span>,
    );
    expect(await screen.findByText("5", {}, { timeout: 2000 })).toBeInTheDocument();
  });
});
