import { useMemo } from "react";
import { api, chooseSaveFile, useSnapshot } from "@/shared/api";
import { Panel, useAction, useToast } from "@/shared/ui";
import { ThreatHistory } from "./ThreatHistory";
import { useThreatHistories } from "../hooks/useThreatHistories";
import { combine } from "../model/threatHistory";

/**
 * The threat level and open findings of all projects together over time (DESIGN_SPEC.md §16.4 "Threat over time"),
 * with a button that saves the weekly report.
 */
export function ThreatTrend({ className }: { /** Places the panel in the overview's grid. */ className?: string }) {
  const { folders } = useSnapshot();
  const histories = useThreatHistories();
  const run = useAction();
  const toast = useToast();
  const points = useMemo(() => (histories ? combine(histories, new Map(folders.map((f) => [f.id, f.name]))) : null), [histories, folders]);
  const save = () =>
    run(
      chooseSaveFile(`security-report-${new Date().toISOString().slice(0, 10)}.md`, { name: "Markdown", extensions: ["md"] }).then(async (path) => {
        if (!path) return;
        await api.saveWeeklyReport(path);
        toast(`Saved ${path.split(/[\\/]/).pop() ?? path}`);
      }),
    );
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Threat over time</Panel.Title>
          <span className="meta">All projects: the worst level of any of them, and their open findings added up</span>
        </div>
        <span className="spacer" />
        <button className="btn small" onClick={save}>
          Save weekly report
        </button>
      </Panel.Header>
      <Panel.Body className="padded">
        <ThreatHistory project="all projects" points={points} />
      </Panel.Body>
    </Panel>
  );
}
