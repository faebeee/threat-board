import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderWithBoard } from "@/test/render";
import { CommandBox } from "./CommandBox";

it("CommandBox shows a command and copies it", async () => {
  const { user } = renderWithBoard(<CommandBox command="npm install lodash@4.17.21" />);
  expect(screen.getByText("npm install lodash@4.17.21").tagName).toBe("CODE");
  await user.click(screen.getByRole("button", { name: "Copy" }));
  await expect(navigator.clipboard.readText()).resolves.toBe("npm install lodash@4.17.21");
  expect(screen.getByRole("status")).toHaveTextContent("Copied");
});
