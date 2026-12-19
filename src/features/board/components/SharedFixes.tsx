import type { Folder } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { SeverityChip } from "@/shared/ui";
import { monogram } from "../model/globe";
import type { SharedFix } from "../model/projects";

export interface SharedFixesProps {
  fixes: SharedFix[];
  /** The projects, one column each. */
  folders: Folder[];
  /** Opens a finding's details. */
  onOpen: (key: string) => void;
}

/**
 * "One fix, several projects" (DESIGN_SPEC.md §16.4): the vulnerable packages more than one project has, as a grid
 * of packages against projects, each with the version that fixes all of them.
 */
export function SharedFixes({ fixes, folders, onOpen }: SharedFixesProps) {
  if (fixes.length === 0) return <p className="hint">No vulnerable package is in more than one project.</p>;
  const shown = folders.filter((f) => fixes.some((x) => x.folderIds.includes(f.id)));
  return (
    <table className="shared">
      <thead>
        <tr>
          <th scope="col">Package</th>
          {shown.map((f) => (
            <th key={f.id} scope="col" className="shared-col">
              <abbr title={f.name}>{monogram(f.name)}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {fixes.map((x) => (
          <tr key={`${x.ecosystem}|${x.name}`} data-level={x.severity}>
            <th scope="row">
              <button className="shared-name" onClick={() => onOpen(x.keys[0])}>
                <SeverityChip level={x.severity}>{SEVERITY_SHORT[x.severity]}</SeverityChip>
                <span className="mono">{x.name}</span>
              </button>
              <span className="meta">
                {x.fix ? (
                  <>
                    <span className="mono ver-new">{x.fix}</span> fixes {plural(x.folderIds.length, "project")}
                  </>
                ) : (
                  `No fix yet in every project · ${plural(x.folderIds.length, "project")}`
                )}
              </span>
            </th>
            {shown.map((f) => {
              const has = x.folderIds.includes(f.id);
              return (
                <td key={f.id} className="shared-cell">
                  <span className="shared-dot" data-on={has || undefined} />
                  <span className="sr">{has ? `in ${f.name}` : `not in ${f.name}`}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
