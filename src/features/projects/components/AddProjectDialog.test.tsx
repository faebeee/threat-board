import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { AddProjectDialog } from "./AddProjectDialog";

function setup() {
  const handlers = { onChooseFolder: vi.fn(), onAdded: vi.fn(), onGithub: vi.fn(), onClose: vi.fn() };
  return { ...handlers, ...renderWithBoard(<AddProjectDialog {...handlers} />) };
}

describe("AddProjectDialog", () => {
  it("closes and asks for a folder", async () => {
    const { user, onChooseFolder, onClose } = setup();
    expect(screen.getByRole("dialog", { name: "Add a project" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose folder…" }));
    expect(onClose).toHaveBeenCalled();
    expect(onChooseFolder).toHaveBeenCalled();
  });

  it("adds a repository and hands over its project", async () => {
    vi.spyOn(api, "addRepo").mockResolvedValue("github:acme/shop");
    const { user, onAdded, onClose } = setup();
    await user.type(screen.getByRole("textbox", { name: "GitHub repository" }), "acme/shop{Enter}");
    await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith("github:acme/shop"));
    expect(onClose).toHaveBeenCalled();
  });

  it("leads to the sign-in for private repositories", async () => {
    const { user, onGithub } = setup();
    await user.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(onGithub).toHaveBeenCalled();
  });
});
