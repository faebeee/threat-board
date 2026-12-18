import type { ComponentPropsWithoutRef, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { cx } from "@/shared/lib/classNames";

/** Controls inside a row do their own thing; a click on them must not open the row too. */
const CONTROLS = "button, a, input, select, textarea, label, summary";

interface PartProps {
  className?: string;
  children?: ReactNode;
}

/**
 * The data table of the board (DESIGN_SPEC.md "Table"). Rows with `onOpen` open details on click, Enter or Space.
 *
 * ```tsx
 * <Table>
 *   <Table.Head><Table.Column>Package</Table.Column><Table.Column>Severity</Table.Column></Table.Head>
 *   <Table.Body>
 *     <Table.Row onOpen={() => open(row.key)}>
 *       <Table.RowHeader>lodash</Table.RowHeader><Table.Cell>High</Table.Cell>
 *     </Table.Row>
 *   </Table.Body>
 * </Table>
 * ```
 */
function TableRoot({ className, children }: PartProps) {
  return <table className={cx("t", className)}>{children}</table>;
}

/** The header row; put a `Table.Column` in it for each column. */
function TableHead({ children }: PartProps) {
  return (
    <thead>
      <tr>{children}</tr>
    </thead>
  );
}

function TableColumn({ children }: PartProps) {
  return <th scope="col">{children}</th>;
}

function TableBody({ children }: PartProps) {
  return <tbody>{children}</tbody>;
}

export interface TableRowProps extends Omit<ComponentPropsWithoutRef<"tr">, "onClick" | "onKeyDown" | "tabIndex"> {
  /** Makes the row open details on click, Enter or Space. Controls inside the row keep their own clicks and keys. */
  onOpen?: () => void;
  /** Marks the row whose details are open. */
  selected?: boolean;
}

function TableRow({ onOpen, selected, children, ...rest }: TableRowProps) {
  if (!onOpen) return <tr {...rest}>{children}</tr>;
  const onKeyDown = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
      e.preventDefault();
      onOpen();
    }
  };
  const onClick = (e: MouseEvent<HTMLTableRowElement>) => {
    if (!(e.target as Element).closest(CONTROLS)) onOpen();
  };
  return (
    <tr {...rest} aria-selected={selected} tabIndex={0} onClick={onClick} onKeyDown={onKeyDown}>
      {children}
    </tr>
  );
}

/** The first cell of a row, which names it. */
function TableRowHeader({ className, children }: PartProps) {
  return (
    <th scope="row" className={className}>
      {children}
    </th>
  );
}

function TableCell({ className, children }: PartProps) {
  return <td className={className}>{children}</td>;
}

export const Table = Object.assign(TableRoot, {
  Head: TableHead,
  Column: TableColumn,
  Body: TableBody,
  Row: TableRow,
  RowHeader: TableRowHeader,
  Cell: TableCell,
});
