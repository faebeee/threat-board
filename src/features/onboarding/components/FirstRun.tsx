import { useSnapshot } from "@/shared/api";
import { Icon, Panel, StatusDot } from "@/shared/ui";
import { ago } from "@/shared/lib/format";
import { isMac } from "@/shared/lib/platform";
import { PRIVACY_NOTE } from "@/shared/lib/privacy";

const STEPS = [
  { title: "Scan", text: "Lockfiles and manifests in the folder, and where your code imports each package." },
  { title: "Match", text: "Installed versions against OSV, GitHub advisories and the CISA exploited list." },
  { title: "Watch", text: "News, advisories and the status of your providers, ranked by how much they concern you." },
];

export interface FirstRunProps {
  onChoose: () => void;
  /** Opens the settings where a GitHub repository can be added. */
  onGithub: () => void;
}

/** The empty board: how to link the first project, what happens next, and which sources are already read. */
export function FirstRun({ onChoose, onGithub }: FirstRunProps) {
  const { sources } = useSnapshot();
  const feeds = sources.filter((s) => s.enabled);
  return (
    <div className="first-run">
      <Panel className="drop">
        <div className="drop-inner">
          <div className="drop-zone">
            <Icon name="folder" size={40} color="var(--accent)" width={1.6} />
            <Panel.Title level={1}>Link your first project</Panel.Title>
            <p>
              Drop a project folder anywhere on this window, choose one, or monitor a repository on GitHub. Situation Board reads its lockfiles, checks every
              installed version against published advisories, and ranks security news by how much it concerns your code.
            </p>
            <span className="inline-form centered">
              <button className="btn primary big" onClick={onChoose}>
                Choose folder…
              </button>
              <button className="btn big" onClick={onGithub}>
                Monitor a GitHub repository…
              </button>
            </span>
            <span className="hint">{isMac ? "You can add more projects later from the project menu." : "You can add more projects later."}</span>
          </div>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                <strong>{s.title}</strong>
                <span className="hint">{s.text}</span>
              </li>
            ))}
          </ol>
          <p className="hint narrow">{PRIVACY_NOTE}</p>
        </div>
      </Panel>
      <Panel className="intel stretch">
        <Panel.Header>
          <Panel.Title>Already watching</Panel.Title>
        </Panel.Header>
        <Panel.Body className="padded">
          <p className="hint gap-below">These sources are read now. Reports become ranked for your code once a project is linked.</p>
          <ul className="list-box">
            {feeds.map((s) => (
              <li key={s.id}>
                <StatusDot state={s.error ? "warn" : s.lastFetch ? "ok" : "off"} />
                <span className="grow">
                  <span className="clip">{s.name}</span>
                  <span className="hint clip">{s.error ?? (s.lastFetch ? `Read ${ago(s.lastFetch)}` : "Not read yet")}</span>
                </span>
              </li>
            ))}
            {feeds.length === 0 && <li className="hint">No sources turned on.</li>}
          </ul>
        </Panel.Body>
      </Panel>
    </div>
  );
}
