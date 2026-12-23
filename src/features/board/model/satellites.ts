/**
 * Your endpoints and the watched services round the exposure globe (DESIGN_SPEC.md §16.15). They stand on a ring just outside it that
 * does not turn with it, so one with a problem is always in view.
 */
import type { Endpoint, Service } from "@/shared/api";
import type { DotState } from "@/shared/ui";
import { describeEndpoint } from "@/features/endpoints";
import { describeService } from "@/features/services";
import type { Camera, Screen, Stage } from "./sphere";

/** The ring's radius, as a multiple of the globe's. */
export const ORBIT = 1.1;

/** An endpoint or a service as the globe shows it. */
export interface Satellite {
  kind: "endpoint" | "service";
  id: string;
  name: string;
  state: DotState;
  /** How it is doing, in words. */
  text: string;
  /** The projects it belongs to; the globe draws a line to each. */
  folderIds: string[];
}

/** What the globe calls a satellite when it is pointed at or picked: `endpoint:<id>` or `service:<id>`. */
export const satelliteKey = (s: Pick<Satellite, "kind" | "id">): string => `${s.kind}:${s.id}`;

/** Endpoints, then services, each in the order they were added, so they keep their place when their state changes. */
export const satellitesOf = (endpoints: Endpoint[], services: Service[]): Satellite[] => [
  ...endpoints.map((e): Satellite => ({ kind: "endpoint", id: e.id, name: e.name, folderIds: [e.folderId], ...describeEndpoint(e) })),
  ...services.map((s): Satellite => ({ kind: "service", id: s.id, name: s.name, folderIds: s.folderIds, ...describeService(s) })),
];

const DEGREE = Math.PI / 180;
/** The middle of the satellites' arc: the left, a little up. The callout cards cover the ring's right side. */
const MIDDLE = 190 * DEGREE;
/** How far apart two satellites stand, and how far all of them may spread. */
const STEP = 20 * DEGREE;
const SPREAD = 100 * DEGREE;

/** Where satellite `i` of `n` is on screen: along the left of the ring, the first at the top. */
export function satelliteAt(i: number, n: number, cam: Camera, stage: Stage): Screen {
  const step = n > 1 ? Math.min(STEP, SPREAD / (n - 1)) : 0;
  const angle = MIDDLE + ((n - 1) / 2 - i) * step;
  const r = stage.radius * cam.zoom * ORBIT;
  return { x: stage.cx + r * Math.cos(angle), y: stage.cy + r * Math.sin(angle), z: 1 };
}
