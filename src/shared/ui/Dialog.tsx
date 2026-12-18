import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

/** The id of the dialog's title, so `Dialog.Title` can name the dialog it is in. */
const DialogTitleContext = createContext<string | null>(null);

export interface DialogProps {
  className: string;
  /** Accessible name. Leave it out when the dialog has a `Dialog.Title`, which then names it. */
  label?: string;
  /** Called after the dialog closed, by Esc, the backdrop or a button in `Dialog.Actions`, with that button's `value`. */
  onClose: (returnValue: string) => void;
  children: ReactNode;
}

/**
 * A native `<dialog>`, opened as modal when it mounts. The browser handles focus, Esc and the top layer;
 * a press on the backdrop closes it too. Unmount it from `onClose`.
 *
 * ```tsx
 * <Dialog className="modal" onClose={close}>
 *   <Dialog.Header><Dialog.Title>Settings</Dialog.Title></Dialog.Header>
 *   …
 *   <Dialog.Actions><button value="yes">Save</button></Dialog.Actions>
 * </Dialog>
 * ```
 */
function DialogRoot({ className, label, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    // The backdrop press is a mouse shortcut; Esc does the same from the keyboard.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
      onClose={(e) => onClose(e.currentTarget.returnValue)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <DialogTitleContext value={titleId}>{children}</DialogTitleContext>
    </dialog>
  );
}

/** The heading that names the dialog. */
function DialogTitle({ className, children }: { className?: string; children: ReactNode }) {
  const id = useContext(DialogTitleContext);
  if (id === null) throw new Error("<Dialog.Title> must be inside a <Dialog> or <Sheet>");
  return (
    <h1 id={id} className={className}>
      {children}
    </h1>
  );
}

/** The title row of a modal: its content on the left, the close button on the right. */
function DialogHeader({ children }: { children: ReactNode }) {
  return (
    <div className="modal-head">
      {children}
      <span className="spacer" />
      <DialogClose />
    </div>
  );
}

/** Buttons that close the dialog. Each button's `value` reaches `onClose`, so "Cancel" and "Remove" can be told apart. */
function DialogActions({ children }: { children: ReactNode }) {
  return <form method="dialog">{children}</form>;
}

/** The × that closes the dialog around it. */
function DialogClose() {
  return (
    <form method="dialog">
      <button className="icon-btn plain" aria-label="Close">
        <Icon name="close" />
      </button>
    </form>
  );
}

export const Dialog = Object.assign(DialogRoot, { Title: DialogTitle, Header: DialogHeader, Actions: DialogActions, Close: DialogClose });
