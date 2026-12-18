import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Table } from "./Table";

function Example({ onOpen, onScan = () => {} }: { onOpen?: () => void; onScan?: () => void }) {
  return (
    <Table>
      <Table.Head>
        <Table.Column>Package</Table.Column>
        <Table.Column>Action</Table.Column>
      </Table.Head>
      <Table.Body>
        <Table.Row onOpen={onOpen} selected data-tier="act">
          <Table.RowHeader className="name">lodash</Table.RowHeader>
          <Table.Cell className="mono">
            <button onClick={onScan}>Scan</button>
          </Table.Cell>
        </Table.Row>
      </Table.Body>
    </Table>
  );
}

describe("Table", () => {
  it("has column and row headers", () => {
    render(<Example />);
    expect(screen.getByRole("table")).toHaveClass("t");
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Package", "Action"]);
    expect(screen.getByRole("rowheader", { name: "lodash" })).toHaveClass("name");
    expect(screen.getByRole("cell")).toHaveClass("mono");
  });

  it("leaves a row without onOpen alone", () => {
    render(<Example />);
    const row = within(screen.getAllByRole("rowgroup")[1]).getByRole("row");
    expect(row).not.toHaveAttribute("tabindex");
    expect(row).toHaveAttribute("data-tier", "act");
  });

  it("opens a row on click, Enter and Space", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<Example onOpen={onOpen} />);
    const row = screen.getByRole("rowheader").closest("tr")!;
    expect(row).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByText("lodash"));
    row.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it("leaves clicks and keys of controls inside the row to them", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onScan = vi.fn();
    render(<Example onOpen={onOpen} onScan={onScan} />);
    await user.click(screen.getByRole("button", { name: "Scan" }));
    await user.keyboard("{Enter}");
    expect(onScan).toHaveBeenCalledTimes(2);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
