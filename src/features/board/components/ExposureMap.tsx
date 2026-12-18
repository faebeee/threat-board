import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useSnapshot, type PackageRow } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { MACHINE_ID } from "@/shared/lib/folders";
import { SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { Icon, SeverityChip } from "@/shared/ui";
import { MapTip } from "./MapTip";
import { buildMap, litBy, mapProjects, MAP_SIZE, RINGS, type MapFilter, type MapFinding, type Point } from "../model/exposureMap";

export interface ExposureMapProps {
  /** The project in scope; the others are dimmed. */
  scope: string | null;
  /** A check is running: the sweep speeds up. */
  busy: boolean;
  /** Up to two findings that get a callout card, when the filter lights them. */
  callouts: PackageRow[];
  /** Which findings are lit. */
  filter: MapFilter;
  /** Findings new since the board was last marked as seen, for the "new" filter. */
  newKeys: ReadonlySet<string>;
  onOpen: (key: string) => void;
  onScope: (folderId: string) => void;
}

const ZOOM = { min: 0.7, max: 2, step: 1.2 };
/** Where the leader lines meet the callout cards, in view-box units from the top and bottom. */
const CALLOUT_Y = [30, MAP_SIZE.height - 30];
/** The view box's width stays between these, so a very flat or very tall card doesn't stretch the map. */
const WIDTH = { min: 520, max: 1400 };

/** The width of a callout card and its gap to the edge, in pixels, as `.map-callout` in features.css sets them. */
const calloutPixels = (stage: number) => Math.min(260, Math.max(200, stage * 0.31)) + stage * 0.015;
/** Above this many findings only the serious ones get a name on the map. */
const LABEL_ALL = 14;

/**
 * The exposure map (DESIGN_SPEC.md §16.5): the projects in the middle, every installed package a dot fanned out
 * around its project, and every open finding a lit dot linked to it. Dots and projects are buttons, so the map works
 * from the keyboard; it can be zoomed and dragged.
 */
export function ExposureMap({ scope, busy, callouts, filter, newKeys, onOpen, onScope }: ExposureMapProps) {
  const { folders: projects, packages, machine, settings } = useSnapshot();
  const folders = useMemo(() => mapProjects(projects, machine, settings.machine), [projects, machine, settings.machine]);
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (w > 0 && h > 0) setSize({ w, h });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The view box takes the stage's shape, so the map fills the card without empty bands.
  const width = size ? Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, (MAP_SIZE.height * size.w) / size.h))) : MAP_SIZE.width;
  const units = size ? MAP_SIZE.height / size.h : 1;
  const lit = useMemo(() => litBy(filter, newKeys), [filter, newKeys]);
  const shown = callouts.filter(lit).slice(0, 2);
  const calloutEdge = size ? width - calloutPixels(size.w) * units : width * 0.675;
  const free = shown.length ? Math.round(calloutEdge - 10) : width;
  const map = useMemo(() => buildMap(folders, packages, { width, free, lit }), [folders, packages, width, free, lit]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pointed, setPointed] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; scale: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const { centre, crowded } = map;
  // View-box units per screen pixel, zoom included: text and gaps are sized with it, so they keep their size on screen.
  const u = units / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    svg.current?.style.setProperty("--u", String(u));
  }, [u]);
  const toView = (p: Point) => ({ x: (p.x - centre.x) * zoom + centre.x + pan.x, y: (p.y - centre.y) * zoom + centre.y + pan.y });
  const transform = `translate(${centre.x + pan.x} ${centre.y + pan.y}) scale(${zoom}) translate(${-centre.x} ${-centre.y})`;

  const rows = new Map(packages.map((p) => [p.key, p]));
  const folderName = (id: string) => folders.find((f) => f.id === id)?.name ?? "";
  const hubOf = new Map(map.hubs.map((h) => [h.folderId, h]));
  const labelAll = map.findings.length <= LABEL_ALL;
  // Crowded, only what needs action now gets a name; the rest show theirs on hover.
  const named = (f: MapFinding) => labelAll || f.act || f.severity === "critical" || (!crowded && f.severity === "high");
  const describe = (f: MapFinding) => {
    const row = rows.get(f.keys[0]);
    return `${f.name} ${row?.installs[0]?.version ?? ""}, ${SEVERITY_LABEL[f.severity].toLowerCase()}, ${f.folderIds.map(folderName).join(" and ")}`;
  };
  const tipFinding = map.findings.find((f) => f.name === pointed);
  const tipRow = tipFinding && rows.get(tipFinding.keys[0]);
  // Labels point away from the centre, unless that would run off the map or under the callout cards.
  const labelLeft = (p: Point) => {
    const right = shown.length ? calloutEdge : width;
    if (p.x < 90) return false;
    if (p.x > right - 100) return true;
    return p.x < centre.x;
  };
  // The tip opens away from the projects, or below the dot where that side has no room for it (about 280 px).
  const tipSide = (x: number): "left" | "right" | "below" => {
    const px = size ? (x / width) * size.w : x;
    if (x < centre.x) return px > 280 ? "left" : "below";
    return !size || size.w - px > 280 ? "right" : "below";
  };
  // This computer serves every project, so it stays lit whichever project is in scope.
  const dimmed = (folderIds: string[]) => (scope && !folderIds.includes(scope) && !folderIds.includes(MACHINE_ID) ? true : undefined);

  const press = (action: () => void) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    action();
  };
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    // Dots and projects handle their own clicks; anywhere else starts a drag.
    if ((e.target as Element).closest("[role=button]")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, scale: rect.width ? width / rect.width : 1 };
    // Keep the drag when the pointer leaves the map. It throws for a pointer that is already gone; the drag works without it.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* no capture */
    }
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    setPan((p) => ({ x: p.x + (e.clientX - d.x) * d.scale, y: p.y + (e.clientY - d.y) * d.scale }));
    drag.current = { ...d, x: e.clientX, y: e.clientY };
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const zoomBy = (by: number) => setZoom((z) => Math.min(ZOOM.max, Math.max(ZOOM.min, z * by)));
  const moved = zoom !== 1 || pan.x !== 0 || pan.y !== 0;

  const total = folders.reduce((s, f) => s + f.packageCount, 0);
  const where = `${plural(projects.length, "project")}${folders.length > projects.length ? " and this computer" : ""}`;
  const label = `Exposure map: ${plural(total, "installed package")} in ${where}; ${plural(map.findings.length, "vulnerable package")}`;

  return (
    <div className="map">
      <div className="map-stage" ref={stage} data-busy={busy || undefined}>
        <svg
          ref={svg}
          className="map-svg"
          data-crowded={crowded || undefined}
          viewBox={`0 0 ${width} ${MAP_SIZE.height}`}
          role="group"
          aria-label={label}
          data-dragging={dragging || undefined}
          data-focus={tipFinding ? true : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <defs>
            <radialGradient id="map-glow">
              <stop offset="0%" className="map-glow-in" />
              <stop offset="100%" className="map-glow-out" />
            </radialGradient>
            <linearGradient id="map-sweep" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" className="map-glow-out" />
              <stop offset="100%" className="map-sweep-edge" />
            </linearGradient>
          </defs>
          <g transform={transform}>
            <ellipse cx={centre.x} cy={centre.y} rx={RINGS.deep * map.stretch} ry={RINGS.deep} fill="url(#map-glow)" />
            <g transform={`translate(${centre.x} ${centre.y}) scale(${map.stretch} 1)`}>
              <path className="map-sweep" d={SWEEP} fill="url(#map-sweep)" />
            </g>
            {(["core", "direct", "indirect", "deep"] as const).map((ring) => (
              <g key={ring}>
                <ellipse className="map-ring" data-ring={ring} cx={centre.x} cy={centre.y} rx={RINGS[ring] * map.stretch} ry={RINGS[ring]} />
                {ring !== "core" && (
                  <text className="map-ring-label" x={centre.x + 4} y={centre.y - RINGS[ring] + 12}>
                    {ring}
                  </text>
                )}
              </g>
            ))}
            <path
              className="map-threads"
              d={map.dots
                .filter((d) => d.linked)
                .map((d) => {
                  const h = hubOf.get(d.folderId);
                  return h ? `M${h.x.toFixed(1)} ${h.y.toFixed(1)}L${d.x.toFixed(1)} ${d.y.toFixed(1)}` : "";
                })
                .join("")}
            />
            <g className="map-dots">
              {map.dots.map((d, i) => (
                <circle
                  key={i}
                  className={d.twinkle === null ? undefined : "tw"}
                  ref={(node) => {
                    if (node && d.twinkle !== null) node.style.setProperty("animation-delay", `${d.twinkle}s`);
                  }}
                  data-dim={dimmed([d.folderId])}
                  cx={d.x.toFixed(1)}
                  cy={d.y.toFixed(1)}
                  r={i % 3 ? 1.6 : 2.2}
                />
              ))}
            </g>
            {map.findings.map((f) =>
              f.folderIds.map((id) => {
                const h = hubOf.get(id);
                if (!h) return null;
                const shared = f.folderIds.length > 1;
                const d = shared
                  ? `M${h.x.toFixed(1)} ${h.y.toFixed(1)}Q${((h.x + f.x) / 2 + (f.y - h.y) * 0.15).toFixed(1)} ${((h.y + f.y) / 2 - (f.x - h.x) * 0.15).toFixed(1)} ${f.x.toFixed(1)} ${f.y.toFixed(1)}`
                  : `M${h.x.toFixed(1)} ${h.y.toFixed(1)}L${f.x.toFixed(1)} ${f.y.toFixed(1)}`;
                return (
                  <path
                    key={`${f.name}|${id}`}
                    className={shared ? "map-link shared" : "map-link"}
                    data-level={f.severity}
                    data-dim={dimmed(f.folderIds)}
                    data-on={pointed === f.name || undefined}
                    d={d}
                  />
                );
              }),
            )}
            {map.findings.map((f) => (
              <g
                key={f.name}
                className="map-finding"
                role="button"
                tabIndex={0}
                aria-label={describe(f)}
                data-level={f.severity}
                data-active={pointed === f.name || undefined}
                data-dim={dimmed(f.folderIds)}
                onClick={() => onOpen(f.keys[0])}
                onKeyDown={press(() => onOpen(f.keys[0]))}
                onPointerEnter={() => setPointed(f.name)}
                onPointerLeave={() => setPointed(null)}
                onFocus={() => setPointed(f.name)}
                onBlur={() => setPointed(null)}
              >
                {f.act && <circle className="pulse" cx={f.x} cy={f.y} r={8} />}
                <circle className="map-hit" cx={f.x} cy={f.y} r={11} />
                <circle className="map-lit" cx={f.x} cy={f.y} r={f.severity === "critical" ? 5.5 : 4.5} />
                {(named(f) || (crowded && f.folderIds.length > 1)) && (
                  <text
                    className="map-finding-label"
                    x={f.x + (labelLeft(f) ? -1 : 1) * (6 + 6 * u)}
                    y={f.y + 4 * u}
                    textAnchor={labelLeft(f) ? "end" : "start"}
                  >
                    {named(f) && f.name}
                    {/* Crowded, shared lines wait for the pointer; the count says how many projects use the package. */}
                    {crowded && f.folderIds.length > 1 && <tspan className="map-finding-count">{`${named(f) ? " " : ""}×${f.folderIds.length}`}</tspan>}
                  </text>
                )}
              </g>
            ))}
            {map.hubs.map((h) => {
              const right = Math.cos((h.angle * Math.PI) / 180) >= 0;
              const up = Math.sin((h.angle * Math.PI) / 180) < 0;
              const tx = h.x + (right ? 1 : -1) * (h.r + 8 * u);
              const ty = h.y + (up ? -h.r - 18 * u : h.r + 14 * u);
              return (
                <g
                  key={h.folderId}
                  className="map-hub"
                  // This computer is not a project, so it cannot be put in scope.
                  {...(h.folderId === MACHINE_ID
                    ? { role: "img" }
                    : {
                        role: "button",
                        tabIndex: 0,
                        "aria-pressed": scope === h.folderId,
                        onClick: () => onScope(h.folderId),
                        onKeyDown: press(() => onScope(h.folderId)),
                      })}
                  aria-label={`${h.name}: ${plural(h.packages, h.folderId === MACHINE_ID ? "tool" : "package")}, ${h.findings}`}
                  data-level={h.worst ?? undefined}
                  data-dim={dimmed([h.folderId])}
                  data-on={tipFinding?.folderIds.includes(h.folderId) || undefined}
                >
                  <circle className="map-hub-ring" cx={h.x} cy={h.y} r={h.r + 6} />
                  <circle className="map-hub-core" cx={h.x} cy={h.y} r={h.r} />
                  <path className="map-hub-mark" d={`M${h.x} ${h.y - 6}l5.2 3v6l-5.2 3-5.2-3v-6z`} />
                  <text className="map-hub-name" x={tx} y={ty} textAnchor={right ? "start" : "end"}>
                    {h.name}
                  </text>
                  <text className="map-hub-meta" x={tx} y={ty + 14 * u} textAnchor={right ? "start" : "end"}>
                    {h.packages.toLocaleString("en")} · {h.findings}
                  </text>
                </g>
              );
            })}
          </g>
          {shown.map((row, i) => {
            const f = map.findings.find((x) => x.keys.includes(row.key));
            if (!f) return null;
            const p = toView(f);
            const y = CALLOUT_Y[i];
            return (
              <path key={row.key} className="map-leader" d={`M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${p.x.toFixed(1)} ${y}L${calloutEdge.toFixed(1)} ${y}`} />
            );
          })}
        </svg>
        {tipFinding && tipRow && (
          <MapTip
            row={tipRow}
            projects={tipFinding.folderIds.map(folderName)}
            left={(toView(tipFinding).x / width) * 100}
            top={(toView(tipFinding).y / MAP_SIZE.height) * 100}
            side={tipSide(toView(tipFinding).x)}
          />
        )}
        {shown.map((row, i) => {
          const f = map.findings.find((x) => x.keys.includes(row.key));
          return (
            <button
              key={row.key}
              className="callout map-callout"
              data-at={i === 0 ? "top" : "bottom"}
              data-level={row.severity}
              onClick={() => onOpen(row.key)}
            >
              <span className="callout-head">
                <SeverityChip level={row.severity}>{SEVERITY_SHORT[row.severity]}</SeverityChip>
                {row.malware ? <span className="flag">Malware</span> : row.exploited && <span className="flag">Exploited</span>}
              </span>
              <strong className="mono">{row.name}</strong>
              <span className="callout-meta mono">
                {row.installs[0]?.version ?? ""}
                {row.fix ? (
                  <>
                    {" → "}
                    <span className="ver-new">{row.fix}</span>
                  </>
                ) : (
                  row.malware && " → remove"
                )}
                <span className="sans"> · {(f?.folderIds ?? [row.folderId]).map(folderName).join(", ")}</span>
              </span>
            </button>
          );
        })}
        <div className="map-zoom" role="group" aria-label="Zoom">
          <button className="icon-btn" aria-label="Zoom in" disabled={zoom >= ZOOM.max} onClick={() => zoomBy(ZOOM.step)}>
            <Icon name="plus" size={14} />
          </button>
          <button className="icon-btn" aria-label="Zoom out" disabled={zoom <= ZOOM.min} onClick={() => zoomBy(1 / ZOOM.step)}>
            <Icon name="minus" size={14} />
          </button>
          <button
            className="icon-btn"
            aria-label="Reset the view"
            disabled={!moved}
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <Icon name="refresh" size={14} />
          </button>
        </div>
      </div>
      <div className="map-foot">
        <span className="legend">
          <span className="key-dot" /> Package
        </span>
        <span className="legend">
          <span className="key-dot" data-level="critical" /> Vulnerable
        </span>
        {map.findings.some((f) => f.folderIds.length > 1) && (
          <span className="legend">
            <span className="key-arc" /> Shared vulnerable package
          </span>
        )}
        <span className="spacer" />
        <span className="hint">Drag to pan · click a dot to open it · click a project to show only it</span>
      </div>
      {map.findings.length === 0 && (
        <p className="map-calm">
          <Icon name="check" size={14} /> {calm(filter, packages)}
        </p>
      )}
    </div>
  );
}

/** What the map says when the filter lights nothing. */
function calm(filter: MapFilter, packages: PackageRow[]): string {
  if (filter === "act") return "Nothing to act on now";
  if (filter === "new") return "No new findings since you last looked";
  return `Nothing needs action · ${packages.length === 0 ? "no findings" : "all findings dismissed"}`;
}

/** A 50° wedge from the centre out to the deep ring; CSS turns it round the centre (its origin). */
const SWEEP = (() => {
  const r = RINGS.deep;
  const t = (-50 * Math.PI) / 180;
  return `M0 0L${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}A${r} ${r} 0 0 1 ${r} 0Z`;
})();
