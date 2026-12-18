import { api, useSnapshot, type Change, type Changes } from "@/shared/api";
import { Icon, Sheet, useAction } from "@/shared/ui";
import { changeCount } from "../model/changes";
import { dateTime, plural } from "@/shared/lib/format";
import { folderName } from "@/shared/lib/folders";

export interface ChangesSheetProps {
  changes: Changes;
  /** Opens the finding behind a new or worse change. */
  onOpen: (change: Change) => void;
  onClose: () => void;
}

/** Every change since the board was last marked as seen, grouped as new, more urgent and resolved. */
export function ChangesSheet({ changes: c, onOpen, onClose }: ChangesSheetProps) {
  const { folders } = useSnapshot();
  const run = useAction();
  const groups: { title: string; list: Change[]; linked: boolean }[] = [
    { title: "New", list: c.new, linked: true },
    { title: "More urgent than before", list: c.worse, linked: true },
    // Resolved findings are gone, so there is nothing to open.
    { title: "Resolved", list: c.resolved, linked: false },
  ];
  const count = changeCount(c);
  return (
    <Sheet onClose={onClose}>
      <Sheet.Header>
        <span className="sheet-meta">
          {plural(count, "change")} since {dateTime(c.since)}
        </span>
      </Sheet.Header>
      <Sheet.Body>
        <Sheet.Title>What changed</Sheet.Title>
        {groups.map(
          ({ title, list, linked }) =>
            list.length > 0 && (
              <Sheet.Section
                key={title}
                title={
                  <>
                    {title} · {list.length}
                  </>
                }
              >
                <ul className="advisory-list">
                  {list.map((x) => (
                    <li key={x.key}>
                      {linked ? (
                        <button className="link-btn" onClick={() => onOpen(x)}>
                          {x.title}
                        </button>
                      ) : (
                        <span>
                          <Icon name="check" size={14} color="var(--accent)" /> {x.title}
                        </span>
                      )}
                      <span className="meta clip">
                        {folderName(folders, x.folderId)}. {x.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </Sheet.Section>
            ),
        )}
        {count === 0 && <p className="muted">Nothing changed.</p>}
      </Sheet.Body>
      <Sheet.Footer>
        <span className="spacer" />
        <Sheet.Actions>
          <button className="btn primary" onClick={() => run(api.markSeen())}>
            Mark all as seen
          </button>
        </Sheet.Actions>
      </Sheet.Footer>
    </Sheet>
  );
}
