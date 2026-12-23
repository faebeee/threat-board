import { useState } from "react";
import { api, useSnapshot, type Endpoint, type Folder } from "@/shared/api";
import { ago } from "@/shared/lib/format";
import { Confirm, ExternalLink, Icon, StatusDot, useAction } from "@/shared/ui";
import { describeCertificate, describeEndpoint } from "../model/endpoints";
import { EndpointForm } from "./EndpointForm";

/** The web addresses of one project: add one, see how each is doing, remove it. */
export function ProjectEndpoints({ folder }: { folder: Folder }) {
  const endpoints = useSnapshot().endpoints.filter((e) => e.folderId === folder.id);
  const run = useAction();
  const [removing, setRemoving] = useState<Endpoint | null>(null);
  return (
    <>
      <div className="stack tight">
        <h2>Endpoints</h2>
        <p className="hint">
          The websites and APIs {folder.name} runs. Every 5 minutes the app checks that each one answers, and once a day what its setup gives away: exposed
          files, missing protections, weak cookies and a certificate about to end. It only reads. It runs on this computer, so while that is off or asleep
          nothing is checked.
        </p>
      </div>
      <EndpointForm folderId={folder.id} />
      {endpoints.length > 0 ? (
        <ul className="list-box" aria-label="Watched addresses">
          {endpoints.map((e) => {
            const { state, text } = describeEndpoint(e);
            return (
              <li key={e.id}>
                <span className="grow">
                  <span className="clip">{e.name}</span>
                  <span className="mono hint clip">
                    <ExternalLink href={e.url}>{e.url}</ExternalLink>
                  </span>
                </span>
                <span className="status-text source-status" title={[text, describeCertificate(e), `Checked ${ago(e.checked)}`].filter(Boolean).join(". ")}>
                  <StatusDot state={state} />
                  <span className={state === "error" ? "error-text clip" : "hint clip"}>{text}</span>
                </span>
                <button className="icon-btn plain" aria-label={`Remove ${e.name}`} onClick={() => setRemoving(e)}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">No address watched yet.</p>
      )}
      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="It is no longer checked, and its findings leave the board. You can add it again later."
          action="Remove"
          onConfirm={() => run(api.removeEndpoint(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
