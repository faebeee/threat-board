import { useEffect, useState } from "react";
import { api, useSnapshot, type Trend } from "@/shared/api";

/** Each project's open findings over the last two weeks; null until loaded, and again after each check. */
export function useTrends(): Trend[] | null {
  const { lastCheck, changes } = useSnapshot();
  const [trends, setTrends] = useState<Trend[] | null>(null);
  useEffect(() => {
    let current = true;
    api.trends().then(
      (list) => current && setTrends(list),
      () => current && setTrends(null),
    );
    return () => {
      current = false;
    };
  }, [lastCheck, changes.since]);
  return trends;
}
