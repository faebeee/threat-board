import { useState } from "react";
import { api, chooseSaveFile, openExternal, useSnapshot, type Folder, type ReportFormat } from "@/shared/api";
import { Confirm, Icon, Menu, StatusDot, useAction, useToast } from "@/shared/ui";
import { coverageGaps, describeFolder, describeHistory, folderLocation, repoUrl } from "@/shared/lib/folders";
import { PRIVACY_NOTE } from "@/shared/lib/privacy";
import { GithubSettings } from "./GithubSettings";
import { RepoPicker } from "./RepoPicker";

const SUFFIX: Record<ReportFormat, string> = { cyclonedx: "cdx.json", openvex: "vex.json" };

/** The monitored folders and GitHub repositories, with a way to show, export, remove and add them. */
export function ProjectsSettings({ onAdd }: { onAdd: () => void }) {
  const { folders, histories } = useSnapshot();
  const run = useAction();
  const toast = useToast();
  const exportReport = (f: Folder, format: ReportFormat) =>
    run(
      chooseSaveFile(`${f.name}.${SUFFIX[format]}`).then(async (path) => {
        if (!path) return;
        await api.exportReport(f.id, format, path);
        toast(`Saved ${path.split(/[\\/]/).pop() ?? path}`);
      }),
    );
  const [removing, setRemoving] = useState<Folder | null>(null);
  return (
    <>
      <div className="stack tight">
        <h2>Projects</h2>
        <p className="hint">
          A project is a folder on this computer, scanned again whenever a lockfile changes, or a GitHub repository, fetched at every check.
        </p>
      </div>
      <ul className="list-box">
        {folders.map((f) => (
          <li key={f.id}>
            <StatusDot state={f.error ? "error" : coverageGaps(f) ? "warn" : "ok"} />
            <span className="grow">
              <strong className="clip">{f.name}</strong>
              <span className="mono hint clip" title={f.remote ? undefined : f.path}>
                {folderLocation(f)}
              </span>
              <span className="hint">{describeFolder(f)}</span>
              <span className="hint">{describeHistory(histories.find((h) => h.folderId === f.id))}</span>
            </span>
            {f.remote ? (
              <button className="btn small" onClick={() => run(openExternal(repoUrl(f.name)))} aria-label={`Open ${f.name} on GitHub`}>
                GitHub
              </button>
            ) : (
              <button className="btn small" onClick={() => run(api.reveal(f.id, ""))}>
                Show
              </button>
            )}
            <Menu className="export-menu">
              <Menu.Trigger className="btn small" aria-label={`Export ${f.name}`}>
                Export
              </Menu.Trigger>
              <Menu.List>
                <Menu.Item onSelect={() => exportReport(f, "cyclonedx")}>SBOM with vulnerabilities (CycloneDX)…</Menu.Item>
                <Menu.Item onSelect={() => exportReport(f, "openvex")}>Decisions on findings (OpenVEX)…</Menu.Item>
              </Menu.List>
            </Menu>
            <button className="btn small danger" onClick={() => setRemoving(f)} aria-label={`Remove ${f.name}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div>
        <button className="btn" onClick={onAdd}>
          <Icon name="plus" size={14} /> Add folder…
        </button>
      </div>
      <div className="stack tight">
        <h3>GitHub repository</h3>
        <RepoPicker />
        <p className="hint">
          The app keeps its own copy of each repository in its data folder, without the contents of old files, and fetches the branch when it has new commits.
          Removing the project deletes that copy.
        </p>
      </div>
      <GithubSettings />
      <p className="hint">{PRIVACY_NOTE}</p>
      {removing && (
        <Confirm
          title={`Stop monitoring ${removing.name}?`}
          body={
            removing.remote
              ? "Its findings and the advisories you dismissed for it are removed from the board, and the app's copy of the repository is deleted. Nothing changes on GitHub."
              : "Its findings and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          }
          action="Stop monitoring"
          onConfirm={() => run(api.removeFolder(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
