import { api, useSnapshot, type Folder } from "@/shared/api";
import { useAction } from "@/shared/ui";
import { checkGap, choiceOf, PROJECT_CHECKS, projectInput, withCheck, type CheckChoice } from "../model/settings";

export interface ProjectChecksProps {
  folder: Folder;
  /** Opens the general check settings. */
  onGeneral: () => void;
}

/** Which checks run for one project: each follows the general setting until it is turned on or off here. */
export function ProjectChecks({ folder, onGeneral }: ProjectChecksProps) {
  const { settings, github } = useSnapshot();
  const run = useAction();
  const signedIn = Boolean(github.login && !github.error);
  return (
    <>
      <div className="stack tight">
        <h2>Checks</h2>
        <p className="hint">
          Turn a check on or off for {folder.name} only. Findings of a check that is off leave the board. Everything else is always checked.{" "}
          <button className="link-btn" onClick={onGeneral}>
            Open the general settings
          </button>
        </p>
      </div>
      <ul className="list-box" aria-label={`Checks of ${folder.name}`}>
        {PROJECT_CHECKS.map((c) => {
          const gap = checkGap(c.id, folder, settings, signedIn);
          return (
            <li key={c.id}>
              <span className="grow">
                <span>{c.label}</span>
                <span className="hint">{c.hint}</span>
                {gap && <span className="hint">{gap}</span>}
              </span>
              <select
                aria-label={c.label}
                value={choiceOf(folder.checks[c.id])}
                onChange={(e) =>
                  run(api.updateProject(folder.id, projectInput(folder, { checks: withCheck(folder.checks, c.id, e.target.value as CheckChoice) })))
                }
              >
                <option value="general">General setting ({settings[c.id] ? "on" : "off"})</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </li>
          );
        })}
      </ul>
    </>
  );
}
