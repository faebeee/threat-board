import { useState } from "react";
import { api, chooseSaveFile, useSnapshot, type Folder, type ReportFormat } from "@/shared/api";
import { Confirm, Icon, Menu, StatusDot, useAction, useToast } from "@/shared/ui";
import { coverageGaps, describeFolder, describeHistory } from "@/shared/lib/folders";
import { PRIVACY_NOTE } from "@/shared/lib/privacy";

const SUFFIX: Record<ReportFormat, string> = { cyclonedx: "cdx.json", openvex: "vex.json" };

/** The monitored folders, with a way to show, export, remove and add them. */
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
        <p className="hint">Each project is a folder on this computer. It is scanned again whenever a lockfile changes.</p>
      </div>
      <ul className="list-box">
        {folders.map((f) => (
          <li key={f.id}>
            <StatusDot state={f.error ? "error" : coverageGaps(f) ? "warn" : "ok"} />
            <span className="grow">
              <strong className="clip">{f.name}</strong>
              <span className="mono hint clip" title={f.path}>
                {f.path}
              </span>
              <span className="hint">{describeFolder(f)}</span>
              <span className="hint">{describeHistory(histories.find((h) => h.folderId === f.id))}</span>
            </span>
            <button className="btn small" onClick={() => run(api.reveal(f.id, ""))}>
              Show
            </button>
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
          <Icon name="plus" size={14} /> Add project…
        </button>
      </div>
      <p className="hint">{PRIVACY_NOTE}</p>
      {removing && (
        <Confirm
          title={`Stop monitoring ${removing.name}?`}
          body="Its findings and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          action="Stop monitoring"
          onConfirm={() => run(api.removeFolder(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
