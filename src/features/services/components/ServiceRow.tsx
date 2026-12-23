import type { ReactNode } from "react";
import type { Service } from "@/shared/api";
import { ago } from "@/shared/lib/format";
import { ExternalLink, StatusDot } from "@/shared/ui";
import { describeService } from "../model/services";

export interface ServiceRowProps {
  service: Service;
  /** A line under the address, such as the projects that rely on it. */
  note?: string;
  /** What can be done with it. */
  children: ReactNode;
}

/** One watched service in a settings list: its status page and how it is doing. */
export function ServiceRow({ service: s, note, children }: ServiceRowProps) {
  const { state, text } = describeService(s);
  return (
    <li>
      <span className="grow">
        <span className="clip">{s.name}</span>
        <span className="mono hint clip">
          <ExternalLink href={s.url}>{s.url.replace("https://", "")}</ExternalLink>
        </span>
        {note && <span className="hint clip">{note}</span>}
      </span>
      <span className="status-text source-status" title={`${text}. Checked ${ago(s.checked)}`}>
        <StatusDot state={state} />
        <span className={state === "error" ? "error-text clip" : "hint clip"}>{text}</span>
      </span>
      {children}
    </li>
  );
}
