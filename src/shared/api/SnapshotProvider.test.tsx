import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { makeFolder, makeSnapshot } from "@/test/fixtures";
import { useSnapshot } from "./snapshotContext";
import { SnapshotProvider } from "./SnapshotProvider";

function FolderNames() {
  return (
    <p>
      {useSnapshot()
        .folders.map((f) => f.name)
        .join(", ")}
    </p>
  );
}

it("SnapshotProvider gives the board to every component below it", () => {
  const { rerender } = render(
    <SnapshotProvider snapshot={makeSnapshot()}>
      <FolderNames />
    </SnapshotProvider>,
  );
  expect(screen.getByText("shop")).toBeInTheDocument();
  rerender(
    <SnapshotProvider snapshot={makeSnapshot({ folders: [makeFolder(), makeFolder({ id: "p", name: "panel" })] })}>
      <FolderNames />
    </SnapshotProvider>,
  );
  expect(screen.getByText("shop, panel")).toBeInTheDocument();
});
