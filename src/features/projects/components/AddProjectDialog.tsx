import { useSnapshot } from "@/shared/api";
import { PRIVACY_NOTE } from "@/shared/lib/privacy";
import { Dialog, Icon } from "@/shared/ui";
import { RepoPicker } from "./RepoPicker";

export interface AddProjectDialogProps {
  /** Asks for a folder on this computer. */
  onChooseFolder: () => void;
  /** A repository was added; receives the project's id. */
  onAdded: (id: string) => void;
  /** Opens the GitHub sign-in in Settings. */
  onGithub: () => void;
  onClose: () => void;
}

/** Adds a project: a folder on this computer, or a repository on GitHub. */
export function AddProjectDialog({ onChooseFolder, onAdded, onGithub, onClose }: AddProjectDialogProps) {
  const { github } = useSnapshot();
  return (
    <Dialog className="modal" onClose={onClose}>
      <div className="modal-box">
        <Dialog.Header>
          <Dialog.Title>Add a project</Dialog.Title>
        </Dialog.Header>
        <div className="modal-body stack">
          <section className="stack tight" aria-label="Folder on this computer">
            <h2 className="section-label">Folder on this computer</h2>
            <p className="hint">Scanned now, and again whenever a lockfile changes.</p>
            <div>
              <button
                className="btn primary"
                onClick={() => {
                  onClose();
                  onChooseFolder();
                }}
              >
                <Icon name="folder" size={14} /> Choose folder…
              </button>
            </div>
          </section>
          <section className="stack tight" aria-label="GitHub repository">
            <h2 className="section-label">GitHub repository</h2>
            <RepoPicker
              onAdded={(id) => {
                onClose();
                onAdded(id);
              }}
            />
            <p className="hint">
              The app keeps its own copy of the repository in its data folder, without the contents of old files, and fetches the branch when it has new
              commits.
            </p>
            {(!github.login || github.error) && (
              <p className="hint">
                Private repositories need a sign-in.{" "}
                <button
                  className="link-btn"
                  onClick={() => {
                    onClose();
                    onGithub();
                  }}
                >
                  Connect GitHub
                </button>
              </p>
            )}
          </section>
          <p className="hint">{PRIVACY_NOTE}</p>
        </div>
      </div>
    </Dialog>
  );
}
