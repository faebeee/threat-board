import { useEffect, useState } from "react";
import { api, useSnapshot, type AgentPrompt, type PromptScope } from "@/shared/api";
import { errorText } from "@/shared/lib/format";

/** The prompt for a coding agent, or why it could not be written; both null while it loads. */
export interface AgentPromptState {
  prompt: AgentPrompt | null;
  error: string | null;
}

/** Loads the prompt that asks a coding agent to fix a project, and again whenever the board changes. */
export function useAgentPrompt(folderId: string, scope: PromptScope): AgentPromptState {
  const snapshot = useSnapshot();
  const [state, setState] = useState<{ for: string; value: AgentPromptState } | null>(null);
  const request = `${folderId}|${scope}`;
  useEffect(() => {
    let current = true;
    api.agentPrompt(folderId, scope).then(
      (prompt) => current && setState({ for: request, value: { prompt, error: null } }),
      (e: unknown) => current && setState({ for: request, value: { prompt: null, error: errorText(e) } }),
    );
    return () => {
      current = false;
    };
  }, [folderId, scope, request, snapshot]);
  // A prompt loaded for another project or scope is not this one's.
  return state && state.for === request ? state.value : { prompt: null, error: null };
}
