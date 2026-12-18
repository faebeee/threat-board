import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("shows a title and an explanation", () => {
    const { container } = render(
      <EmptyState>
        <EmptyState.Title>Nothing found</EmptyState.Title>
        <EmptyState.Text>Clear the search.</EmptyState.Text>
      </EmptyState>,
    );
    expect(screen.getByText("Nothing found").tagName).toBe("STRONG");
    expect(screen.getByText("Clear the search.")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("adds a check when nothing found is good news", () => {
    const { container } = render(
      <EmptyState allClear>
        <EmptyState.Title>No known vulnerabilities</EmptyState.Title>
      </EmptyState>,
    );
    expect(container.querySelector(".empty-state svg")).not.toBeNull();
  });
});
