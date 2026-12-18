import { createContext, useCallback, useContext } from "react";
import { errorText } from "@/shared/lib/format";

export type ToastTone = "info" | "error";
export type ShowToast = (text: string, tone?: ToastTone) => void;

export const ToastContext = createContext<ShowToast>(() => {});

/** How long a message stays, in milliseconds. Errors stay longer, so they can be read. */
export const TOAST_MS: Record<ToastTone, number> = { info: 1500, error: 5000 };

/** Shows a short message at the bottom of the window. */
export const useToast = (): ShowToast => useContext(ToastContext);

/** Copies text to the clipboard and says whether it worked. */
export function useCopy(): (text: string) => Promise<void> {
  const toast = useToast();
  return useCallback(
    (text: string) =>
      navigator.clipboard.writeText(text).then(
        () => toast("Copied"),
        () => toast("Could not copy", "error"),
      ),
    [toast],
  );
}

/**
 * Runs a backend call from an event handler. A failure is shown instead of being lost as an unhandled rejection.
 * Usage: `const run = useAction(); <button onClick={() => run(api.markSeen())}>`.
 */
export function useAction(): (call: Promise<unknown>) => void {
  const toast = useToast();
  return useCallback((call: Promise<unknown>) => void call.catch((e: unknown) => toast(errorText(e), "error")), [toast]);
}
