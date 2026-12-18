import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { openUrl } from "@/test/tauri";
import { renderWithBoard } from "@/test/render";
import { GithubSettings } from "./GithubSettings";

const signedOut = { login: null, method: null, error: null, deviceFlow: true } as const;

describe("GithubSettings", () => {
  it("offers device sign-in, the gh login and a token", async () => {
    const device = vi.spyOn(api, "githubDevice").mockResolvedValue();
    const gh = vi.spyOn(api, "githubUseGh").mockResolvedValue();
    const setToken = vi.spyOn(api, "githubSetToken").mockResolvedValue();
    const { user } = renderWithBoard(<GithubSettings />);
    await user.click(screen.getByRole("button", { name: "Sign in with GitHub" }));
    expect(device).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Use my gh login" }));
    expect(gh).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Paste a token instead" }));
    await user.type(screen.getByLabelText("GitHub token"), "github_pat_x");
    await user.click(screen.getByRole("button", { name: "Save token" }));
    expect(setToken).toHaveBeenCalledWith("github_pat_x");
    expect(await screen.findByRole("button", { name: "Paste a token instead" })).toBeInTheDocument();
  });

  it("hides device sign-in in a build without a GitHub App", () => {
    renderWithBoard(<GithubSettings />, { snapshot: makeSnapshot({ github: { ...signedOut, deviceFlow: false } }) });
    expect(screen.queryByRole("button", { name: "Sign in with GitHub" })).toBeNull();
    expect(screen.getByRole("button", { name: "Use my gh login" })).toBeInTheDocument();
  });

  it("says why the gh login did not work", async () => {
    vi.spyOn(api, "githubUseGh").mockRejectedValue("gh is not signed in to github.com. Run gh auth login first");
    const { user } = renderWithBoard(<GithubSettings />);
    await user.click(screen.getByRole("button", { name: "Use my gh login" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Run gh auth login first");
  });

  it("shows the code to enter, opens GitHub and can be cancelled", async () => {
    const cancel = vi.spyOn(api, "githubCancelDevice").mockResolvedValue();
    const githubDevice = { userCode: "WDJB-MJHT", uri: "https://github.com/login/device", expires: NOW + 900, error: null };
    const { user } = renderWithBoard(<GithubSettings />, { snapshot: makeSnapshot({ githubDevice }) });
    expect(screen.getByLabelText("Sign-in code")).toHaveTextContent("WDJB-MJHT");
    await user.click(screen.getByRole("button", { name: "Open GitHub" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/login/device");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalled();
  });

  it("says why device sign-in ended", () => {
    const githubDevice = { userCode: "WDJB-MJHT", uri: "u", expires: NOW, error: "The sign-in was cancelled on GitHub" };
    renderWithBoard(<GithubSettings />, { snapshot: makeSnapshot({ githubDevice }) });
    expect(screen.getByRole("alert")).toHaveTextContent("The sign-in was cancelled on GitHub");
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("names the signed-in account and disconnects it", async () => {
    const disconnect = vi.spyOn(api, "githubDisconnect").mockResolvedValue();
    const { user } = renderWithBoard(<GithubSettings />, { snapshot: makeSnapshot({ github: { ...signedOut, login: "octocat", method: "gh" } }) });
    expect(screen.getByText(/Signed in as/)).toHaveTextContent("Signed in as octocat via the gh tool.");
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalled();
  });

  it("asks to connect again when GitHub stopped accepting the sign-in", () => {
    const github = { ...signedOut, login: "octocat", method: "device", error: "GitHub no longer accepts this sign-in" } as const;
    renderWithBoard(<GithubSettings />, { snapshot: makeSnapshot({ github }) });
    expect(screen.getByRole("alert")).toHaveTextContent("Connect again to keep monitoring private repositories.");
    expect(screen.getByRole("button", { name: "Sign in with GitHub" })).toBeInTheDocument();
  });
});
