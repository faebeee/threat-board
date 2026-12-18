import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProblemBanner } from "./ProblemBanner";

describe("ProblemBanner", () => {
  it("is not there without problems", () => {
    const { container } = render(<ProblemBanner addError="" errors={[]} onDismiss={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists the problems of the last check", () => {
    render(<ProblemBanner addError="" errors={["OSV could not connect", "HTTP 500 from CISA"]} onDismiss={() => {}} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("2 problems in the last check");
    expect(alert).toHaveTextContent("OSV could not connect");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("puts a failed add first, until it is dismissed", async () => {
    const onDismiss = vi.fn();
    render(<ProblemBanner addError="Not a folder" errors={["OSV could not connect"]} onDismiss={onDismiss} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The folder was not addedNot a folder");
    expect(screen.getByRole("alert")).not.toHaveTextContent("OSV");
    await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalled();
  });
});
