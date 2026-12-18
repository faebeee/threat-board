import { useEffect, useState } from "react";
import { api, useSnapshot, type Briefing } from "@/shared/api";
import { useToast } from "@/shared/ui";
import { errorText } from "@/shared/lib/format";

/** One kept briefing with its sections. Undefined while it loads, null if there is none with that id. */
export function useBriefing(id: string | null): Briefing | null | undefined {
  const written = useSnapshot().summary?.at ?? 0;
  const toast = useToast();
  const [loaded, setLoaded] = useState<{ id: string; briefing: Briefing | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let current = true;
    api.briefing(id).then(
      (briefing) => current && setLoaded({ id, briefing }),
      (e: unknown) => current && (setLoaded({ id, briefing: null }), toast(errorText(e), "error")),
    );
    return () => {
      current = false;
    };
  }, [id, written, toast]);
  if (!id) return null;
  return loaded?.id === id ? loaded.briefing : undefined;
}
