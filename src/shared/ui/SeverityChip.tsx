import type { ReactNode } from "react";

/** A severity chip. `level` picks the color; "unknown" is outlined. */
export function SeverityChip({ level, children }: { level: string; children: ReactNode }) {
  return (
    <span className="sev" data-level={level}>
      {children}
    </span>
  );
}
