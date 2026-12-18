/** How soon something needs attention (DESIGN_SPEC.md §9). Used by the intel stream, badges and the threat level. */
export type Band = "act" | "today" | "week" | "fyi";

export const BAND_LABEL: Record<Band, string> = { act: "Act now", today: "Today", week: "This week", fyi: "FYI" };

/** Bands in the order the stream shows them, most urgent first. */
export const BANDS: Band[] = ["act", "today", "week", "fyi"];
