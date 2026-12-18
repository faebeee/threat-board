import { useEffect, useState } from "react";
import { api, useSnapshot, type BriefingMeta } from "@/shared/api";
import { useToast } from "@/shared/ui";
import { errorText } from "@/shared/lib/format";

/**
 * The kept briefings that contain every word of `query`, newest first; null while the first answer is on its way.
 * Loads again when a new briefing is written.
 */
export function useBriefings(query: string): BriefingMeta[] | null {
  const written = useSnapshot().summary?.at ?? 0;
  const toast = useToast();
  const [list, setList] = useState<BriefingMeta[] | null>(null);
  useEffect(() => {
    let current = true;
    api.briefings(query.trim()).then(
      (l) => current && setList(l),
      (e: unknown) => current && (setList([]), toast(errorText(e), "error")),
    );
    return () => {
      current = false;
    };
  }, [query, written, toast]);
  return list;
}
