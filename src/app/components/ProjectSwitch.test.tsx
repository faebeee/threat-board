import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { ProjectSwitch, type ProjectSwitchProps } from "./ProjectSwitch";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel", path: "/Users/me/work/panel" });

function setup(props: Partial<ProjectSwitchProps> = {}) {
  const handlers = { onPick: vi.fn(), onAdd: vi.fn(), onSettings: vi.fn() };
  render(
    <ProjectSwitch folders={[shop, panel]} packages={[makePackage({ tier: "act" }), makePackage({ tier: "used" })]} current={null} {...handlers} {...props} />,
  );
  return { ...handlers, user: userEvent.setup() };
}

describe("ProjectSwitch", () => {
  it("shows the project in view and its path from home", () => {
    setup({ current: panel.id });
    const button = screen.getByRole("button", { name: /panel/ });
    expect(button).toHaveTextContent("panel~/work/panel");
    expect(button).toHaveAttribute("title", panel.path);
  });

  it("lists every project with what needs action, and picks one", async () => {
    const { user, onPick } = setup();
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    expect(screen.getByRole("menuitem", { name: "All projects" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByLabelText("1 need action")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "panel" }));
    expect(onPick).toHaveBeenCalledWith(panel.id);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("offers All projects only when there are several", async () => {
    const { user } = setup({ folders: [shop], current: shop.id });
    await user.click(screen.getByRole("button", { name: /shop/ }));
    expect(screen.queryByRole("menuitem", { name: "All projects" })).toBeNull();
  });

  it("adds a project and opens the project settings", async () => {
    const { user, onAdd, onSettings } = setup();
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.click(screen.getByRole("menuitem", { name: "Add project…" }));
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.click(screen.getByRole("menuitem", { name: "Project settings…" }));
    expect(onAdd).toHaveBeenCalled();
    expect(onSettings).toHaveBeenCalled();
  });
});
