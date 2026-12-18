import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LiveIndicator } from "./LiveIndicator";

describe("LiveIndicator", () => {
  it.each([
    ["ok", "LIVE", "Monitoring"],
    ["busy", "CHECKING", "Monitoring"],
    ["degraded", "DEGRADED", "Some sources could not be read"],
  ] as const)("shows %s as %s", (state, text, title) => {
    render(<LiveIndicator state={state} />);
    const mark = screen.getByText(text);
    expect(mark).toHaveAttribute("data-state", state);
    expect(mark).toHaveAttribute("title", title);
  });
});
