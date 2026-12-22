import { useId, type KeyboardEvent } from "react";
import { plural } from "@/shared/lib/format";
import { SEVERITY_LABEL } from "@/shared/lib/severity";
import { monogram } from "../model/globe";
import {
  arcPath,
  BAND,
  CORE_RADIUS,
  polar,
  RING_LABEL,
  RING_RADIUS,
  RINGS,
  round,
  SCALE_RADIUS,
  worstSeverity,
  type RingFinding,
  type RingProject,
  type RingsLayout,
} from "../model/rings";

export interface DependencyRingsProps {
  /** What the rings show: the project in the middle, or "all projects" for a cluster. */
  name: string;
  layout: RingsLayout;
  /** Opens a finding's details. */
  onOpen: (key: string) => void;
  /** Called with a project of the cluster when its emblem is chosen. Without it the emblems are pictures. */
  onProject?: (id: string) => void;
  /** The project in focus, whose emblem is pressed. */
  selected?: string | null;
  /** Says what a project's emblem stands for, such as its package and finding counts. */
  describe?: (project: RingProject) => string;
}

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);
/** With this few findings every package on their chains is named; with more, only the one pointed at. */
const NAME_CHAINS = 6;

/**
 * Rings of dependencies (DESIGN_SPEC.md §16.13, §16.5 "Flat"): the project, or a cluster of projects, in the middle,
 * then one ring per depth. Each vulnerable package is a dot in its severity's colour, with a line through the packages
 * that pull it in, from each project that has it, and a mark on the outer scale. A finding is a button that opens its
 * details; with `onProject`, so is each emblem of the cluster.
 */
export function DependencyRings({ name, layout, onOpen, onProject, selected = null, describe }: DependencyRingsProps) {
  const { counts, vulnerable, dots, findings, projects } = layout;
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const extent = Math.max(0.2, ...projects.map((p) => Math.hypot(p.x, p.y) + p.r + 0.05));
  // Several rings can share a page, so each needs its own gradient id.
  const sweep = `rings-sweep-${useId().replace(/[^\w-]/g, "")}`;
  const ringTitle = (ring: (typeof RINGS)[number]) =>
    `${RING_LABEL[ring]}: ${counts ? plural(counts[ring], "package") : "loading"}, ${vulnerable[ring]} vulnerable`;
  const summary = RINGS.map(ringTitle).join(". ");

  return (
    <svg
      className="rings"
      viewBox="-1.1 -1.1 2.2 2.2"
      role="group"
      aria-label={`Dependency rings of ${name}. ${summary}.`}
      data-named={findings.length <= NAME_CHAINS || undefined}
    >
      <defs>
        <radialGradient id={sweep} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse">
          <stop className="sweep-stop" offset="0.2" stopOpacity="0" />
          <stop className="sweep-stop" offset="1" stopOpacity="0.14" />
        </radialGradient>
      </defs>

      <g className="ring-scale" aria-hidden="true">
        <circle r={SCALE_RADIUS + 0.035} className="ring-edge" />
        {TICKS.map((deg) => {
          const a = (deg * Math.PI) / 180;
          const from = polar(SCALE_RADIUS - (deg % 30 === 0 ? 0.03 : 0.015), a);
          const to = polar(SCALE_RADIUS + 0.015, a);
          return <line key={deg} x1={round(from.x)} y1={round(from.y)} x2={round(to.x)} y2={round(to.y)} data-major={deg % 30 === 0 || undefined} />;
        })}
      </g>

      {RINGS.map((ring) => (
        <circle key={ring} className="ring-band" data-ring={ring} r={RING_RADIUS[ring]} strokeWidth={BAND * 2}>
          <title>{ringTitle(ring)}</title>
        </circle>
      ))}

      <g className="ring-sweep" aria-hidden="true">
        <path d={`M 0 0 L 0 -${SCALE_RADIUS} ${arcPath(SCALE_RADIUS, 0, 0.7).replace(/^M [^A]+/, "")} Z`} fill={`url(#${sweep})`} />
      </g>

      <g className="ring-dots" aria-hidden="true">
        {dots.map((d) => (
          <circle key={d.key} cx={round(d.x)} cy={round(d.y)} r={d.ring === "direct" ? 0.009 : 0.006} data-ring={d.ring} />
        ))}
      </g>

      <g className="ring-labels" aria-hidden="true">
        {RINGS.map((ring) => (
          <text key={ring} y={-(RING_RADIUS[ring] + BAND + 0.012)} textAnchor="middle">
            {RING_LABEL[ring].toUpperCase()}
            {counts && ` · ${counts[ring].toLocaleString("en")}`}
          </text>
        ))}
      </g>

      <g aria-hidden="true">
        {findings.map((f) => (
          <path
            key={f.row.key}
            className="ring-arc"
            data-level={f.row.severity}
            data-lit={f.lit || undefined}
            d={arcPath(SCALE_RADIUS, f.angle - 0.07, f.angle + 0.07)}
          />
        ))}
      </g>

      {findings.map((f) => (
        <Finding key={f.row.key} finding={f} where={projects.length > 1 ? f.folderIds.map((id) => names.get(id) ?? id) : []} onOpen={() => onOpen(f.row.key)} />
      ))}

      <circle r={round(extent)} className="ring-core-glow" aria-hidden="true" />
      {projects.length === 0 ? (
        <g aria-hidden="true">
          <Emblem letters={monogram(name)} level={worstSeverity(findings.filter((f) => f.lit).map((f) => f.row))} />
        </g>
      ) : (
        projects.map((p) => {
          const title = describe ? `${p.name}: ${describe(p)}` : p.name;
          const emblem = (
            <>
              <title>{title}</title>
              <Emblem letters={p.machine ? "PC" : p.monogram} level={p.level} />
            </>
          );
          const at = `translate(${round(p.x)} ${round(p.y)}) scale(${round(p.r / CORE_RADIUS)})`;
          if (p.machine || !onProject) {
            return (
              <g key={p.id} className="ring-project" transform={at} role="img" aria-label={title}>
                {emblem}
              </g>
            );
          }
          const choose = () => onProject(p.id);
          return (
            <g
              key={p.id}
              className="ring-project"
              transform={at}
              role="button"
              tabIndex={0}
              aria-label={title}
              aria-pressed={p.id === selected}
              data-selected={p.id === selected || undefined}
              onClick={choose}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  choose();
                }
              }}
            >
              {emblem}
            </g>
          );
        })
      )}
    </svg>
  );
}

