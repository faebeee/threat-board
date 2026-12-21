import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { AgentPromptPanel } from "./AgentPromptPanel";

const shop = makeFolder();
const prompt = { text: "# Fix the security findings in shop\n\n### 1. lodash 4.17.15", packages: 1, risks: 2 };

describe("AgentPromptPanel", () => {
  it("shows the prompt for urgent findings and copies it", async () => {
    const load = vi.spyOn(api, "agentPrompt").mockResolvedValue(prompt);
    const { user } = renderWithBoard(<AgentPromptPanel folder={shop} />);
    expect(await screen.findByLabelText(`Prompt for ${shop.name}`)).toHaveTextContent("### 1. lodash 4.17.15");
    expect(load).toHaveBeenLastCalledWith(shop.id, "urgent");
    expect(screen.getByText(/Covers 1 vulnerable package and 2 other risks\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy prompt" }));
    await expect(navigator.clipboard.readText()).resolves.toBe(prompt.text);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("asks for everything open on request", async () => {
    const load = vi.spyOn(api, "agentPrompt").mockResolvedValue(prompt);
    const { user } = renderWithBoard(<AgentPromptPanel folder={shop} />);
    await user.click(screen.getByRole("button", { name: "Everything open" }));
    expect(load).toHaveBeenLastCalledWith(shop.id, "all");
  });

  it("says when there is nothing to fix, and offers nothing to copy", async () => {
    vi.spyOn(api, "agentPrompt").mockResolvedValue({ text: "Nothing is open", packages: 0, risks: 0 });
    renderWithBoard(<AgentPromptPanel folder={shop} />);
    expect(await screen.findByText(`Nothing urgent to fix in ${shop.name}. Choose Everything open to include the rest.`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  });

  it("says why the prompt could not be written", async () => {
    vi.spyOn(api, "agentPrompt").mockRejectedValue("This project is no longer monitored");
    renderWithBoard(<AgentPromptPanel folder={shop} />);
    expect(await screen.findByText("The prompt could not be written: This project is no longer monitored")).toBeInTheDocument();
  });
});
