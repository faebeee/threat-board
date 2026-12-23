import { useCallback, useMemo, useRef, useState } from "react";
import { openExternal, useSnapshot, type PackageRow, type Service } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { MACHINE_ID } from "@/shared/lib/folders";
import { SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { affectedParts } from "@/features/services";
import { Icon, SeverityChip, useAction } from "@/shared/ui";
import { GlobeCanvas } from "./GlobeCanvas";
import { MapTip } from "./MapTip";
import { useInventory } from "../hooks/useInventory";
import { litBy, mapProjects, type MapFilter } from "../model/exposureMap";
import { buildGlobe, CROWDED, type Depth, type GlobeFinding } from "../model/globe";
import { satelliteKey, satellitesOf } from "../model/satellites";

export interface ExposureMapProps {
  /** The project in focus: the globe holds only it. Null for all projects. */
  scope: string | null;
  /** A check is running: the scanning line turns faster. */
  busy: boolean;
  /** Up to two findings that get a callout card, when the filter lights them. */
  callouts: PackageRow[];
  /** Which findings are lit. */
  filter: MapFilter;
  /** Findings new since the board was last marked as seen, for the "new" filter. */
  newKeys: ReadonlySet<string>;
  /** Watched services to show on a ring round the globe. */
  services?: Service[];
  onOpen: (key: string) => void;
  /** Focuses on a project, or on all of them again with null. */
  onScope: (folderId: string | null) => void;
}

const DEPTH: Record<Depth, string> = { direct: "Direct dependency", indirect: "Indirect dependency", dev: "Only for development" };

/**
 * The exposure globe (DESIGN_SPEC.md §16.5): every project a region of the globe, its packages spread out from it
 * by depth, and every open finding a lit dot. Zooming in names more; choosing a project morphs the globe into one
 * of that project alone. Your endpoints stand round it, each tied to its project. Findings and projects are also a list of buttons, for the keyboard and screen readers.
 */
export function ExposureMap({ scope, busy, callouts, filter, newKeys, services = [], onOpen, onScope }: ExposureMapProps) {
  const { folders: projects, packages, machine, settings, endpoints } = useSnapshot();
  const folders = useMemo(() => mapProjects(projects, machine, settings.machine), [projects, machine, settings.machine]);
  const inventory = useInventory();
  const run = useAction();
  // A globe of one project shows only its own endpoints and services.
  const satellites = satellitesOf(
    endpoints.filter((e) => !scope || e.folderId === scope),
    services.filter((s) => !scope || s.folderIds.includes(scope)),
  );
  const lit = useMemo(() => litBy(filter, newKeys), [filter, newKeys]);
  const globe = useMemo(() => buildGlobe({ projects: folders, packages, inventory, lit, focus: scope }), [folders, packages, inventory, lit, scope]);
  const [pointed, setPointed] = useState<string | null>(null);
  const [side, setSide] = useState<"left" | "right">("right");
  const [focusOn, setFocusOn] = useState<string | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLButtonElement>(null);
  const bottom = useRef<HTMLButtonElement>(null);

  const rows = useMemo(() => new Map(packages.map((p) => [p.key, p])), [packages]);
  const folderName = useCallback((id: string) => folders.find((f) => f.id === id)?.name ?? "", [folders]);
  const describe = (f: GlobeFinding) => {
    const row = rows.get(f.keys[0]);
    return `${f.name} ${row?.installs[0]?.version ?? ""}, ${SEVERITY_LABEL[f.severity].toLowerCase()}, ${f.folderIds.map(folderName).join(" and ")}`;
  };
  const shown = callouts
    .filter(lit)
    .filter((r) => globe.findings.some((f) => f.keys.includes(r.key)))
    .slice(0, 2);
  const cards = [top, bottom];
  const names = shown.map((r) => r.name).join("|");
  // The cards' refs never change, so the list only changes with the names.
  const leaders = useMemo(() => (names ? names.split("|").map((name, i) => ({ name, card: i === 0 ? top : bottom })) : []), [names]);

  const point = (id: string | null, x?: number) => {
    setPointed(id);
    if (x !== undefined) setSide(x > 0.62 ? "left" : "right");
  };
  const choose = (id: string) => {
    const [kind, rest] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
    if (kind === "finding") {
      const f = globe.findings.find((x) => x.name === rest);
      if (f) onOpen(f.keys[0]);
    } else if (kind === "project") {
      if (rest !== MACHINE_ID) onScope(rest === globe.focus ? null : rest);
    } else if (kind === "service") {
      const service = services.find((s) => s.id === rest);
      if (service) run(openExternal(service.url));
    } else if (kind === "endpoint") {
      const endpoint = endpoints.find((e) => e.id === rest);
      if (endpoint) run(openExternal(endpoint.url));
    } else {
      // A package that has a finding opens it; the others only show their tip.
      const dot = globe.dots.find((d) => d.key === rest);
      const row = dot && packages.find((p) => p.folderId === dot.folderId && p.name === dot.name && p.tier !== "dismissed");
      if (row) onOpen(row.key);
    }
  };

  const pointedFinding = pointed?.startsWith("finding:") ? globe.findings.find((f) => `finding:${f.name}` === pointed) : undefined;
  const pointedRow = pointedFinding && rows.get(pointedFinding.keys[0]);
  const pointedProject = pointed?.startsWith("project:") ? globe.projects.find((p) => `project:${p.id}` === pointed) : undefined;
  const pointedDot = pointed?.startsWith("dot:") ? globe.dots.find((d) => `dot:${d.key}` === pointed) : undefined;
  const pointedSatellite = satellites.find((s) => satelliteKey(s) === pointed);
  const pointedParts = affectedParts(
    services.find((s) => pointedSatellite?.kind === "service" && s.id === pointedSatellite.id && !s.error) ?? { affected: [] },
  );
  const focused = globe.projects.find((p) => p.id === globe.focus);

  const total = folders.reduce((s, f) => s + f.packageCount, 0);
  const where = focused ? focused.name : `${plural(projects.length, "project")}${folders.length > projects.length ? " and this computer" : ""}`;
  const count = focused ? focused.packages : total;
  const label = `Exposure globe: ${plural(count, "installed package")} in ${where}; ${plural(globe.findings.length, "vulnerable package")}`;

  return (
    <div className="map">
      <div className="map-stage" data-busy={busy || undefined}>
        <GlobeCanvas
          globe={globe}
          label={label}
          pointed={pointed}
          focusOn={focusOn}
          busy={busy}
          crowded={folders.length > CROWDED}
          callouts={leaders}
          satellites={satellites}
          tip={tip}
          onPoint={point}
          onPick={choose}
        />
        <div className="globe-tip" ref={tip}>
          {pointedFinding && pointedRow && (
            <MapTip level={pointedRow.severity} title={`${pointedRow.name} ${pointedRow.installs[0]?.version ?? ""}`} side={side}>
              {pointedFinding.folderIds.map(folderName).join(", ")} · {pointedRow.direct ? "direct" : "indirect"}
              {pointedRow.fix && (
                <>
                  {" · fix "}
                  <span className="mono ver-new">{pointedRow.fix}</span>
                </>
              )}
            </MapTip>
          )}
          {pointedProject && (
            <MapTip title={pointedProject.name} side={side}>
              {plural(pointedProject.packages, "package")} · {pointedProject.findings}
              {pointedProject.machine ? "" : pointedProject.id === globe.focus ? " · click for all projects" : " · click to focus on it"}
            </MapTip>
          )}
          {pointedDot && (
            <MapTip title={`${pointedDot.name} ${pointedDot.version}`} side={side}>
              {DEPTH[pointedDot.depth]} · {folderName(pointedDot.folderId)}
            </MapTip>
          )}
          {pointedSatellite && (
            <MapTip title={pointedSatellite.name} side={side}>
              {pointedSatellite.text}
              {pointedSatellite.folderIds.length > 0 && ` · ${pointedSatellite.folderIds.map(folderName).join(", ")}`} ·{" "}
              {pointedSatellite.kind === "endpoint" ? "click to open it" : "click for its status page"}
              {pointedParts && <span className="hint block">Affected: {pointedParts}</span>}
            </MapTip>
          )}
        </div>
        {focused && (
          <button className="btn small globe-back" onClick={() => onScope(null)}>
            <Icon name="chevron" size={12} /> All projects
          </button>
        )}
        {shown.map((row, i) => {
          const f = globe.findings.find((x) => x.keys.includes(row.key));
          return (
            <button
              key={row.key}
              ref={cards[i]}
              className="callout map-callout"
              data-at={i === 0 ? "top" : "bottom"}
              data-level={row.severity}
              onClick={() => onOpen(row.key)}
            >
              <span className="callout-head">
                <SeverityChip level={row.severity}>{SEVERITY_SHORT[row.severity]}</SeverityChip>
                {row.malware ? <span className="flag">Malware</span> : row.exploited && <span className="flag">Exploited</span>}
              </span>
              <strong className="mono">{row.name}</strong>
              <span className="callout-meta mono">
                {row.installs[0]?.version ?? ""}
                {row.fix ? (
                  <>
                    {" → "}
                    <span className="ver-new">{row.fix}</span>
                  </>
                ) : (
                  row.malware && " → remove"
                )}
                <span className="sans"> · {(f?.folderIds ?? [row.folderId]).map(folderName).join(", ")}</span>
              </span>
            </button>
          );
        })}
        <ul className="sr" aria-label="On the globe">
          {globe.findings.map((f) => (
            <li key={f.name}>
              <button
                onFocus={() => {
                  setPointed(`finding:${f.name}`);
                  setFocusOn(`finding:${f.name}`);
                }}
                onBlur={() => setPointed(null)}
                onClick={() => onOpen(f.keys[0])}
              >
                {describe(f)}
              </button>
            </li>
          ))}
          {globe.projects.map((p) => {
            const name = `${p.name}: ${plural(p.packages, "package")}, ${p.findings}`;
            return (
              <li key={p.id}>
                {p.machine ? (
                  <span role="img" aria-label={name} />
                ) : (
                  <button
                    aria-pressed={p.id === globe.focus}
                    onFocus={() => {
                      setPointed(`project:${p.id}`);
                      setFocusOn(`project:${p.id}`);
                    }}
                    onBlur={() => setPointed(null)}
                    onClick={() => onScope(p.id === globe.focus ? null : p.id)}
                  >
                    {name}
                  </button>
                )}
              </li>
            );
          })}
          {satellites.map((s) => (
            <li key={satelliteKey(s)}>
              <button
                onFocus={() => {
                  point(satelliteKey(s));
                  // Turns its first project to the front, so the line between them shows.
                  if (s.folderIds.length > 0) setFocusOn(`project:${s.folderIds[0]}`);
                }}
                onBlur={() => point(null)}
                onClick={() => choose(satelliteKey(s))}
              >
                {s.name}: {s.text}, {s.folderIds.map((id) => `${folderName(id)}, `)}
                {s.kind === "endpoint" ? "open it" : "open its status page"}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="map-foot">
        <span className="legend">
          <span className="key-dot" /> Package
        </span>
        <span className="legend">
          <span className="key-dot" data-level="critical" /> Vulnerable
        </span>
        {!focused && globe.findings.some((f) => f.folderIds.length > 1) && (
          <span className="legend">
            <span className="key-arc" /> Shared vulnerable package
          </span>
        )}
        {satellites.some((s) => s.kind === "endpoint") && (
          <span className="legend">
            <span className="key-triangle" /> Your endpoint
          </span>
        )}
        {services.length > 0 && (
          <span className="legend">
            <span className="key-diamond" /> Service
          </span>
        )}
        <span className="spacer" />
        <span className="hint">
          Drag to turn · scroll to zoom in for detail · {focused ? "click the project for all of them" : "click a project to focus on it"}
        </span>
      </div>
      {globe.findings.length === 0 && (
        <p className="map-calm">
          <Icon name="check" size={14} /> {calm(filter, packages)}
        </p>
      )}
    </div>
  );
}

/** What the map says when the filter lights nothing. */
function calm(filter: MapFilter, packages: PackageRow[]): string {
  if (filter === "act") return "Nothing to act on now";
  if (filter === "new") return "No new findings since you last looked";
  return `Nothing needs action · ${packages.length === 0 ? "no findings" : "all findings dismissed"}`;
}