/** A project's emblem at the size of one drawn alone: a disc ringed in its worst severity, a shield and its letters. */
function Emblem({ letters, level }: { letters: string; level?: string }) {
  return (
    <g className="ring-core">
      <circle r={CORE_RADIUS} className="ring-core-disc" data-level={level} />
      <path className="ring-shield" d="M 0 -0.085 L 0.07 -0.06 L 0.07 0.0 C 0.07 0.05 0.035 0.08 0 0.095 C -0.035 0.08 -0.07 0.05 -0.07 0 L -0.07 -0.06 Z" />
      <text y={0.016} textAnchor="middle">
        {letters}
      </text>
    </g>
  );
}

/** One finding: its line from each project, the packages on it, its dot and its name. */
function Finding({ finding: f, where, onOpen }: { finding: RingFinding; where: string[]; onOpen: () => void }) {
  const right = f.x >= 0;
  const version = f.row.installs[0]?.version ?? "";
  const [from, ...others] = f.origins;
  const points = [from, ...f.nodes, f].map((p) => `${round(p.x)},${round(p.y)}`).join(" ");
  // Every other project that has it joins the first package on the chain, or the dot itself.
  const join = f.nodes[0] ?? f;
  const path = [...f.via, f.row.name].join(" › ");
  const by = where.length > 0 ? where[0] : "the project";
  const label = `${f.row.name} ${version}, ${SEVERITY_LABEL[f.row.severity].toLowerCase()}${f.via.length ? `, pulled in by ${path}` : `, declared by ${by}`}${where.length > 1 ? `, in ${where.join(", ")}` : where.length === 1 ? `, in ${where[0]}` : ""}`;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  };
  return (
    <g
      className="ring-finding"
      data-level={f.row.severity}
      data-lit={f.lit || undefined}
      data-act={f.row.tier === "act" || undefined}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <title>{label}</title>
      <polyline className="ring-chain" points={points} />
      {others.map((o) => (
        <line key={`${o.x},${o.y}`} className="ring-chain" data-shared x1={round(o.x)} y1={round(o.y)} x2={round(join.x)} y2={round(join.y)} />
      ))}
      {f.nodes.map((n) => (
        <g key={n.name} className="ring-node">
          <circle cx={round(n.x)} cy={round(n.y)} r={0.011} />
          <text className="ring-node-label" x={round(n.x)} y={round(n.y - 0.025)} textAnchor="middle">
            {n.name}
          </text>
        </g>
      ))}
      {f.skipped > 0 && (
        <text className="ring-node-label" x={round((f.nodes[0].x + f.nodes[1].x) / 2)} y={round((f.nodes[0].y + f.nodes[1].y) / 2 + 0.04)} textAnchor="middle">
          +{f.skipped}
        </text>
      )}
      {f.row.tier === "act" && <circle className="ring-pulse" cx={round(f.x)} cy={round(f.y)} r={0.03} />}
      <circle className="ring-hit" cx={round(f.x)} cy={round(f.y)} r={0.05} />
      <circle className="ring-dot" cx={round(f.x)} cy={round(f.y)} r={0.022} />
      <text className="ring-name" x={round(f.x + (right ? 0.04 : -0.04))} y={round(f.y + 0.014)} textAnchor={right ? "start" : "end"}>
        {f.row.name} <tspan className="ring-version">{version}</tspan>
      </text>
    </g>
  );
}
