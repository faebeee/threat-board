import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeEndpoint, makeService, makeSnapshot, makeSource } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { StatusBar } from "./StatusBar";

describe("StatusBar", () => {
  it("shows how each kind of source is doing", () => {
    renderWithBoard(<StatusBar onOpenSources={() => {}} onOpenServices={() => {}} onOpenEndpoints={() => {}} />, {
      snapshot: makeSnapshot({ sources: [makeSource(), makeSource({ id: "x", kind: "x" })] }),
    });
    const bar = screen.getByRole("contentinfo", { name: "Source status" });
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Advisories 5m", "News & Mastodon 1 feed · 10m", "X · needs token"]);
  });

  it("says when advisories were not loaded yet", () => {
    renderWithBoard(<StatusBar onOpenSources={() => {}} onOpenServices={() => {}} onOpenEndpoints={() => {}} />, { snapshot: makeSnapshot({ lastCheck: 0 }) });
    expect(screen.getByRole("button", { name: /Advisories/ })).toHaveTextContent("Advisories not loaded");
  });

  it("opens the source settings from every entry", async () => {
    const onOpenSources = vi.fn();
    const { user } = renderWithBoard(<StatusBar onOpenSources={onOpenSources} onOpenServices={() => {}} onOpenEndpoints={() => {}} />);
    for (const button of screen.getAllByRole("button")) await user.click(button);
    expect(onOpenSources).toHaveBeenCalledTimes(3);
  });

  it("names a watched service that has a problem and opens the service settings", async () => {
    const onOpenServices = vi.fn();
    const watched = [makeService({ status: "minor", summary: "Partially Degraded Service" }), makeService({ id: "jira", name: "Jira" })];
    const { user } = renderWithBoard(<StatusBar onOpenSources={() => {}} onOpenServices={onOpenServices} onOpenEndpoints={() => {}} />, {
      snapshot: makeSnapshot({ services: { watched, suggestions: [] } }),
    });
    await user.click(screen.getByRole("button", { name: "GitHub: Partially Degraded Service" }));
    expect(onOpenServices).toHaveBeenCalled();
  });

  it("names an endpoint that is down and opens its settings", async () => {
    const onOpenEndpoints = vi.fn();
    const { user } = renderWithBoard(<StatusBar onOpenSources={() => {}} onOpenServices={() => {}} onOpenEndpoints={onOpenEndpoints} />, {
      snapshot: makeSnapshot({ endpoints: [makeEndpoint({ status: "down" })] }),
    });
    await user.click(screen.getByRole("button", { name: "shop.example is down" }));
    expect(onOpenEndpoints).toHaveBeenCalledWith("/work/shop");
  });
});
