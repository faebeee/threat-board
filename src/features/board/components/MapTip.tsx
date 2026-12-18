import type { ReactNode } from "react";
import type { Severity } from "@/shared/api";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { SeverityChip } from "@/shared/ui";

export interface MapTipProps {
  /** The severity chip in front of the title, for findings. */
  level?: Severity;
  title: string;
  /** The line under the title. */
  children: ReactNode;
  /** Where the tip opens next to its point; "below" is for points near the top or a side. */
  side?: "left" | "right" | "below";
}

/** The tooltip of the exposure globe, next to the finding, project or package you point at. Its anchor places it. */
export function MapTip({ level, title, children, side = "right" }: MapTipProps) {
  return (
    <div className="map-tip" role="tooltip" data-side={side}>
      <span className="row">
        {level && <SeverityChip level={level}>{SEVERITY_SHORT[level]}</SeverityChip>}
        <strong className="mono">{title}</strong>
      </span>
      <span className="meta">{children}</span>
    </div>
  );
}
