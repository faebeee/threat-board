import type { Endpoint } from "@/shared/api";
import type { DotState } from "@/shared/ui";
import { ago, day, plural } from "@/shared/lib/format";

/** Days before its end at which a certificate is worth a warning; the same as in the backend's `endpoints::risks`. */
const CERT_DAYS = 21;

/** Whole days until the certificate ends; negative once it has, null when there is none. */
export const certificateDays = (e: Pick<Endpoint, "certExpires">, now: number = Date.now() / 1000): number | null =>
  e.certExpires > 0 ? Math.floor((e.certExpires - now) / 86_400) : null;

/** The dot and words for one address. */
export function describeEndpoint(e: Endpoint): { state: DotState; text: string } {
  if (e.status === "down") return { state: "error", text: `Down for ${ago(e.since).replace(" ago", "")}: ${e.error ?? "no answer"}` };
  if (e.error) return { state: "warn", text: `Last request failed: ${e.error}. Asked again within a minute` };
  if (!e.status) return { state: "off", text: "Not checked yet" };
  const days = certificateDays(e);
  if (days !== null && days < CERT_DAYS) {
    return { state: "warn", text: days < 0 ? "Up, but its certificate has expired" : `Up, but its certificate ends in ${plural(days, "day")}` };
  }
  return { state: "ok", text: `Up · ${e.latency.toLocaleString("en")} ms` };
}

/** "Certificate valid until 1 March 2027", or empty for plain http. */
export const describeCertificate = (e: Endpoint): string => (e.certExpires > 0 ? `Certificate valid until ${day(e.certExpires)}` : "");

const ORDER: DotState[] = ["error", "warn", "degraded", "off", "ok"];

/** Addresses with the worst first, and by name within the same state. */
export const byState = (endpoints: Endpoint[]): Endpoint[] =>
  [...endpoints].sort((a, b) => ORDER.indexOf(describeEndpoint(a).state) - ORDER.indexOf(describeEndpoint(b).state) || a.name.localeCompare(b.name));

/** All addresses in one dot and a few words, for the status bar; null while none is watched. */
export function endpointsHealth(endpoints: Endpoint[]): { state: DotState; text: string } | null {
  if (endpoints.length === 0) return null;
  const sorted = byState(endpoints);
  const [worst] = sorted;
  const { state } = describeEndpoint(worst);
  const down = sorted.filter((e) => e.status === "down").length;
  if (down > 0) return { state, text: down === 1 ? `${worst.name} is down` : `${down} of ${plural(endpoints.length, "endpoint")} down` };
  const good = sorted.filter((e) => describeEndpoint(e).state === "ok").length;
  if (good === endpoints.length) return { state: "ok", text: `${plural(good, "endpoint")} up` };
  if (state === "off") return { state, text: `${plural(endpoints.length - good, "endpoint")} not checked yet` };
  return { state, text: good === endpoints.length - 1 ? `${worst.name} needs a look` : `${endpoints.length - good} endpoints need a look` };
}
