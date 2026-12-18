import { api, type ImageRow } from "@/shared/api";
import { SeverityChip, useAction } from "@/shared/ui";

export interface ImageScanResultProps {
  row: ImageRow;
  /** Trivy is installed, so the image can be scanned. */
  canScan: boolean;
}

/** The Trivy result of an image, or a button to scan it. */
export function ImageScanResult({ row, canScan }: ImageScanResultProps) {
  const run = useAction();
  const s = row.scan;
  const scanButton = (label: string) => (
    <button className="btn small" onClick={() => run(api.scanImage(row.image))}>
      {label}
    </button>
  );
  if (s?.running) return <span className="muted">Scanning. The first scan downloads the image…</span>;
  if (!s?.at) return canScan ? scanButton("Scan image") : <span className="muted">Not scanned</span>;
  return (
    <span className="image-result">
      {s.error ? (
        <span className="error-text">{s.error}</span>
      ) : s.critical + s.high + s.other === 0 ? (
        <span>None known</span>
      ) : (
        <>
          {s.critical > 0 && <SeverityChip level="critical">{s.critical} CRIT</SeverityChip>}
          {s.high > 0 && <SeverityChip level="high">{s.high} HIGH</SeverityChip>}
          <span className="muted">{s.other > 0 && `${s.other} other`}</span>
        </>
      )}
      {canScan && scanButton("Scan again")}
    </span>
  );
}
