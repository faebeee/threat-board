import type { Snapshot } from "./api";
import { Icon, ago, isMac } from "./ui";

export function FirstRun({ board, onChoose }: { board: Snapshot; onChoose: () => void }) {
  const feeds = board.sources.filter((s) => s.enabled);
  return (
    <div className="first-run">
      <section className="panel drop" aria-labelledby="first-h">
        <div className="drop-inner">
          <div className="drop-zone">
            <Icon name="folder" size={40} color="var(--accent)" width={1.6} />
            <h1 id="first-h">Link your first project</h1>
            <p>
              Drop a project folder anywhere on this window, or choose one. Situation Board reads its lockfiles, checks every installed version against published
              advisories, and maps the outside services it relies on.
            </p>
            <button className="btn primary big" onClick={onChoose}>
              Choose folder…
            </button>
            <span className="hint">{isMac ? "You can add more projects later from the project menu." : "You can add more projects later."}</span>
          </div>
          <ol className="steps">
            <li>
              <span className="n">01</span>
              <strong>Scan</strong>
              <span className="hint">Lockfiles and manifests in the folder, and where your code imports each package.</span>
            </li>
            <li>
              <span className="n">02</span>
              <strong>Match</strong>
              <span className="hint">Installed versions against OSV, GitHub advisories and the CISA exploited list.</span>
            </li>
            <li>
              <span className="n">03</span>
              <strong>Watch</strong>
              <span className="hint">News, advisories and the status of your providers, ranked by how much they concern you.</span>
            </li>
          </ol>
          <p className="hint" style={{ maxWidth: 480 }}>
            Package names and versions are sent to the OSV database, including names of private packages. Your source code never leaves this computer.
          </p>
        </div>
      </section>
      <section className="panel intel" aria-labelledby="already-h" style={{ alignSelf: "stretch" }}>
        <div className="panel-head">
          <h2 id="already-h">Already watching</h2>
        </div>
        <div className="panel-body" style={{ padding: 16 }}>
          <p className="hint" style={{ marginBottom: 12 }}>
            These sources are read now. Reports become ranked for your code once a project is linked.
          </p>
          <ul className="list-box">
            {feeds.map((s) => (
              <li key={s.id}>
                <span className="dot" data-state={s.error ? "warn" : s.lastFetch ? "ok" : "off"} />
                <span className="grow">
                  <span className="clip">{s.name}</span>
                  <span className="hint clip">{s.error ?? (s.lastFetch ? `Read ${ago(s.lastFetch)}` : "Not read yet")}</span>
                </span>
              </li>
            ))}
            {feeds.length === 0 && <li className="hint">No sources turned on.</li>}
          </ul>
        </div>
      </section>
    </div>
  );
}
