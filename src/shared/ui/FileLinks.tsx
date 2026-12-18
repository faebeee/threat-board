import { api, useSnapshot } from "@/shared/api";
import { REVEAL_LABEL } from "@/shared/lib/platform";
import { useAction } from "./toastContext";

export interface FileLink {
  path: string;
  /** 0 when only the file is known. */
  line: number;
  /** Shown after the path, such as "(test)". */
  note?: string;
}

export interface FileLinksProps {
  folderId: string;
  files: FileLink[];
  /** How many to list; the rest are counted. */
  limit?: number;
  /** The real number of files, when the list is already shortened. */
  total?: number;
}

/** Files of a project, each one revealed in the file manager on click, or opened on GitHub for a repository monitored from there. */
export function FileLinks({ folderId, files, limit = 20, total = files.length }: FileLinksProps) {
  const run = useAction();
  const remote = useSnapshot().folders.some((f) => f.id === folderId && f.remote);
  const shown = files.slice(0, limit);
  return (
    <span className="imports">
      {shown.map((f) => (
        <button
          key={`${f.path}:${f.line}`}
          className="link-btn"
          title={remote ? "Open on GitHub" : REVEAL_LABEL}
          onClick={() => run(api.reveal(folderId, f.path, f.line))}
        >
          {f.path}
          {f.line > 0 && `:${f.line}`}
          {f.note && ` ${f.note}`}
        </button>
      ))}
      {total > shown.length && <span className="muted">and {total - shown.length} more</span>}
    </span>
  );
}
