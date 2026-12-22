import { NewBadge } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import { monogram } from "../model/globe";
import { buildPaths, dotGrid, DOTS_WIDE, packagesPerDot, type PathRow } from "../model/paths";
import { RING_LABEL, RINGS, worstSeverity, type RingFinding, type RingsLayout } from "../model/rings";

export interface DependencyPathsProps {
  /** The project every path starts from. */
  name: string;
  /** Its packages by depth, as the rings lay them out. */
  layout: RingsLayout;
  /** The findings, in the order to list them. */
  findings: RingFinding[];
  newKeys: ReadonlySet<string>;
  /** Opens a finding's details. */
  onOpen: (key: string) => void;
}

/** The height of one row, as `.path-row` in features.css sets it. */
const ROW = 44;
/** The width of the fan of lines from the project to the rows, as `.paths-fan` sets it. */
const FAN = 56;
/** The project stands at the middle of the first rows, so it is in view when the list is long. */
const SHOWN = 7;

/**
 * The project's findings as paths (DESIGN_SPEC.md §16.13), read from left to right: one column per depth with a dot
 * for every installed package, and under them one row per finding with a line from the project through the packages
 * that pull it in, ending at the vulnerable one with its score and fixed version. Each row opens its finding.
 */
export function DependencyPaths({ name, layout, findings, newKeys, onOpen }: DependencyPathsProps) {
  const rows = buildPaths(findings);
  const perDot = layout.counts ? packagesPerDot(layout.counts) : 1;
  const grids = RINGS.map((ring) =>
    dotGrid(
      layout.counts?.[ring] ?? 0,
      rows.filter((r) => r.ring === ring).map((r) => r.row.severity),
      perDot,
    ),
  );
  const high = Math.max(1, ...grids.map((g) => g.rows));
  const middle = (Math.min(rows.length, SHOWN) * ROW) / 2;

  return (
    <div className="paths" role="group" aria-label={`How vulnerable packages get into ${name}`}>
      <ul className="paths-depths" aria-label="Packages by depth">
        {RINGS.map((ring, i) => (
          <li key={ring} data-ring={ring}>
            <span className="section-label">{RING_LABEL[ring]}</span>
            <span className="paths-count">
              <strong>{layout.counts ? layout.counts[ring].toLocaleString("en-US") : "…"}</strong>
              {layout.vulnerable[ring] > 0 && <span>{layout.vulnerable[ring]} vulnerable</span>}
            </span>
            <svg className="paths-dots" viewBox={`0 0 ${DOTS_WIDE} ${high}`} aria-hidden="true">
              <path d={grids[i].path} />
              {grids[i].vulnerable.map((d) => (
                <circle key={d.x + d.y * DOTS_WIDE} cx={d.x} cy={d.y} r="0.45" data-level={d.level} />
              ))}
            </svg>
          </li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="hint paths-quiet">Nothing to trace: no open finding in {name}.</p>
      ) : (
        <div className="paths-rows">
          <svg className="paths-fan" width={FAN} height={rows.length * ROW} aria-hidden="true">
            {/* The most urgent line is drawn last, over the others. */}
            {[...rows.entries()].reverse().map(([i, r]) => {
              const y = i * ROW + ROW / 2;
              return (
                <path
                  key={r.row.key}
                  className="path-line"
                  d={`M22 ${middle} C${FAN - 8} ${middle} 26 ${y} ${FAN} ${y}`}
                  data-level={r.row.severity}
                  data-act={r.row.tier === "act" || undefined}
                  data-ring={r.ring}
                  data-dim={!r.lit || undefined}
                />
              );
            })}
            <circle className="paths-core" cx="22" cy={middle} r="19" data-level={worstSeverity(rows.filter((r) => r.lit).map((r) => r.row))} />
            <text x="22" y={middle} dy="0.36em">
              {monogram(name)}
            </text>
          </svg>
          <ul aria-label={`Paths to ${plural(rows.length, "finding")}`}>
            {rows.map((r) => (
              <li key={r.row.key}>
                <PathButton path={r} fresh={newKeys.has(r.row.key)} onOpen={() => onOpen(r.row.key)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {perDot > 1 && <p className="hint paths-scale">One dot is {plural(perDot, "package")}; a vulnerable one has its own.</p>}
    </div>
  );
}

function PathButton({ path, fresh, onOpen }: { path: PathRow; fresh: boolean; onOpen: () => void }) {
  const { row, ring, steps, lit, score, label } = path;
  const act = row.tier === "act";
  // A package in the same column as the finding stands in front of its name; the others have a place of their own.
  const before = steps.filter((s) => s.ring !== ring);
  const parent = steps.find((s) => s.ring === ring);
  return (
    <button
      className="path-row"
      data-level={row.severity}
      data-ring={ring}
      data-act={act || undefined}
      data-dim={!lit || undefined}
      title={label}
      aria-label={`${label}${row.fix ? `, fixed in ${row.fix}` : ""}${fresh ? ", new" : ""}`}
      onClick={onOpen}
    >
      <span className="path-track" />
      {before.map((s) => (
        <span key={s.ring} className="path-step mono" data-ring={s.ring}>
          {s.name}
        </span>
      ))}
      <span className="path-end" data-ring={ring}>
        <span className="path-name">
          {parent && <span className="path-parent mono">{parent.name} ›</span>}
          <strong className="mono">{row.name}</strong>
          {fresh && <NewBadge />}
        </span>
        <span className="path-fix">
          {score !== null && <span className="path-score">{score.toFixed(1)}</span>}
          {row.fix && (
            <span>
              fix <span className="mono chain-fix">{row.fix}</span>
            </span>
          )}
        </span>
      </span>
      {act && ring === "direct" && (
        <span className="path-why">
          <strong>Act now</strong> {row.reason}
        </span>
      )}
    </button>
  );
}
