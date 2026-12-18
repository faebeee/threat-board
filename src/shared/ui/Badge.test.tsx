import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, NewBadge } from "./Badge";

describe("Badge", () => {
  it("colors by urgency, and is outlined without one", () => {
    render(
      <>
        <Badge band="act">Act now</Badge>
        <Badge>Plain</Badge>
      </>,
    );
    expect(screen.getByText("Act now")).toHaveAttribute("data-band", "act");
    expect(screen.getByText("Plain")).not.toHaveAttribute("data-band");
  });

  it("NewBadge marks what is new", () => {
    render(<NewBadge />);
    expect(screen.getByText("New")).toHaveClass("badge", "is-new");
  });
});
