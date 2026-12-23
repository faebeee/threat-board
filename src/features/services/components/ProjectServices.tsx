import { api, useSnapshot, type Folder } from "@/shared/api";
import { projectNames } from "@/shared/lib/folders";
import { Icon, useAction } from "@/shared/ui";
import { ServiceForm } from "./ServiceForm";
import { ServiceRow } from "./ServiceRow";

export interface ProjectServicesProps {
  folder: Folder;
  /** Opens the list of every service in Settings. */
  onAll: () => void;
}

/** The services one project relies on: add one, connect one that is watched already, or disconnect it. */
export function ProjectServices({ folder, onAll }: ProjectServicesProps) {
  const { folders, services } = useSnapshot();
  const run = useAction();
  const own = services.watched.filter((s) => s.folderIds.includes(folder.id));
  const others = services.watched.filter((s) => !s.folderIds.includes(folder.id));
  return (
    <>
      <div className="stack tight">
        <h2>Services</h2>
        <p className="hint">
          Services {folder.name} relies on, such as its host, its payment provider or GitHub. Their status pages are read every 5 minutes. A service can belong
          to several projects and is read only once.
        </p>
      </div>

      <ServiceForm folderId={folder.id} />

      {own.length > 0 ? (
        <ul className="list-box" aria-label={`Services of ${folder.name}`}>
          {own.map((s) => {
            const shared = projectNames(
              folders,
              s.folderIds.filter((id) => id !== folder.id),
            );
            return (
              <ServiceRow key={s.id} service={s} note={shared && `Also used by ${shared}`}>
                <button
                  className="btn small"
                  onClick={() =>
                    run(
                      api.setServiceProjects(
                        s.id,
                        s.folderIds.filter((id) => id !== folder.id),
                      ),
                    )
                  }
                  aria-label={`Disconnect ${s.name}`}
                >
                  Disconnect
                </button>
              </ServiceRow>
            );
          })}
        </ul>
      ) : (
        <p className="hint">No service connected yet.</p>
      )}

      {others.length > 0 && (
        <div className="stack tight">
          <h3>Watched already</h3>
          <ul className="service-chips" aria-label="Other watched services">
            {others.map((s) => (
              <li key={s.id}>
                <button className="btn small" onClick={() => run(api.setServiceProjects(s.id, [...s.folderIds, folder.id]))} aria-label={`Connect ${s.name}`}>
                  <Icon name="plus" size={12} />
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="hint">
        A disconnected service stays watched.{" "}
        <button className="link-btn" onClick={onAll}>
          Manage all services
        </button>
      </p>
    </>
  );
}
