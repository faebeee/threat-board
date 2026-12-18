import type { Folder } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { coverageGaps } from "@/shared/lib/folders";

/** Says when a project could not be scanned, or when parts of it are not covered. Renders nothing when all is well. */
export function CoverageBanner({ folder }: { folder: Folder }) {
  const gaps = coverageGaps(folder);
  if (!folder.error && gaps === 0) return null;
  return (
    <div className="banner inline" role="status">
      {folder.error && <strong>{folder.error}. Showing the last successful scan.</strong>}
      {gaps > 0 && (
        <>
          <strong>{plural(gaps, "gap")} in coverage</strong>
          {folder.lockfiles
            .filter((l) => l.warning)
            .map((l) => (
              <span key={l.path}>
                <span className="mono">{l.path}</span>: {l.warning}
              </span>
            ))}
          {folder.uncovered.map((m) => (
            <span key={m}>
              <span className="mono">{m}</span> has no supported lockfile, so its dependencies are not checked
            </span>
          ))}
        </>
      )}
    </div>
  );
}
