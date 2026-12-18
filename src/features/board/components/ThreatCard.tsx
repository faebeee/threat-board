import { Icon } from "@/shared/ui";
import type { Threat } from "../model/threat";

/** The overall threat level and its reason. Its color follows the level. */
export function ThreatCard({ threat }: { threat: Threat }) {
  return (
    <div className="threat" data-level={threat.level} role="status">
      <Icon name="alert" size={28} />
      <div>
        <div className="section-label">Threat level</div>
        <div className="level">{threat.label}</div>
        <div className="why">{threat.why}</div>
      </div>
    </div>
  );
}
