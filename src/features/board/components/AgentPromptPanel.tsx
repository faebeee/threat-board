import { useState } from "react";
import type { Folder, PromptScope } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { EmptyState, Panel, ToggleGroup, useCopy } from "@/shared/ui";
import { useAgentPrompt } from "../hooks/useAgentPrompt";

export interface AgentPromptPanelProps {
  folder: Folder;
}

/**
 * A prompt for a coding agent that asks it to fix the project's open findings, ready to copy: what each finding is,
 * where it is, how to fix it and how to work. The app sends it nowhere.
 */
export function AgentPromptPanel({ folder }: AgentPromptPanelProps) {
  const [scope, setScope] = useState<PromptScope>("urgent");
  const { prompt, error } = useAgentPrompt(folder.id, scope);
  const copy = useCopy();
  const empty = prompt !== null && prompt.packages + prompt.risks === 0;

  return (
    <Panel className="pj-prompt">
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Prompt for your agent</Panel.Title>
          <span className="meta">
            Paste it into your coding agent to have it fix {folder.name} on a new branch.
            {prompt && !empty && ` Covers ${plural(prompt.packages, "vulnerable package")} and ${plural(prompt.risks, "other risk")}.`}
          </span>
        </div>
        <span className="spacer" />
        <ToggleGroup label="Findings to fix" value={scope} onChange={setScope}>
          <ToggleGroup.Item value="urgent">Urgent</ToggleGroup.Item>
          <ToggleGroup.Item value="all">Everything open</ToggleGroup.Item>
        </ToggleGroup>
        <button className="btn primary" disabled={!prompt || empty} onClick={() => prompt && void copy(prompt.text)}>
          Copy prompt
        </button>
      </Panel.Header>
      <Panel.Body className="padded">
        {error ? (
          <p className="hint">The prompt could not be written: {error}</p>
        ) : !prompt ? (
          <p className="hint">Writing the prompt…</p>
        ) : empty ? (
          <EmptyState>
            <EmptyState.Text>
              {scope === "urgent"
                ? `Nothing urgent to fix in ${folder.name}. Choose Everything open to include the rest.`
                : `Nothing to fix in ${folder.name}.`}
            </EmptyState.Text>
          </EmptyState>
        ) : (
          // Focusable so the prompt can be scrolled and read from the keyboard.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          <pre className="agent-prompt" tabIndex={0} aria-label={`Prompt for ${folder.name}`}>
            {prompt.text}
          </pre>
        )}
      </Panel.Body>
    </Panel>
  );
}
