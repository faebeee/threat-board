import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { TOAST_MS, ToastContext, type ShowToast, type ToastTone } from "./toastContext";

/** Shows one short message at a time at the bottom of the window. Use it through `useToast`, `useCopy` or `useAction`. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const timer = useRef<number>(undefined);
  const show = useCallback<ShowToast>((text, tone = "info") => {
    setToast({ text, tone });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), TOAST_MS[tone]);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <ToastContext value={show}>
      {children}
      {toast && (
        <div className="toast" role={toast.tone === "error" ? "alert" : "status"} data-tone={toast.tone}>
          {toast.text}
        </div>
      )}
    </ToastContext>
  );
}
