import { plural } from "@/shared/lib/format";

export interface ProblemBannerProps {
  /** Why adding a folder failed; it replaces the check problems until dismissed. */
  addError: string;
  /** Problems of the last check. */
  errors: string[];
  onDismiss: () => void;
}

/** Problems worth knowing about, above the board. Renders nothing when there are none. */
export function ProblemBanner({ addError, errors, onDismiss }: ProblemBannerProps) {
  if (!addError && errors.length === 0) return null;
  const lines = addError ? [addError] : errors;
  return (
    <div className="banner" role="alert">
      <strong>{addError ? "The folder was not added" : `${plural(errors.length, "problem")} in the last check`}</strong>
      {lines.map((e) => (
        <span key={e}>{e}</span>
      ))}
      {addError && (
        <button className="link-btn" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}
