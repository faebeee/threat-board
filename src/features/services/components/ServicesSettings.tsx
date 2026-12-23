import { useState } from "react";
import { api, useSnapshot, type Service } from "@/shared/api";
import { projectNames } from "@/shared/lib/folders";
import { ChooseDialog, Confirm, Icon, useAction } from "@/shared/ui";
import { ServiceForm } from "./ServiceForm";
import { ServiceRow } from "./ServiceRow";

/** Every service whose status page is watched, with or without a project: add one, choose its projects, remove it. */
export function ServicesSettings() {
  const { folders, services } = useSnapshot();
  const { watched } = services;
  const run = useAction();
  const [choosing, setChoosing] = useState<Service | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);

  return (
    <>
      <div className="stack tight">
        <h2>Services</h2>
        <p className="hint">
          The status pages of services you rely on, read every 5 minutes. A service can belong to one project, to several, or to none. Problems show on the
          overview, on its projects and in the status bar. They don’t change the threat level: an outage is not a security finding.
        </p>
      </div>

      <ServiceForm folderId={null} />

      {watched.length > 0 ? (
        <ul className="list-box" aria-label="Watched services">
          {watched.map((s) => (
            <ServiceRow key={s.id} service={s} note={projectNames(folders, s.folderIds) || "No project"}>
              {folders.length > 0 && (
                <button className="btn small" onClick={() => setChoosing(s)} aria-label={`Choose the projects of ${s.name}`}>
                  Projects…
                </button>
              )}
              <button className="icon-btn plain" aria-label={`Remove ${s.name}`} onClick={() => setRemoving(s)}>
                <Icon name="x" size={14} />
              </button>
            </ServiceRow>
          ))}
        </ul>
      ) : (
        <p className="hint">No service watched yet.</p>
      )}

      {choosing && (
        <ChooseDialog
          title={`Which projects rely on ${choosing.name}?`}
          body="Leave them all empty when it belongs to no project in particular."
          choices={folders.map((f) => ({ id: f.id, label: f.name }))}
          chosen={choosing.folderIds}
          action="Save"
          allowNone
          onChoose={(ids) => run(api.setServiceProjects(choosing.id, ids))}
          onClose={() => setChoosing(null)}
        />
      )}
      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="Its status page is no longer read, for any project. You can add the service again later."
          action="Remove"
          onConfirm={() => run(api.removeService(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
