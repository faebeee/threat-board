import { Dialog } from "./Dialog";

export interface ConfirmProps {
  title: string;
  body: string;
  /** Label of the button that confirms, such as "Remove". */
  action: string;
  onConfirm: () => void;
  /** Called after either choice, to unmount the dialog. */
  onClose: () => void;
}

/** Asks before something that cannot be undone. Cancel comes first, so it gets the focus and Enter is safe. */
export function Confirm({ title, body, action, onConfirm, onClose }: ConfirmProps) {
  return (
    <Dialog
      className="confirm"
      onClose={(choice) => {
        if (choice === "yes") onConfirm();
        onClose();
      }}
    >
      <div className="modal-box">
        <Dialog.Title>{title}</Dialog.Title>
        <p className="muted">{body}</p>
        <Dialog.Actions>
          <button value="" className="btn big">
            Cancel
          </button>
          <button value="yes" className="btn big primary">
            {action}
          </button>
        </Dialog.Actions>
      </div>
    </Dialog>
  );
}
