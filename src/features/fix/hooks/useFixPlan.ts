import { useEffect, useState } from "react";
import { api, type FixPlan } from "@/shared/api";
import { errorText } from "@/shared/lib/format";

/** Asks the backend how a finding would be fixed. */
export function useFixPlan(target: string): { plan: FixPlan | null; error: string } {
  const [state, setState] = useState<{ target: string; plan: FixPlan | null; error: string }>({ target, plan: null, error: "" });
  useEffect(() => {
    let current = true;
    api.fixPlan(target).then(
      (plan) => current && setState({ target, plan, error: "" }),
      (e: unknown) => current && setState({ target, plan: null, error: errorText(e) }),
    );
    return () => {
      current = false;
    };
  }, [target]);
  // A plan for another target is stale while the new one loads.
  return state.target === target ? state : { plan: null, error: "" };
}
