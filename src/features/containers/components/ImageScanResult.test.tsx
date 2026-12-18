import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type ImageRow } from "@/shared/api";
import { makeImage, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ImageScanResult } from "./ImageScanResult";

const scan = (o: Partial<NonNullable<ImageRow["scan"]>> = {}): ImageRow["scan"] => ({
  at: NOW - 60,
  running: false,
  error: null,
  critical: 2,
  high: 1,
  other: 4,
  fixable: 3,
  top: [],
  ...o,
});

describe("ImageScanResult", () => {
  it("offers a scan when Trivy is installed, and says not scanned otherwise", async () => {
    const scanImage = vi.spyOn(api, "scanImage").mockResolvedValue();
    const { user, unmount } = renderWithBoard(<ImageScanResult row={makeImage()} canScan />);
    await user.click(screen.getByRole("button", { name: "Scan image" }));
    expect(scanImage).toHaveBeenCalledWith("node:16-alpine");
    unmount();
    renderWithBoard(<ImageScanResult row={makeImage()} canScan={false} />);
    expect(screen.getByText("Not scanned")).toBeInTheDocument();
  });

  it("counts what the scan found and scans again", () => {
    renderWithBoard(<ImageScanResult row={makeImage({ scan: scan() })} canScan />);
    expect(screen.getByText("2 CRIT")).toHaveAttribute("data-level", "critical");
    expect(screen.getByText("1 HIGH")).toBeInTheDocument();
    expect(screen.getByText("4 other")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan again" })).toBeInTheDocument();
  });

  it("says when nothing is known, when it fails and while it scans", () => {
    const { unmount } = renderWithBoard(<ImageScanResult row={makeImage({ scan: scan({ critical: 0, high: 0, other: 0 }) })} canScan={false} />);
    expect(screen.getByText("None known")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    const second = renderWithBoard(<ImageScanResult row={makeImage({ scan: scan({ error: "Image not found" }) })} canScan />);
    expect(screen.getByText("Image not found")).toHaveClass("error-text");
    second.unmount();
    renderWithBoard(<ImageScanResult row={makeImage({ scan: scan({ running: true }) })} canScan />);
    expect(screen.getByText("Scanning. The first scan downloads the image…")).toBeInTheDocument();
  });
});
