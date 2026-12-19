export interface SparklineProps {
  /** The values, oldest first. Fewer than two draw nothing. */
  values: number[];
  /** What the line shows, for screen readers: "Open findings over the last 14 days: 5 to 7". */
  label: string;
  /** Picks the colour: "up" (worse), "down" (better) or "flat". */
  tone?: "up" | "down" | "flat";
}

const W = 120;
const H = 30;

/** A small line of values over time, ending in a dot on the latest one. */
export function Sparkline({ values, label, tone = "flat" }: SparklineProps) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const points = values.map((v, i) => [(i * W) / (values.length - 1), H - 3 - ((v - min) / span) * (H - 6)] as const);
  const [lx, ly] = points[points.length - 1];
  return (
    <svg className="sparkline" data-tone={tone} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <polyline points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} />
      <circle cx={lx.toFixed(1)} cy={ly.toFixed(1)} r={2.5} />
    </svg>
  );
}
