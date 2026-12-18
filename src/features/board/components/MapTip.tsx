import type { PackageRow } from "@/shared/api";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { SeverityChip } from "@/shared/ui";

export interface MapTipProps {
  row: PackageRow;
  /** The names of the projects the package is vulnerable in. */
  projects: string[];
  /** Where the dot is, in percent of the map's width and height. */
  left: number;
  top: number;
  /** Where the tip opens next to the dot; the side away from the projects keeps their links in view, "below" is for dots near an edge. */
  side?: "left" | "right" | "below";
}

/** The tooltip next to a lit dot of the exposure map: severity, package, projects, path and fix. */
export function MapTip({ row, projects, left, top, side = "right" }: MapTipProps) {
  const place = (node: HTMLDivElement | null) => {
    node?.style.setProperty("left", `${left.toFixed(2)}%`);
    node?.style.setProperty("top", `${top.toFixed(2)}%`);
  };
  return (
    <div className="map-tip" role="tooltip" data-side={side} ref={place}>
      <span className="row">
        <SeverityChip level={row.severity}>{SEVERITY_SHORT[row.severity]}</SeverityChip>
        <strong className="mono">
          {row.name} {row.installs[0]?.version}
        </strong>
      </span>
      <span className="meta">
        {projects.join(", ")} · {row.direct ? "direct" : "indirect"}
        {row.fix && (
          <>
            {" · fix "}
            <span className="mono ver-new">{row.fix}</span>
          </>
        )}
      </span>
    </div>
  );
}
