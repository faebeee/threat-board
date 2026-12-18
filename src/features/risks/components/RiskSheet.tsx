import { api, useSnapshot, type Risk } from "@/shared/api";
import { DismissSelect, ExternalLink, FileLinks, Icon, Sheet, useAction } from "@/shared/ui";
import { folderName } from "@/shared/lib/folders";
import { day } from "@/shared/lib/format";
import { decision } from "@/shared/lib/triage";
import { isOpenRisk, RISK_DISMISS_REASONS, riskDismissKey, riskKindLabel } from "../model/risks";
import { FixPanel } from "@/features/fix";
import { RiskLevel } from "./RiskLevel";

/** Details of a risk: what it is, what to do, where it was found, and a fix when the app can make one. */
export function RiskSheet({ risk, onClose }: { risk: Risk; onClose: () => void }) {
  const { folders } = useSnapshot();
  const run = useAction();
  const reasons = RISK_DISMISS_REASONS[risk.kind];
  const dismiss = (reason: string, days: number) => run(api.dismiss(riskDismissKey(risk), [risk.id], decision(reasons, reason, days)));
  return (
    <Sheet onClose={onClose}>
      <Sheet.Header>
        <RiskLevel severity={risk.severity} long />
        <span className="sheet-meta">
          {riskKindLabel(risk.kind)} · {folderName(folders, risk.folderId)}
        </span>
      </Sheet.Header>
      <Sheet.Body>
        <div className="stack tight">
          <Sheet.Title>{risk.title}</Sheet.Title>
          <p className="lead wrap-anywhere">{risk.detail}</p>
          {risk.reopened && <p className="reopened">Dismissed before, open again: {risk.reopened}.</p>}
        </div>
        <Sheet.Section title="What to do">
          <p>{risk.advice}</p>
        </Sheet.Section>
        <Sheet.Section title="Found in">
          <FileLinks folderId={risk.folderId} files={risk.places} />
        </Sheet.Section>
        {risk.fixable && isOpenRisk(risk) && <FixPanel key={risk.key} target={risk.key} />}
      </Sheet.Body>
      <Sheet.Footer>
        {risk.dismissed ? (
          <>
            <span className="muted">
              Dismissed: {risk.dismissed}
              {risk.review ? `. Look again by ${day(risk.review)}` : ""}
            </span>
            <button className="btn" onClick={() => run(api.restore(riskDismissKey(risk), [risk.id]))}>
              Restore
            </button>
          </>
        ) : (
          <DismissSelect label="Dismiss" reasons={reasons} onDismiss={dismiss} />
        )}
        <span className="spacer" />
        {risk.url && (
          <ExternalLink href={risk.url} className="btn">
            More about this <Icon name="external" size={14} />
          </ExternalLink>
        )}
      </Sheet.Footer>
    </Sheet>
  );
}
