import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type ImageRow } from "@/shared/api";
import { makeImage, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ContainerList } from "./ContainerList";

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

describe("ContainerList", () => {
  it("explains how to scan when Trivy is missing", () => {
    renderWithBoard(<ContainerList images={[makeImage()]} query="" showFolder={false} onOpen={() => {}} />);
    expect(screen.getByRole("link", { name: "Trivy" })).toBeInTheDocument();
    expect(screen.getByText("Not scanned")).toBeInTheDocument();
  });

  it("scans an image without opening its row", async () => {
    const scanImage = vi.spyOn(api, "scanImage").mockResolvedValue();
    const onOpen = vi.fn();
    const floating = makeImage({ image: "nginx", floating: true, notes: ["Node.js 16: support ended"] });
    const { user } = renderWithBoard(<ContainerList images={[floating]} query="" showFolder onOpen={onOpen} />, { snapshot: makeSnapshot({ hasTrivy: true }) });
    expect(screen.getByText("Node.js 16: support ended. No fixed version, so it can change without notice")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Scan image" }));
    expect(scanImage).toHaveBeenCalledWith("nginx");
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(screen.getByText("nginx"));
    expect(onOpen).toHaveBeenCalledWith(floating.key);
  });

  it("shows scan results and progress", () => {
    renderWithBoard(
      <ContainerList
        images={[makeImage({ key: "1", scan: scan() }), makeImage({ key: "2", image: "redis", scan: scan({ running: true }) })]}
        query=""
        showFolder={false}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText("2 CRIT")).toBeInTheDocument();
    expect(screen.getByText("4 other")).toBeInTheDocument();
    expect(screen.getByText("Scanning. The first scan downloads the image…")).toBeInTheDocument();
  });

  it("says when nothing is found", () => {
    renderWithBoard(<ContainerList images={[]} query="" showFolder={false} onOpen={() => {}} />);
    expect(screen.getByText("No container images found in Dockerfiles, compose files or workflows.")).toBeInTheDocument();
  });
});
