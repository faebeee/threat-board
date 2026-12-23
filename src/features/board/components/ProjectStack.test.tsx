import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeEndpoint, makeFolder, makeService, makeSnapshot, makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectStack } from "./ProjectStack";

describe("ProjectStack", () => {
  it("shows the software, services and endpoints of this project only, and opens their settings", async () => {
    const onManage = vi.fn();
    const snapshot = makeSnapshot({
      software: { products: [makeSoftware({ vulnerabilities: 1 }), makeSoftware({ id: "z", name: "Zoom", folderId: "" })], suggestions: [], catalog: [] },
      services: { watched: [makeService({ folderIds: ["/work/shop"] }), makeService({ id: "jira", name: "Jira" })], suggestions: [] },
      endpoints: [makeEndpoint({ folderId: "/work/docs" })],
    });
    const { user } = renderWithBoard(<ProjectStack folder={makeFolder()} onManage={onManage} />, { snapshot });
    expect(screen.getByRole("region", { name: "Software" })).toHaveTextContent("1Password 8.10.301 known vulnerability in 8.10.30");
    expect(screen.getByRole("region", { name: "Services" })).toHaveTextContent("GitHubAll Systems Operational");
    expect(screen.getByRole("region", { name: "Endpoints" })).toHaveTextContent("No address watched.");
    expect(screen.queryByText("Zoom")).toBeNull();
    expect(screen.queryByText("Jira")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Manage services" }));
    expect(onManage).toHaveBeenCalledWith("services");
  });
});
