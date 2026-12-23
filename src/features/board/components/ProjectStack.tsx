import type { ReactNode } from "react";
import { useSnapshot, type Folder } from "@/shared/api";
import { byState, describeEndpoint } from "@/features/endpoints";
import { describeService } from "@/features/services";
import { describeStatus } from "@/features/software";
import { ExternalLink, StatusDot, type DotState } from "@/shared/ui";

/** The sections of the project settings that hold what a project relies on. */
export type ProjectSection = "software" | "services" | "endpoints";

export interface ProjectStackProps {
  folder: Folder;
  /** Opens a section of the project settings. */
  onManage: (section: ProjectSection) => void;
}

const TONES: Record<string, DotState> = { bad: "error", warn: "warn", ok: "ok", quiet: "off" };

/** What a project relies on besides its packages: its software, services and endpoints, and how each is doing. */
export function ProjectStack({ folder, onManage }: ProjectStackProps) {
  const { software, services, endpoints } = useSnapshot();
  const products = software.products.filter((p) => p.folderId === folder.id);
  const watched = services.watched.filter((s) => s.folderIds.includes(folder.id));
  const own = byState(endpoints.filter((e) => e.folderId === folder.id));
  return (
    <div className="pj-stack">
      <Section title="Software" empty="No software tracked." onManage={() => onManage("software")}>
        {products.map((p) => {
          const { text, tone } = describeStatus(p);
          return (
            <Row key={p.id} state={TONES[tone]} text={text}>
              {p.name} {p.version && <span className="mono hint">{p.version}</span>}
            </Row>
          );
        })}
      </Section>
      <Section title="Services" empty="No service connected." onManage={() => onManage("services")}>
        {watched.map((s) => (
          <Row key={s.id} {...describeService(s)}>
            <ExternalLink href={s.url}>{s.name}</ExternalLink>
          </Row>
        ))}
      </Section>
      <Section title="Endpoints" empty="No address watched." onManage={() => onManage("endpoints")}>
        {own.map((e) => (
          <Row key={e.id} {...describeEndpoint(e)}>
            <ExternalLink href={e.url}>{e.name}</ExternalLink>
          </Row>
        ))}
      </Section>
    </div>
  );
}

function Section({ title, empty, onManage, children }: { title: string; empty: string; onManage: () => void; children: ReactNode[] }) {
  return (
    <section aria-label={title}>
      <header className="pj-stack-head">
        <h3 className="section-label">{title}</h3>
        <span className="spacer" />
        <button className="link-btn" onClick={onManage} aria-label={`Manage ${title.toLowerCase()}`}>
          Manage
        </button>
      </header>
      {children.length > 0 ? <ul className="service-list endpoint-list">{children}</ul> : <p className="hint">{empty}</p>}
    </section>
  );
}

function Row({ state, text, children }: { state: DotState; text: string; children: ReactNode }) {
  return (
    <li>
      <div className="service-head">
        <StatusDot state={state} />
        <span>{children}</span>
        <span className={state === "error" ? "error-text" : "hint"}>{text}</span>
      </div>
    </li>
  );
}
