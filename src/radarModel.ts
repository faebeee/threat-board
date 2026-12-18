import type { HealthState, Ring, Service } from "./api";

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "observability", label: "Observability" },
  { id: "messaging", label: "Messaging & email" },
  { id: "payments", label: "Payments & commerce" },
  { id: "data", label: "Data" },
  { id: "hosting", label: "Hosting & edge" },
  { id: "ci", label: "Code & CI" },
  { id: "auth", label: "Auth & identity" },
  { id: "ai", label: "AI" },
];
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

export const RINGS: { id: Ring; label: string; hint: string }[] = [
  { id: "code", label: "In code", hint: "Called from your code: SDKs and APIs" },
  { id: "runs", label: "Runs on", hint: "Hosting, databases, the edge" },
  { id: "ships", label: "Builds & ships", hint: "Source, CI, registries" },
];
export const RING_LABEL: Record<Ring, string> = { code: "IN CODE", runs: "RUNS ON", ships: "BUILDS & SHIPS" };
/** Ring radii as a share of the radar's width (110/230/350 of 840 in the design). */
export const RADIUS: Record<Ring, number> = { code: 13.1, runs: 27.4, ships: 41.7 };

export const STATE_LABEL: Record<HealthState | "none", string> = {
  operational: "Operational",
  degraded: "Degraded",
  incident: "Incident",
  unknown: "Status unknown",
  none: "Not monitored",
};
export const ORDER: Record<string, number> = { incident: 0, degraded: 1, unknown: 2, operational: 3, none: 4 };

export const stateOf = (s: Service): HealthState | "none" => s.health?.state ?? "none";
/** Nodes with no status feed are drawn dashed, like a status that can't be read. */
export const drawState = (s: Service) => (stateOf(s) === "none" ? "unknown" : stateOf(s));

export interface Placed {
  s: Service;
  x: number;
  y: number;
}

/** Sectors run clockwise from 12 o'clock; services share their sector's arc on their ring. */
export function place(list: Service[]): Placed[] {
  const out: Placed[] = [];
  CATEGORIES.forEach((c, sector) => {
    for (const ring of RINGS) {
      const group = list.filter((s) => (CATEGORY[s.category] ? s.category : "hosting") === c.id && s.ring === ring.id);
      const n = group.length;
      group.forEach((s, i) => {
        const pad = ring.id === "code" ? 12 : 7;
        const span = 45 - pad * 2;
        const deg = sector * 45 + pad + (n === 1 ? span / 2 : (span * i) / (n - 1));
        // Crowded arcs alternate slightly in and out so labels don't collide.
        const r = RADIUS[ring.id] + (n > 2 ? (i % 2 ? 2.4 : -2.4) : 0);
        const rad = ((deg - 90) * Math.PI) / 180;
        out.push({ s, x: 50 + r * Math.cos(rad), y: 50 + r * Math.sin(rad) });
      });
    }
  });
  return out;
}

