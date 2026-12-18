import { useId, type ReactNode } from "react";
import { Dialog } from "./Dialog";

export interface SheetProps {
  onClose: () => void;
  children: ReactNode;
  /** Dialogs opened from the sheet, such as a confirmation. They sit outside its scrolling content. */
  overlay?: ReactNode;
}

/**
 * The side sheet from DESIGN_SPEC.md: slides in from the right over the board, closes with Esc, × or the backdrop.
 * `Sheet.Title` names it.
 *
 * ```tsx
 * <Sheet onClose={close}>
 *   <Sheet.Header><SeverityChip level="high">High</SeverityChip></Sheet.Header>
 *   <Sheet.Body>
 *     <Sheet.Title>lodash</Sheet.Title>
 *     <Sheet.Section title="Fix">…</Sheet.Section>
 *   </Sheet.Body>
 *   <Sheet.Footer>…</Sheet.Footer>
 * </Sheet>
 * ```
 */
function SheetRoot({ onClose, children, overlay }: SheetProps) {
  return (
    <Dialog className="sheet-right" onClose={() => onClose()}>
      <div className="sheet">{children}</div>
      {overlay}
    </Dialog>
  );
}

/** Badges and context on the left, the close button on the right. */
function SheetHeader({ children }: { children: ReactNode }) {
  return (
    <div className="sheet-head">
      {children}
      <span className="spacer" />
      <Dialog.Close />
    </div>
  );
}

function SheetBody({ children }: { children: ReactNode }) {
  return <div className="sheet-body">{children}</div>;
}

function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="sheet-foot">{children}</div>;
}

/** A part of the sheet with a small heading, which also names it for screen readers. */
function SheetSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="stack tight" aria-labelledby={id}>
      <h2 id={id} className="section-label">
        {title}
      </h2>
      {children}
    </section>
  );
}

export const Sheet = Object.assign(SheetRoot, {
  Header: SheetHeader,
  /** The heading that names the sheet. */
  Title: Dialog.Title,
  Body: SheetBody,
  Section: SheetSection,
  Footer: SheetFooter,
  /** Closes the sheet; for a button in the footer, use `Dialog.Actions`. */
  Close: Dialog.Close,
  Actions: Dialog.Actions,
});
