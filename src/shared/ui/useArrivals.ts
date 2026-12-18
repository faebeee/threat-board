import { useState } from "react";

interface Seen {
  key: string;
  ids: Set<string>;
  fresh: Set<string>;
}

/**
 * Which of `ids` were not there on the previous change of the list, for the "Arrive" motion (DESIGN_SPEC.md §16.11).
 * Nothing counts as new on the first render, so opening a screen doesn't animate everything.
 */
export function useArrivals(ids: string[]): Set<string> {
  const key = ids.join("\n");
  const [seen, setSeen] = useState<Seen>(() => ({ key, ids: new Set(ids), fresh: new Set() }));
  if (seen.key !== key) {
    // Adjusting state while rendering, as React recommends for values derived from the previous props.
    setSeen({ key, ids: new Set(ids), fresh: new Set(ids.filter((id) => !seen.ids.has(id))) });
  }
  return seen.fresh;
}
