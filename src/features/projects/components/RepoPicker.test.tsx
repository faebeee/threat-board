import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type RepoInfo } from "@/shared/api";
import { makeFolder, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { RepoPicker } from "./RepoPicker";

const repo = (name: string, o: Partial<RepoInfo> = {}): RepoInfo => ({ repo: name, private: false, defaultBranch: "main", description: "", pushed: "", ...o });
const signedIn = makeSnapshot({ github: { login: "octocat", method: "gh", error: null, deviceFlow: true } });

describe("RepoPicker", () => {
  it("monitors a typed repository, on a chosen branch", async () => {
    const add = vi.spyOn(api, "addRepo").mockResolvedValue("github:acme/shop");
    const { user } = renderWithBoard(<RepoPicker onAdded={() => {}} />);
    const monitor = screen.getByRole("button", { name: "Monitor" });
    expect(monitor).toBeDisabled();
    await user.type(screen.getByLabelText("GitHub repository"), "https://github.com/acme/shop");
    await user.type(screen.getByLabelText("Branch"), "develop");
    await user.click(monitor);
    expect(add).toHaveBeenCalledWith("https://github.com/acme/shop", "develop");
    expect(screen.getByLabelText("GitHub repository")).toHaveValue("");
  });

  it("leaves the branch to the repository's default when none is typed", async () => {
    const add = vi.spyOn(api, "addRepo").mockResolvedValue("github:acme/shop");
    const { user } = renderWithBoard(<RepoPicker onAdded={() => {}} />);
    await user.type(screen.getByLabelText("GitHub repository"), "acme/shop{Enter}");
    expect(add).toHaveBeenCalledWith("acme/shop", null);
  });

  it("says why a repository could not be added", async () => {
    vi.spyOn(api, "addRepo").mockRejectedValue("GitHub does not show acme/secret to this account");
    const { user } = renderWithBoard(<RepoPicker onAdded={() => {}} />);
    await user.type(screen.getByLabelText("GitHub repository"), "acme/secret{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("GitHub does not show acme/secret to this account");
  });

  it("lists the account's repositories only when signed in", () => {
    renderWithBoard(<RepoPicker onAdded={() => {}} />);
    expect(screen.queryByRole("button", { name: "Choose from your repositories" })).toBeNull();
  });

  it("picks from the account's repositories, filtered by what is typed and leaving out monitored ones", async () => {
    vi.spyOn(api, "githubRepos").mockResolvedValue([repo("acme/shop", { private: true, description: "Web shop" }), repo("acme/api"), repo("me/notes")]);
    const add = vi.spyOn(api, "addRepo").mockResolvedValue("github:acme/shop");
    const monitored = makeFolder({ id: "github:me/notes", remote: { repo: "me/notes", branch: "main", private: false, head: "", fetched: 0 } });
    const { user } = renderWithBoard(<RepoPicker onAdded={() => {}} />, { snapshot: { ...signedIn, folders: [monitored] } });
    await user.click(screen.getByRole("button", { name: "Choose from your repositories" }));
    const list = await screen.findByRole("list", { name: "Your repositories" });
    expect(list).toHaveTextContent("Private · main · Web shop");
    expect(list).not.toHaveTextContent("me/notes");
    await user.type(screen.getByLabelText("GitHub repository"), "api");
    expect(screen.queryByRole("button", { name: "Monitor acme/shop" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Monitor acme/api" }));
    expect(add).toHaveBeenCalledWith("acme/api", null);
  });
});
