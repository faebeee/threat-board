import { useSnapshot } from "@/shared/api";
import { checkedShare, days, longestExploited, openWithTarget, overdue, percent } from "../model/posture";

export interface PostureReadoutProps {
  /** The project to show; all projects together when left out. */
  folderId?: string;
  /** Shows the full posture; leaves the Details button out when not given. */
  onDetails?: () => void;
}

/**
 * The key numbers of the security posture as a line of the readout over a stage (DESIGN_SPEC.md §16.17): the chance
 * that an open finding is exploited, exploited packages installed, findings past their target, and how much was
 * checked. It has no background of its own and sits under the threat readout. On the project detail the stage lays
 * the numbers out in one column with the counts above them.
 */
export function PostureReadout({ folderId, onDetails }: PostureReadoutProps) {
  const { posture: view } = useSnapshot();
  const posture = folderId === undefined ? view.all : view.projects.find((p) => p.folderId === folderId);
  if (!posture) return null;
  const { exposure: e, coverage: c } = posture;
  const late = overdue(posture);
  const longest = longestExploited(posture);
  const checked = checkedShare(c);
  const stats = [
    {
      key: "chance",
      n: e.scored > 0 ? percent(e.chance) : "—",
      k: "Exploit chance",
      tone: e.chance >= 0.1 ? "hot" : undefined,
      title: e.scored > 0 ? "The chance that one open finding is exploited in the next 30 days (EPSS)" : "No open finding has an EPSS score",
    },
    {
      key: "exploited",
      n: String(e.exploited.length),
      k: "Exploited",
      tone: e.exploited.length > 0 ? "hot" : undefined,
      title: e.exploited.length > 0 ? `Installed while exploited in attacks, the longest for ${days(longest)}` : "Nothing installed is exploited in attacks",
    },
    {
      key: "late",
      n: String(late),
      k: "Past target",
      tone: late > 0 ? "warm" : undefined,
      title: `${late} of ${openWithTarget(posture)} open findings are open for longer than their target`,
    },
    {
      key: "checked",
      n: percent(checked),
      k: "Checked",
      tone: checked < 1 ? "warm" : undefined,
      title: `${c.checked} of ${c.packages} installed packages checked against the vulnerability databases`,
    },
  ];
  return (
    <div className="readout-posture">
      <ul aria-label="Security posture">
        {stats.map((s) => (
          <li key={s.key} data-tone={s.tone} title={s.title}>
            <span className="n">{s.n}</span>
            <span className="k">{s.k}</span>
            <span className="sr">: {s.title}</span>
          </li>
        ))}
      </ul>
      {onDetails && (
        <button className="link-btn" onClick={onDetails}>
          Details
        </button>
      )}
    </div>
  );
}
