import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { FileLinks } from "./FileLinks";

describe("FileLinks", () => {
  it("reveals a file of the project", async () => {
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const { user } = renderWithBoard(
      <FileLinks
        folderId="f"
        files={[
          { path: "src/a.ts", line: 3, note: "(test)" },
          { path: "Dockerfile", line: 0 },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "Dockerfile" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "src/a.ts:3 (test)" }));
    expect(reveal).toHaveBeenCalledWith("f", "src/a.ts");
  });

  it("counts the files it does not list", () => {
    renderWithBoard(
      <FileLinks
        folderId="f"
        files={[
          { path: "a", line: 1 },
          { path: "b", line: 1 },
        ]}
        limit={1}
        total={5}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText("and 4 more")).toBeInTheDocument();
  });

  it("shows why a file could not be revealed", async () => {
    vi.spyOn(api, "reveal").mockRejectedValue("The file is gone");
    const { user } = renderWithBoard(<FileLinks folderId="f" files={[{ path: "a", line: 1 }]} />);
    await user.click(screen.getByRole("button", { name: "a:1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The file is gone");
  });
});
