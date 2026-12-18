import type { Decision, DismissStatus } from "@/shared/api";

/** A reason the user can give for setting a finding aside: what it means, and a default review period. */
export interface TriageReason {
  label: string;
  status: DismissStatus;
  /** Days until it is looked at again; 0 for never. */
  reviewDays: number;
}

/** The decision to send for a reason picked by its label, with the review period the user chose. */
export function decision(reasons: TriageReason[], label: string, reviewDays: number): Decision {
  return { reason: label, status: reasons.find((r) => r.label === label)?.status ?? "other", reviewDays };
}
