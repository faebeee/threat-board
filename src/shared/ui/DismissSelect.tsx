import { useState } from "react";

/** A reason to set something aside, and how long until it is looked at again by default. */
export interface DismissReason {
  label: string;
  /** Days until the dismissal ends; 0 keeps it until it is restored. */
  reviewDays: number;
}

/** The review periods offered, shortest first. */
const REVIEW_OPTIONS: { days: number; label: string }[] = [
  { days: 30, label: "In 30 days" },
  { days: 90, label: "In 3 months" },
  { days: 180, label: "In 6 months" },
  { days: 365, label: "In a year" },
  { days: 0, label: "Never" },
];

export interface DismissSelectProps {
  /** Text of the placeholder and the button, such as "Dismiss" or "Dismiss all". */
  label: string;
  /** What is dismissed, for screen readers, such as a CVE id. */
  subject?: string;
  reasons: DismissReason[];
  onDismiss: (reason: string, reviewDays: number) => void;
}

/**
 * Dismissing asks for a reason and a date to look at it again, so the list stays explainable later and
 * nothing stays hidden for ever by accident. Choosing a reason shows the review date, then it is confirmed.
 */
export function DismissSelect({ label, subject, reasons, onDismiss }: DismissSelectProps) {
  const [chosen, setChosen] = useState<DismissReason | null>(null);
  const [days, setDays] = useState(0);
  const name = subject ? `${label} ${subject}` : label;
  if (!chosen) {
    return (
      <select
        aria-label={name}
        value=""
        onChange={(e) => {
          const reason = reasons.find((r) => r.label === e.target.value) ?? null;
          setChosen(reason);
          setDays(reason?.reviewDays ?? 0);
        }}
      >
        <option value="" disabled>
          {label}…
        </option>
        {reasons.map((r) => (
          <option key={r.label}>{r.label}</option>
        ))}
      </select>
    );
  }
  // Review periods a reason suggests that are not in the list still show.
  const options = REVIEW_OPTIONS.some((o) => o.days === days) ? REVIEW_OPTIONS : [...REVIEW_OPTIONS, { days, label: `In ${days} days` }];
  return (
    <span className="dismiss-form" role="group" aria-label={name}>
      <span className="muted">{chosen.label}.</span>
      <label className="inline-field">
        Look again
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {options.map((o) => (
            <option key={o.days} value={o.days}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button className="btn small" onClick={() => onDismiss(chosen.label, days)}>
        {label}
      </button>
      <button className="btn small ghost" onClick={() => setChosen(null)}>
        Cancel
      </button>
    </span>
  );
}
