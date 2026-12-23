import { useId, useState, type FormEvent } from "react";
import { api, chooseSaveFile, openExternal, useSnapshot, type Folder, type ReportFormat } from "@/shared/api";
import { coverageGaps, describeFolder, describeHistory, folderLocation, repoUrl } from "@/shared/lib/folders";
import { Confirm, StatusDot, ToggleGroup, useAction, useBusyAction, useToast } from "@/shared/ui";
import { IMPORTANCE, projectInput } from "../model/settings";

const SUFFIX: Record<ReportFormat, string> = { cyclonedx: "cdx.json", openvex: "vex.json" };

export interface ProjectGeneralProps {
  folder: Folder;
  /** The project is no longer monitored. */
  onRemoved: () => void;
}

/** The basics of one project: its name and importance, where it is, its reports, and removing it. */
export function ProjectGeneral({ folder, onRemoved }: ProjectGeneralProps) {
  const { histories } = useSnapshot();
  const run = useAction();
  const toast = useToast();
  const { busy, error, run: submit } = useBusyAction<"name">();
  const [name, setName] = useState(folder.name);
  const [removing, setRemoving] = useState(false);
  const nameId = useId();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void submit("name", async () => {
      await api.updateProject(folder.id, projectInput(folder, { name }));
      if (!name.trim()) setName(folder.ownName);
    });
  };
  const exportReport = (format: ReportFormat) =>
    run(
      chooseSaveFile(`${folder.name.replace(/\//g, "-")}.${SUFFIX[format]}`).then(async (path) => {
        if (!path) return;
        await api.exportReport(folder.id, format, path);
        toast(`Saved ${path.split(/[\\/]/).pop() ?? path}`);
      }),
    );

  return (
    <>
      <h2>General</h2>
      <form className="stack tight" onSubmit={save}>
        <div className="field">
          <label htmlFor={nameId} className="label">
            Name
          </label>
          <span className="inline-form">
            <input id={nameId} value={name} onChange={(e) => setName(e.target.value)} placeholder={folder.ownName} maxLength={60} spellCheck={false} />
            <button className="btn tall" disabled={busy !== null || name.trim() === folder.name}>
              Save name
            </button>
          </span>
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error.text}.
          </p>
        )}
        <p className="hint">Only used in this app. Leave it empty to use “{folder.ownName}”.</p>
      </form>

      <div className="stack tight">
        <h3>Importance</h3>
        <div>
          <ToggleGroup
            label="Importance"
            value={folder.importance}
            onChange={(importance) => run(api.updateProject(folder.id, projectInput(folder, { importance })))}
          >
            {IMPORTANCE.map((i) => (
              <ToggleGroup.Item key={i.id} value={i.id}>
                {i.label}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup>
        </div>
        <p className="hint">
          Of findings that are equally urgent, those of critical projects come first and those of projects of low importance last. It never changes how severe a
          finding is.
        </p>
      </div>

      <div className="stack tight">
        <h3>{folder.remote ? "Repository" : "Folder"}</h3>
        <div className="inline-form centered">
          <span className="grow-1 stack tight">
            <span className="status-text">
              <StatusDot state={folder.error ? "error" : coverageGaps(folder) ? "warn" : "ok"} />
              <span className="mono clip" title={folder.remote ? undefined : folder.path}>
                {folderLocation(folder)}
              </span>
            </span>
            <span className="hint">{describeFolder(folder)}</span>
            <span className="hint">{describeHistory(histories.find((h) => h.folderId === folder.id))}</span>
          </span>
          {folder.remote ? (
            <button className="btn" onClick={() => run(openExternal(repoUrl(folder.remote?.repo ?? "")))}>
              Open on GitHub
            </button>
          ) : (
            <button className="btn" onClick={() => run(api.reveal(folder.id, ""))}>
              Show in Finder
            </button>
          )}
        </div>
      </div>

      <div className="stack tight">
        <h3>Reports</h3>
        <p className="hint">Files for other tools: what is installed with its known vulnerabilities, and what you decided about them.</p>
        <span className="inline-form">
          <button className="btn" onClick={() => exportReport("cyclonedx")}>
            Export SBOM (CycloneDX)…
          </button>
          <button className="btn" onClick={() => exportReport("openvex")}>
            Export decisions (OpenVEX)…
          </button>
        </span>
      </div>

      <div className="stack tight">
        <h3>Stop monitoring</h3>
        <p className="hint">
          {folder.remote
            ? "Removes the project with its findings and deletes the app’s copy of the repository. Nothing changes on GitHub."
            : "Removes the project with its findings from the board. The folder itself is not touched."}
        </p>
        <div>
          <button className="btn danger" onClick={() => setRemoving(true)}>
            Remove {folder.name}…
          </button>
        </div>
      </div>

      {removing && (
        <Confirm
          title={`Stop monitoring ${folder.name}?`}
          body={`Its findings, the advisories you dismissed for it, its software and its endpoints are removed. Its services stay watched. ${
            folder.remote ? "The app's copy of the repository is deleted. Nothing changes on GitHub." : "The folder itself is not touched."
          }`}
          action="Stop monitoring"
          onConfirm={() => run(api.removeFolder(folder.id).then(onRemoved))}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}
