import { useCopy } from "./toastContext";

/** A shell command with a Copy button. */
export function CommandBox({ command }: { command: string }) {
  const copy = useCopy();
  return (
    <div className="cmd">
      <code>{command}</code>
      <button className="btn small" onClick={() => void copy(command)}>
        Copy
      </button>
    </div>
  );
}
