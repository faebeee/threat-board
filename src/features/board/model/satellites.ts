/**
 * The watched services round the exposure globe (DESIGN_SPEC.md §16.15). They stand on a ring just outside it that
 * does not turn with it, so a service with a problem is always in view.
 */
import type { Service } from "@/shared/api";
import type { DotState } from "@/shared/ui";
import { describeService } from "@/features/services";
import type { Camera, Screen, Stage } from "./sphere";

/** The ring's radius, as a multiple of the globe's. */
export const ORBIT = 1.1;

/** A service as the globe shows it. */
export interface Satellite {
  id: string;
  name: string;
  state: DotState;
  /** What its status page says. */
  text: string;
}

/** The services in the order they were added, so each keeps its place when its state changes. */
export const satellitesOf = (services: Service[]): Satellite[] => services.map((s) => ({ id: s.id, name: s.name, ...describeService(s) }));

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
