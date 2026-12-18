import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeFixRun } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { FixRunStatus } from "./FixRunStatus";

describe("FixRunStatus", () => {
  it("shows a finished run, how to switch to its branch, and closed output", () => {
    renderWithBoard(<FixRunStatus run={makeFixRun()} />);
    expect(screen.getByRole("status")).toHaveTextContent("The change is committed and your tests pass. 1 minute ago");
    expect(screen.getByText("git switch situation-board/update-lodash-to-4.17.21")).toBeInTheDocument();
    expect(screen.getByText("Output").closest("details")).not.toHaveAttribute("open");
  });

  it("shows a running run without a branch to switch to", () => {
    renderWithBoard(<FixRunStatus run={makeFixRun({ status: "running", message: "", finished: 0, log: "" })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Starting…");
    expect(screen.queryByText(/git switch/)).toBeNull();
    expect(screen.queryByText("Output")).toBeNull();
  });

  it("opens the output when the run failed", () => {
    renderWithBoard(<FixRunStatus run={makeFixRun({ status: "error", message: "npm is not installed", log: "command not found" })} />);
    expect(screen.getByText("command not found").closest("details")).toHaveAttribute("open");
  });
});
