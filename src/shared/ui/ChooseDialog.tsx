import { useState } from "react";
import { Dialog } from "./Dialog";

/** One thing that can be ticked in a `ChooseDialog`. */
export interface Choice {
  id: string;
  label: string;
}

export interface ChooseDialogProps {
  title: string;
  body: string;
  choices: Choice[];
  /** Ids that are ticked at first. */
  chosen: string[];
  /** Label of the button that confirms, such as "Connect". */
  action: string;
  /** Confirming with nothing ticked is fine. */
  allowNone?: boolean;
  onChoose: (ids: string[]) => void;
  /** Called after either choice, to unmount the dialog. */
  onClose: () => void;
}

/** Asks which of several things something belongs to, as a list of checkboxes. */
export function ChooseDialog({ title, body, choices, chosen, action, allowNone, onChoose, onClose }: ChooseDialogProps) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(chosen));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  return (
    <Dialog
      className="confirm"
      onClose={(answer) => {
        if (answer === "yes") onChoose(choices.filter((c) => picked.has(c.id)).map((c) => c.id));
        onClose();
      }}
    >
      <div className="modal-box">
        <Dialog.Title>{title}</Dialog.Title>
        <p className="muted">{body}</p>
        <div className="choose-list" role="group" aria-label={title}>
          {choices.map((c) => (
            <label key={c.id} className="check-row">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
              {c.label}
            </label>
          ))}
        </div>
        <Dialog.Actions>
          <button value="" className="btn big">
            Cancel
          </button>
          <button value="yes" className="btn big primary" disabled={!allowNone && picked.size === 0}>
            {action}
          </button>
        </Dialog.Actions>
      </div>
    </Dialog>
  );
}
