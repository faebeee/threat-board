import { useMemo } from "react";
import type { InstalledPackage } from "@/shared/api";
import { actionTitle, fixCommand } from "@/features/packages";
import { folderLocation } from "@/shared/lib/folders";
import { ago, plural } from "@/shared/lib/format";
import { RATED_SEVERITIES, SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { Icon, SeverityChip, Sparkline, useCopy } from "@/shared/ui";
import { DependencyCloud } from "./DependencyCloud";
import { monogram } from "../model/globe";
import { severityBar, weekChange, type ProjectSummary } from "../model/projects";
import { buildRings } from "../model/rings";

export interface ProjectCardProps {
  project: ProjectSummary;
  /** Its installed packages, or null while they load. */
  installed: InstalledPackage[] | null;
  /** Opens a finding's details. */
  onOpen: (key: string) => void;
  /** Opens the project's detail screen. */
  onOpenProject: (folderId: string) => void;
}

/** Dots per card: enough to show how the packages spread, few enough for many cards. */
const CARD_DOTS = 400;

/**
 * One project on the overview (DESIGN_SPEC.md §16.4): its worst finding, its dependency helix in small, its open
 * findings by severity and how their count moved over two weeks, and the one thing to do next.
 */
export function ProjectCard({ project, installed, onOpen, onOpenProject }: ProjectCardProps) {
  const { folder, open, counts, worst, score, fresh, next, alsoFixes, trend } = project;
  const copy = useCopy();
  const layout = useMemo(() => buildRings({ installed, rows: open, lit: () => true, maxDots: CARD_DOTS }), [installed, open]);
  const command = next ? fixCommand(next) : null;
  const heading = `pc-${folder.id}`;
  const change = trend ? weekChange(trend) : null;
  const total = open.length;
  const bar = severityBar(counts);

  return (
    <article className="pc" data-level={worst ?? undefined} aria-labelledby={heading}>
      <div className="pc-head">
        <svg className="pc-emblem" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 2.5 35.2 11.25v17.5L20 37.5 4.8 28.75v-17.5z" />
          <text x="20" y="24.5" textAnchor="middle">
            {monogram(folder.name)}
          </text>
        </svg>
        <div className="pc-title">
          <h3 id={heading}>
            {folder.name}
            {folder.importance !== "normal" && <span className="badge">{folder.importance === "critical" ? "Critical project" : "Low importance"}</span>}
            {fresh > 0 && <span className="pc-new">{fresh} new</span>}
          </h3>
          <span className="meta mono">{folderLocation(folder)}</span>
        </div>
        {worst && (
          <SeverityChip level={worst}>
            {SEVERITY_SHORT[worst]}
            {score !== null && <span className="chain-score">{score.toFixed(1)}</span>}
          </SeverityChip>
        )}
      </div>

      <div className="pc-body">
        <div className="pc-cloud">
          <DependencyCloud name={folder.name} layout={layout} compact label={`Dependency helix of ${folder.name}: ${plural(total, "vulnerable package")}`} />
        </div>
        <div className="pc-facts">
          <div className="pc-counts">
            <svg className="pc-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
              <rect className="pc-bar-bg" width="100" height="6" />
              {bar.map((b) => (
                <rect key={b.level} data-level={b.level} x={b.x} width={b.width} height="6" />
              ))}
            </svg>
            <span>
              <strong>{total === 0 ? "Nothing open" : `${total} open`}</strong>
              {RATED_SEVERITIES.filter((s) => counts[s] > 0).map((s) => (
                <span key={s} className="pc-count" data-level={s}>
                  {" · "}
                  {counts[s]} {SEVERITY_LABEL[s].toLowerCase()}
                </span>
              ))}
            </span>
          </div>
          <div className="pc-trend">
            <div className="stack tight">
              <span className="section-label">Last 14 days</span>
              <span className="pc-change" data-tone={change?.tone}>
                {change ? change.text : "Loading…"}
              </span>
            </div>
            {trend && change && (
              <Sparkline values={trend} tone={change.tone} label={`Open findings over the last 14 days: ${trend[0]} to ${trend[trend.length - 1]}`} />
            )}
          </div>
          <span className="meta">
            {plural(folder.packageCount, "package")} · {plural(folder.lockfiles.length, "lockfile")}
            {folder.lastScan > 0 && ` · checked ${ago(folder.lastScan)}`}
          </span>
        </div>
      </div>

      {next ? (
        <div className="pc-next">
          <div className="pc-step">
            <span className="pc-when" data-act={next.tier === "act" || undefined}>
              {next.tier === "act" ? "Act now" : "Next"}
            </span>
            <span className="pc-what">{actionTitle(next)}</span>
            <span className="meta">
              {next.reason}
              {alsoFixes.length > 0 && ` · also fixes ${alsoFixes.join(", ")}`}
            </span>
          </div>
          {command ? (
            <button className="btn small primary" title={command} onClick={() => void copy(command)}>
              Copy fix
            </button>
          ) : (
            <button className="btn small" onClick={() => onOpen(next.key)}>
              Show the fix
            </button>
          )}
        </div>
      ) : (
        <p className="pc-clear">
          <Icon name="check" size={14} /> Every installed package was checked and none is vulnerable.
        </p>
      )}

      <div className="pc-foot">
        <span className="meta">{total > 1 ? `${plural(total - 1, "more finding")} in the project` : ""}</span>
        <button className="link-btn" onClick={() => onOpenProject(folder.id)}>
          Open {folder.name}
        </button>
      </div>
    </article>
  );
}
