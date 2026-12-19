import { useMemo } from "react";
import { useSnapshot } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { MACHINE_ID } from "@/shared/lib/folders";
import { Icon } from "@/shared/ui";
import { DependencyRings } from "./DependencyRings";
import { useInventory } from "../hooks/useInventory";
import { findingsLine, litBy, mapProjects, type MapFilter } from "../model/exposureMap";
import { buildCluster } from "../model/rings";

export interface FlatMapProps {
  /** The project in focus, drawn alone and large. Null for all projects. */
  scope: string | null;
  /** Which findings are lit. */
  filter: MapFilter;
  /** Findings new since the board was last marked as seen, for the "new" filter. */
  newKeys: ReadonlySet<string>;
  onOpen: (key: string) => void;
  /** Focuses on a project, or on all of them again with null. */
  onScope: (folderId: string | null) => void;
}

/**
 * The exposure map laid flat (DESIGN_SPEC.md §16.5 "Flat"): one set of dependency rings for every project, the same
 * rings as the project page, with the projects' emblems clustered in the middle and each finding lit as on the globe.
 * An emblem focuses on its project; a finding opens its details.
 */
export function FlatMap({ scope, filter, newKeys, onOpen, onScope }: FlatMapProps) {
  const { folders, packages, machine, settings } = useSnapshot();
  const inventory = useInventory();
  const projects = useMemo(() => mapProjects(folders, machine, settings.machine), [folders, machine, settings.machine]);
  const focused = scope ? projects.find((p) => p.id === scope) : undefined;
  const shown = useMemo(
    () =>
      (focused ? [focused] : projects).map((p) => {
        const rows = packages.filter((r) => r.folderId === p.id && r.tier !== "dismissed");
        // Once the inventory is in, a project it does not list has no installed packages to draw.
        const installed = inventory ? (inventory.find((i) => i.folderId === p.id)?.packages ?? []) : null;
        return { project: p, rows, installed, findings: findingsLine(rows) };
      }),
    [projects, packages, inventory, focused],
  );
  const layout = useMemo(
    () =>
      buildCluster({
        projects: shown.map(({ project, rows, installed }) => ({ id: project.id, name: project.name, machine: project.id === MACHINE_ID, installed, rows })),
        lit: litBy(filter, newKeys),
      }),
    [shown, filter, newKeys],
  );
  const lines = new Map(shown.map((s) => [s.project.id, `${plural(s.project.packageCount, "package")} · ${s.findings}`]));

  return (
    <div className="flat-map">
      <div className="flat-head">
        {focused && (
          <button className="btn small" onClick={() => onScope(null)}>
            <Icon name="chevron" size={12} /> All projects
          </button>
        )}
        <ul className="flat-legend" aria-label="Projects in the middle">
          {layout.projects.map((p) => (
            <li key={p.id} data-level={p.level}>
              <span className="flat-mono" aria-hidden="true">
                {p.machine ? "PC" : p.monogram}
              </span>
              <strong>{p.name}</strong>
              <span className="meta">{lines.get(p.id)}</span>
            </li>
          ))}
        </ul>
      </div>
      <DependencyRings
        name={focused ? focused.name : "all projects"}
        layout={layout}
        onOpen={onOpen}
        onProject={(id) => onScope(id === scope ? null : id)}
        selected={scope}
        describe={(p) => `${lines.get(p.id) ?? ""}${p.machine ? "" : p.id === scope ? ". Show all projects" : ". Focus on it"}`}
      />
    </div>
  );
}
