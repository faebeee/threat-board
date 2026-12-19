import { RING_RADIUS, RINGS, round, type RingsLayout } from "../model/rings";

export interface MiniRingsProps {
  layout: RingsLayout;
  /** What it shows, for screen readers: "Dependency rings of acme-web: 7 vulnerable packages". */
  label: string;
}

/**
 * A project's dependency rings in small, as a picture (DESIGN_SPEC.md §16.4 "Projects"): every package a speck on the
 * ring of its depth, and every finding a dot in its severity's colour with the line of packages that pulls it in.
 */
export function MiniRings({ layout, label }: MiniRingsProps) {
  return (
    <svg className="mini-rings" viewBox="-1.1 -1.1 2.2 2.2" role="img" aria-label={label}>
      {RINGS.map((ring) => (
        <circle key={ring} className="mini-band" data-ring={ring} r={RING_RADIUS[ring]} />
      ))}
      <circle className="mini-edge" r={1.02} />
      {layout.dots.map((d) => (
        <circle key={d.key} className="mini-dot" data-ring={d.ring} cx={round(d.x)} cy={round(d.y)} r={0.012} />
      ))}
      {layout.findings.map((f) => (
        <g key={f.row.key} className="mini-finding" data-level={f.row.severity} data-act={f.row.tier === "act" || undefined}>
          <polyline points={[{ x: 0, y: 0 }, ...f.nodes, f].map((p) => `${round(p.x)},${round(p.y)}`).join(" ")} />
          {f.nodes.map((n) => (
            <circle key={n.name} className="mini-node" cx={round(n.x)} cy={round(n.y)} r={0.035} />
          ))}
          <circle className="mini-hit" cx={round(f.x)} cy={round(f.y)} r={0.065} />
        </g>
      ))}
      <circle className="mini-core" r={0.2} />
      <path className="mini-shield" d="M 0 -0.11 L 0.09 -0.078 L 0.09 0 C 0.09 0.065 0.045 0.104 0 0.123 C -0.045 0.104 -0.09 0.065 -0.09 0 L -0.09 -0.078 Z" />
    </svg>
  );
}
