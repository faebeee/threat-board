import type { Service, ServiceStatus } from "@/shared/api";
import type { DotState } from "@/shared/ui";
import { ago, plural } from "@/shared/lib/format";

const DOTS: Record<ServiceStatus, DotState> = { ok: "ok", maintenance: "warn", minor: "warn", major: "error", critical: "error", unknown: "off" };
/** Worst first; a service whose state is not known comes before those that work. */
const ORDER: ServiceStatus[] = ["critical", "major", "minor", "maintenance", "unknown", "ok"];

/** What is known about a service now: a page that can't be read says nothing, whatever it said before. */
export const currentStatus = (s: Service): ServiceStatus => (s.error ? "unknown" : s.status);

/** The dot and words for one service. */
export function describeService(s: Service): { state: DotState; text: string } {
  const status = currentStatus(s);
  if (s.error) return { state: "off", text: `Status unknown: ${s.error}. Last read ${ago(s.reached)}` };
  return { state: DOTS[status], text: s.summary || (status === "ok" ? "Operational" : status === "unknown" ? "Status unknown" : "Has a problem") };
}

/** Services with the worst first, and by name within the same status. */
export const byStatus = (services: Service[]): Service[] =>
  [...services].sort((a, b) => ORDER.indexOf(currentStatus(a)) - ORDER.indexOf(currentStatus(b)) || a.name.localeCompare(b.name));

/** "API, Webhooks and 3 more", or empty when no part is affected. */
export function affectedParts(s: Pick<Service, "affected">, max = 3): string {
  const rest = s.affected.length - max;
  return rest > 0 ? `${s.affected.slice(0, max).join(", ")} and ${rest} more` : s.affected.join(", ");
}

/** All services in one dot and a few words, for the status bar; null while none is watched. */
export function servicesHealth(services: Service[]): { state: DotState; text: string } | null {
  if (services.length === 0) return null;
  const sorted = byStatus(services);
  const troubled = sorted.filter((s) => !["ok", "unknown"].includes(currentStatus(s)));
  if (troubled.length > 0) {
    const [worst] = troubled;
    const { state, text } = describeService(worst);
    return { state, text: troubled.length === 1 ? `${worst.name}: ${text}` : `${worst.name} and ${troubled.length - 1} more have problems` };
  }
  const unknown = sorted.filter((s) => currentStatus(s) === "unknown").length;
  if (unknown > 0) return { state: "off", text: `${unknown} of ${plural(services.length, "service")} unknown` };
  return { state: "ok", text: `${plural(services.length, "service")} operational` };
}
