import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeService } from "@/test/fixtures";
import { ServiceRow } from "./ServiceRow";

describe("ServiceRow", () => {
  it("shows the status page, the state, a note and what can be done", () => {
    render(
      <ul>
        <ServiceRow service={makeService({ status: "major", summary: "Partial System Outage" })} note="shop">
          <button>Remove</button>
        </ServiceRow>
      </ul>,
    );
    expect(screen.getByRole("link", { name: "www.githubstatus.com" })).toBeInTheDocument();
    expect(screen.getByText("Partial System Outage")).toHaveClass("error-text");
    expect(screen.getByRole("listitem")).toHaveTextContent("shop");
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  });
});
