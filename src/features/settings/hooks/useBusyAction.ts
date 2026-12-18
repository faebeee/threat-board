import { useState } from "react";
import { errorText } from "@/shared/lib/format";

/**
 * Runs one form action at a time and keeps its error next to the form that caused it.
 * `busy` and `error.at` name the form, so a page can have several.
 */
export function useBusyAction<Form extends string>() {
  const [busy, setBusy] = useState<Form | null>(null);
  const [error, setError] = useState<{ at: Form; text: string } | null>(null);

  async function run(at: Form, job: () => Promise<void>) {
    setBusy(at);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError({ at, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  }

  return { busy, error, run };
}
