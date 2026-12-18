import type { IntelItem } from "@/features/intel";
import { plural } from "@/shared/lib/format";
import { Panel } from "@/shared/ui";
import { hourly } from "../model/volume";

const HEIGHT = 96;
const BAR = 8;
const GAP = 4;

/** "Intel, last 24 hours" (DESIGN_SPEC.md §16.4): reports per hour, the ones about your code stacked on top. */
export function IntelVolume({ items }: { items: IntelItem[] }) {
  const hours = hourly(items);
  const total = hours.reduce((n, h) => n + h.act + h.relevant + h.other, 0);
  const relevant = hours.reduce((n, h) => n + h.act + h.relevant, 0);
  const act = hours.reduce((n, h) => n + h.act, 0);
  const max = Math.max(1, ...hours.map((h) => h.act + h.relevant + h.other));
  const scale = (n: number) => (n / max) * (HEIGHT - 4);
  const width = hours.length * (BAR + GAP);
  return (
    <Panel className="volume">
      <Panel.Header>
        <Panel.Title>Intel, last 24 hours</Panel.Title>
        <span className="spacer" />
        <span className="meta">{plural(total, "report")}</span>
      </Panel.Header>
      <Panel.Body className="padded">
        <p className="volume-lead">
          <span className="big-number">{relevant}</span> concern your code{act > 0 && <> · {act} act now</>}
        </p>
        <svg
          className="volume-bars"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${relevant} of ${total} reports in the last 24 hours concern your code`}
        >
          {hours.map((h, i) => {
            const x = i * (BAR + GAP);
            let y = HEIGHT;
            return (
              <g key={h.start} className="volume-hour">
                {(["other", "relevant", "act"] as const).map((kind) => {
                  const height = scale(h[kind]);
                  if (!height) return null;
                  y -= height;
                  return <rect key={kind} className="bar" data-kind={kind} x={x} y={y} width={BAR} height={height} rx={2} />;
                })}
              </g>
            );
          })}
        </svg>
        <div className="volume-axis meta">
          <span>24 h ago</span>
          <span>12 h</span>
          <span>now</span>
        </div>
      </Panel.Body>
    </Panel>
  );
}
