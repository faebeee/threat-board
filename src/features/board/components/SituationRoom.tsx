import { useState } from "react";
import { useSnapshot, type Severity } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { RATED_SEVERITIES, SEVERITY_LABEL } from "@/shared/lib/severity";
import { BAND_LABEL, BANDS } from "@/shared/lib/urgency";
import { IntelCard } from "@/features/intel";
import { DailySummary } from "@/features/summary";
import { ToggleGroup, useArrivals } from "@/shared/ui";
import { BoardSheet } from "./BoardSheet";
import { ExposureMap } from "./ExposureMap";
import { useBoardView } from "../hooks/useBoardView";
import { mapCallouts } from "../model/actNow";
import type { MapFilter } from "../model/exposureMap";

/** The stream keeps to the reports that concern your code, this many at most. */
const STREAM_LIMIT = 40;

export interface SituationRoomProps {
  /** A check is running: the globe's sweep turns faster. */
  busy: boolean;
  /** Opens the board, filtered to a severity when one is given. */
  onOpenBoard: (severity?: Severity) => void;
  /** Opens the briefings screen. */
  onOpenBriefings?: () => void;
  /** Opens a project's detail screen. */
  onOpenProject?: (folderId: string) => void;
}

/**
 * The situation room (DESIGN_SPEC.md §16.15): one instrument rather than a grid of panels. The exposure globe fills
 * the stage with the threat level and open findings drawn over it, the live intel stream runs down the right edge,
 * and the daily summary closes the stage at the bottom, all on one surface divided only by hairlines.
 */
export function SituationRoom({ busy, onOpenBoard, onOpenBriefings, onOpenProject }: SituationRoomProps) {
  const snapshot = useSnapshot();
  const view = useBoardView(snapshot, null);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [filter, setFilter] = useState<MapFilter>("vulnerable");
  const focused = snapshot.folders.find((f) => f.id === focus) ?? null;
  const stream = view.intel.filter((i) => i.relevant).slice(0, STREAM_LIMIT);
  const arrived = useArrivals(stream.map((i) => i.id));
  const open = view.packages.filter((p) => p.tier !== "dismissed").length;

  return (
    <div className="room">
      <section className="room-stage" aria-label="Exposure">
        <div className="room-hud">
          <p className="room-level" data-level={view.threat.level}>
            <span className="section-label">Threat level · all projects</span>
            <strong>{view.threat.label}</strong>
            <span className="room-why">{view.threat.why}</span>
          </p>
          <ul className="room-counts" aria-label={`Open findings: ${plural(open, "package")}`}>
            {RATED_SEVERITIES.map((s) => (
              <li key={s}>
                <button data-level={s} onClick={() => onOpenBoard(s)} aria-label={`${view.counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}, open on the board`}>
                  <span className="n">{view.counts[s]}</span>
                  <span className="k">{SEVERITY_LABEL[s]}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="room-tools">
            <ToggleGroup label="Light up" value={filter} onChange={setFilter}>
              <ToggleGroup.Item value="vulnerable">Vulnerable</ToggleGroup.Item>
              <ToggleGroup.Item value="act">Act now</ToggleGroup.Item>
              <ToggleGroup.Item value="new">New since seen</ToggleGroup.Item>
            </ToggleGroup>
            {focused && onOpenProject && (
              <button className="btn small" onClick={() => onOpenProject(focused.id)}>
                Open {focused.name}
              </button>
            )}
          </div>
        </div>
        <div className="room-globe">
          <ExposureMap
            scope={focused?.id ?? null}
            busy={busy}
            callouts={mapCallouts(view.packages)}
            filter={filter}
            newKeys={view.newKeys}
            onOpen={(key) => setSheet({ kind: "package", key })}
            onScope={setFocus}
          />
        </div>
      </section>

      <aside className="room-intel" aria-label="Live intel">
        <header className="room-intel-head">
          <span className="live" title="Monitoring">
            <span className="dot" />
            Live intel
          </span>
          <span className="meta">{plural(stream.length, "report")} about your code</span>
          <span className="spacer" />
          <button className="link-btn" onClick={() => onOpenBoard()}>
            Open stream
          </button>
        </header>
        <div className="room-stream">
          {stream.length === 0 ? (
            <p className="hint room-quiet">No report concerns your code right now. New ones appear here as your sources are read.</p>
          ) : (
            BANDS.map((band) => {
              const inBand = stream.filter((i) => i.band === band);
              if (inBand.length === 0) return null;
              return (
                <div key={band} className="room-band" role="group" aria-label={BAND_LABEL[band]}>
                  <h3 className="section-label">{BAND_LABEL[band]}</h3>
                  {inBand.map((item) => (
                    <IntelCard key={item.id} item={item} fresh={arrived.has(item.id)} onOpen={() => setSheet({ kind: "intel", id: item.id })} />
                  ))}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {snapshot.settings.summaryProvider !== "off" && (
        <div className="room-summary">
          <DailySummary onOpen={(link) => setSheet(parseSummaryLink(link))} onBriefings={onOpenBriefings} />
        </div>
      )}

      <BoardSheet
        target={sheet}
        intel={view.intel}
        changes={view.changes}
        onOpen={setSheet}
        onClose={(closed) => setSheet((current) => (current === closed ? null : current))}
      />
    </div>
  );
}
