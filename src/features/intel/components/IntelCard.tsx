import { Badge, SeverityChip } from "@/shared/ui";
import { plural, short } from "@/shared/lib/format";
import { otherSources, type IntelItem } from "../model/intel";
import { BAND_LABEL } from "@/shared/lib/urgency";
import { SEVERITY_SHORT } from "@/shared/lib/severity";

/** A report in the intel stream: urgency, severity, why it matters here, source and age. */
export function IntelCard({ item, onOpen }: { item: IntelItem; onOpen: () => void }) {
  const others = otherSources(item);
  return (
    <button className="card" data-band={item.band} onClick={onOpen}>
      <span className="row">
        {item.band !== "fyi" && <Badge band={item.band}>{BAND_LABEL[item.band]}</Badge>}
        {item.severity && item.severity !== "unknown" && <SeverityChip level={item.severity}>{SEVERITY_SHORT[item.severity]}</SeverityChip>}
        {item.exploited && <SeverityChip level="critical">KEV</SeverityChip>}
        <span className="tag clip">{item.tag}</span>
        <span className="src">
          {item.source}
          {others > 0 && ` +${plural(others, "source")}`} · {short(item.published)}
        </span>
      </span>
      <span className="title">{item.title}</span>
      {item.note && item.band !== "fyi" && <span className="note">{item.note}</span>}
    </button>
  );
}
