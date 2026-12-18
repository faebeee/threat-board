import type { PackageRow } from "@/shared/api";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { SeverityChip } from "@/shared/ui";

export interface SphereTipProps {
  row: PackageRow;
  /** The name of the row's project. */
  project: string;
  /** Where the dot is, in pixels of the sphere's stage. */
  x: number;
  y: number;
}

/** The tooltip over a lit dot of the exposure sphere: severity, package, project, path and fix. */
export function SphereTip({ row, project, x, y }: SphereTipProps) {
  return (
    <div className="sphere-tip" role="tooltip" ref={(node) => node?.style.setProperty("translate", `${Math.round(x + 14)}px ${Math.round(y - 20)}px`)}>
      <span className="row">
        <SeverityChip level={row.severity}>{SEVERITY_SHORT[row.severity]}</SeverityChip>
        <strong className="mono">
          {row.name} {row.installs[0]?.version}
        </strong>
      </span>
      <span className="meta">
        {project} · {row.direct ? "direct" : "indirect"}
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
