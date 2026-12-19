import { fixCommand } from "@/features/packages";
import { EmptyState, NewBadge, SeverityChip, useCopy } from "@/shared/ui";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { topScore } from "../model/projects";
import type { RingFinding } from "../model/rings";

export interface ChainFindingsProps {
  /** The project's name, where each chain starts. */
  project: string;
  /** The findings, in the order to list them. */
  findings: RingFinding[];
  newKeys: ReadonlySet<string>;
  onOpen: (key: string) => void;
}

/**
 * The project's findings as a list beside the rings: severity, the installed and fixed versions, the chain of
 * packages that pulls each one in, and why it is ranked as it is. Each opens its details, where the fix is, and one
 * with an upgrade command can copy it straight away.
 */
export function ChainFindings({ project, findings, newKeys, onOpen }: ChainFindingsProps) {
  const copy = useCopy();
  if (findings.length === 0) {
    return (
      <EmptyState allClear>
        <EmptyState.Title>No open findings</EmptyState.Title>
        <EmptyState.Text>Every installed package of {project} was checked and none is vulnerable.</EmptyState.Text>
      </EmptyState>
    );
  }
  return (
    <ul className="chain-list" aria-label="Findings">
      {findings.map(({ row, via, lit }) => {
        const version = row.installs[0]?.version;
        const score = topScore(row);
        const command = fixCommand(row);
        return (
          <li key={row.key} className="chain-item">
            <button
              className="chain-card"
              data-level={row.severity}
              data-dim={!lit || undefined}
              data-act={command ? true : undefined}
              onClick={() => onOpen(row.key)}
            >
              <span className="chain-head">
                <SeverityChip level={row.severity}>
                  {SEVERITY_SHORT[row.severity]}
                  {score !== null && <span className="chain-score">{score.toFixed(1)}</span>}
                </SeverityChip>
                <strong className="mono">{row.name}</strong>
                {newKeys.has(row.key) && <NewBadge />}
                <span className="spacer" />
                <span className="mono chain-versions">
                  {version}
                  {row.fix && (
                    <>
                      {" → "}
                      <span className="chain-fix">{row.fix}</span>
                    </>
                  )}
                </span>
              </span>
              <span className="chain-path mono">
                <span className="sr">Path: </span>
                {[project, ...via, row.name].map((step, i, all) => (
                  <span key={`${i}-${step}`} data-last={i === all.length - 1 || undefined}>
                    {step}
                  </span>
                ))}
              </span>
              <span className="chain-why">{row.reason}</span>
            </button>
            {command && (
              <button className="btn small chain-copy" title={command} aria-label={`Copy fix for ${row.name}`} onClick={() => void copy(command)}>
                Copy fix
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
