import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeFolder } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { CoverageBanner } from "./CoverageBanner";

describe("CoverageBanner", () => {
  it("names each gap", () => {
    renderWithBoard(
      <CoverageBanner
        folder={makeFolder({
          error: "The folder could not be read",
          uncovered: ["pom.xml"],
          lockfiles: [{ path: "yarn.lock", ecosystem: "npm", packageCount: 0, warning: "Not readable" }],
        })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("The folder could not be read. Showing the last successful scan.");
    expect(screen.getByText("2 gaps in coverage")).toBeInTheDocument();
    expect(screen.getByText(/has no supported lockfile/)).toBeInTheDocument();
  });

  it("stays away when all is covered", () => {
    const { container } = renderWithBoard(<CoverageBanner folder={makeFolder()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
