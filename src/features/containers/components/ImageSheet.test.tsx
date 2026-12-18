import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ImageRow } from "@/shared/api";
import { makeImage, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ImageSheet } from "./ImageSheet";

const scan = (o: Partial<NonNullable<ImageRow["scan"]>> = {}): ImageRow["scan"] => ({
  at: NOW - 60,
  running: false,
  error: null,
  critical: 2,
  high: 1,
  other: 4,
  fixable: 3,
  top: [{ id: "CVE-9", package: "openssl", installed: "3.0.1", fixed: "3.0.9", severity: "critical", title: "Buffer overflow" }],
  ...o,
});

describe("ImageSheet", () => {
  it("lists the worst system packages and whether a rebuild helps", () => {
    renderWithBoard(<ImageSheet row={makeImage({ scan: scan(), floating: true })} onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "node:16-alpine" })).toBeInTheDocument();
    expect(
      screen.getByText("Scanned 1 minute ago with Trivy on this computer. 3 of 7 are fixed in newer packages, so a newer base image or a rebuild helps."),
    ).toBeInTheDocument();
    expect(screen.getByText("CVE-9 · 3.0.1 · fixed in 3.0.9")).toBeInTheDocument();
    expect(screen.getByText("Showing the 1 most severe.")).toBeInTheDocument();
    expect(screen.getByText(/Use a version tag/)).toBeInTheDocument();
  });

  it("shows a scan error", () => {
    renderWithBoard(<ImageSheet row={makeImage({ scan: scan({ error: "trivy is not installed" }) })} onClose={() => {}} />);
    expect(screen.getByText("trivy is not installed")).toBeInTheDocument();
  });
});
