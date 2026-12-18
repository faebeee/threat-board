import { act, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type FixPlan, type FixRun } from "@/shared/api";
import { makeFixRun, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { emit, listenerCount } from "@/test/tauri";
import { FixPanel } from "./FixPanel";

const target = "/work/shop|npm|lodash";
const plan: FixPlan = { title: "Update lodash", command: "npm install lodash@4.17.21", steps: [], tests: "npm test", blocked: null };

function setup({ fixes = [] as FixRun[], fixPlan = plan } = {}) {
  vi.spyOn(api, "fixPlan").mockResolvedValue(fixPlan);
  const startFix = vi.spyOn(api, "startFix").mockResolvedValue("run-1");
  const stopFix = vi.spyOn(api, "stopFix").mockResolvedValue();
  const view = renderWithBoard(<FixPanel target={target} />, { snapshot: makeSnapshot({ fixes }) });
  return { ...view, startFix, stopFix };
}

describe("FixPanel", () => {
  it("shows the command and starts the fix with the tests", async () => {
    const { user, startFix } = setup();
    expect(await screen.findByText("npm install lodash@4.17.21")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Then install the packages and run npm test" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Apply on a new branch" }));
    expect(startFix).toHaveBeenCalledWith(target, true);
  });

  it("can skip the tests", async () => {
    const { user, startFix } = setup();
    await user.click(await screen.findByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Apply on a new branch" }));
    expect(startFix).toHaveBeenCalledWith(target, false);
  });

  it("shows why the fix could not start", async () => {
    const { user, startFix } = setup();
    startFix.mockRejectedValue("The folder has uncommitted changes in package.json");
    await user.click(await screen.findByRole("button", { name: "Apply on a new branch" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The folder has uncommitted changes in package.json.");
  });

  it("lists manual steps and says when the app can't apply them", async () => {
    setup({ fixPlan: { ...plan, command: null, steps: ["Edit requirements.txt"], blocked: "Not a git repository" } });
    expect(await screen.findByText("Edit requirements.txt")).toBeInTheDocument();
    expect(screen.getByText("Not a git repository.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apply/ })).toBeNull();
  });

  it("follows a running fix live and can stop it", async () => {
    const running = makeFixRun({ status: "running", message: "Installing", branch: "", finished: 0 });
    const { user, stopFix } = setup({ fixes: [running] });
    expect(await screen.findByText(/Installing…/)).toBeInTheDocument();
    act(() => emit("fix", { ...running, message: "Running the tests" }));
    expect(screen.getByText(/Running the tests…/)).toBeInTheDocument();
    act(() => emit("fix", { ...running, target: "other", message: "Elsewhere" }));
    expect(screen.queryByText(/Elsewhere/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopFix).toHaveBeenCalledWith("run-1");
  });

  it("waits while another fix runs", async () => {
    setup({ fixes: [makeFixRun({ target: "other", status: "running" })] });
    expect(await screen.findByRole("button", { name: "Apply on a new branch" })).toBeDisabled();
    expect(screen.getByText("Another fix is still running.")).toBeInTheDocument();
  });

  it("shows the branch of a finished run and opens the output when it failed", async () => {
    setup({ fixes: [makeFixRun({ status: "failed", message: "Your tests failed", log: "1 failing" })] });
    expect(await screen.findByText("git switch situation-board/update-lodash-to-4.17.21")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply again on a new branch" })).toBeEnabled();
    expect(screen.getByText("1 failing").closest("details")).toHaveAttribute("open");
  });

  it("stops listening when it unmounts", async () => {
    const { unmount } = setup();
    await screen.findByText("npm install lodash@4.17.21");
    expect(listenerCount("fix")).toBe(1);
    unmount();
    await Promise.resolve();
    expect(listenerCount("fix")).toBe(0);
  });
});
