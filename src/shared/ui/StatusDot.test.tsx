import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { StatusDot } from "./StatusDot";

it("StatusDot shows its state", () => {
  const { container } = render(
    <>
      <StatusDot state="warn" />
      <StatusDot />
    </>,
  );
  const [warn, plain] = container.querySelectorAll(".dot");
  expect(warn).toHaveAttribute("data-state", "warn");
  expect(plain).not.toHaveAttribute("data-state");
});
