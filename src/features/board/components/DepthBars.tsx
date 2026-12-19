import { plural } from "@/shared/lib/format";
import { RING_LABEL, RINGS, type Ring } from "../model/rings";

export interface DepthBarsProps {
  /** Installed packages per ring, or null while they load. */
  counts: Record<Ring, number> | null;
  /** Open findings per ring. */
  vulnerable: Record<Ring, number>;
}

/** One bar per ring of the dependency rings: how many packages sit at that depth, and how many of them are vulnerable. */
export function DepthBars({ counts, vulnerable }: DepthBarsProps) {
  if (!counts) return <p className="hint">Counting the installed packages…</p>;
  const total = Math.max(1, ...RINGS.map((r) => counts[r]));
  return (
    <ul className="depth-bars">
      {RINGS.map((ring) => (
        <li key={ring}>
          <span className="depth-row">
            <span>{RING_LABEL[ring]}</span>
            <span className="meta">
              {plural(counts[ring], "package")} · <span data-hot={vulnerable[ring] > 0 || undefined}>{vulnerable[ring]} vulnerable</span>
            </span>
          </span>
          <meter className="depth-meter" min={0} max={total} value={counts[ring]} aria-label={`${RING_LABEL[ring]} packages`} />
        </li>
      ))}
    </ul>
  );
}
