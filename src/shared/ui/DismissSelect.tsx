export interface DismissSelectProps {
  /** Text of the placeholder, such as "Dismiss" or "Dismiss all". */
  label: string;
  /** What is dismissed, for screen readers, such as a CVE id. */
  subject?: string;
  reasons: string[];
  onDismiss: (reason: string) => void;
}

/** Dismissing asks for a reason, so the list stays explainable later. It can be restored at any time. */
export function DismissSelect({ label, subject, reasons, onDismiss }: DismissSelectProps) {
  return (
    <select aria-label={subject ? `${label} ${subject}` : label} value="" onChange={(e) => onDismiss(e.target.value)}>
      <option value="" disabled>
        {label}…
      </option>
      {reasons.map((r) => (
        <option key={r}>{r}</option>
      ))}
    </select>
  );
}
