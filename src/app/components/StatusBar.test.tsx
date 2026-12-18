import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeSnapshot, makeSource } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { StatusBar } from "./StatusBar";

describe("StatusBar", () => {
  it("shows how each kind of source is doing", () => {
    renderWithBoard(<StatusBar onOpenSources={() => {}} />, { snapshot: makeSnapshot({ sources: [makeSource(), makeSource({ id: "x", kind: "x" })] }) });
    const bar = screen.getByRole("contentinfo", { name: "Source status" });
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Advisories 5m", "News & Mastodon 1 feed · 10m", "X · needs token"]);
  });

  it("says when advisories were not loaded yet", () => {
    renderWithBoard(<StatusBar onOpenSources={() => {}} />, { snapshot: makeSnapshot({ lastCheck: 0 }) });
    expect(screen.getByRole("button", { name: /Advisories/ })).toHaveTextContent("Advisories not loaded");
  });

  it("opens the source settings from every entry", async () => {
    const onOpenSources = vi.fn();
    const { user } = renderWithBoard(<StatusBar onOpenSources={onOpenSources} />);
    for (const button of screen.getAllByRole("button")) await user.click(button);
    expect(onOpenSources).toHaveBeenCalledTimes(3);
  });
});
