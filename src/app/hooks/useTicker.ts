import { useEffect, useState } from "react";

/** Renders again every `ms`, so relative times such as "5 minutes ago" stay true while the window is open. */
export function useTicker(ms = 30_000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(timer);
  }, [ms]);
}
