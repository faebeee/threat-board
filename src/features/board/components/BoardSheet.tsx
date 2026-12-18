import { useSnapshot, type Changes } from "@/shared/api";
import { type IntelItem, IntelSheet } from "@/features/intel";
import type { SheetTarget } from "@/shared/lib/links";
import { ChangesSheet } from "@/features/changes";
import { ImageSheet } from "@/features/containers";
import { PackageSheet } from "@/features/packages";
import { RiskSheet } from "@/features/risks";

export interface BoardSheetProps {
  target: SheetTarget | null;
  intel: IntelItem[];
  changes: Changes;
  onOpen: (target: SheetTarget) => void;
  /** Called with the target whose sheet closed. */
  onClose: (target: SheetTarget) => void;
}

/** The side sheet for whatever is selected. Renders nothing when the target no longer exists, for example after a rescan. */
export function BoardSheet({ target, intel, changes, onOpen, onClose: onCloseTarget }: BoardSheetProps) {
  const { packages, risks, images } = useSnapshot();
  if (!target) return null;
  const onClose = () => onCloseTarget(target);
  switch (target.kind) {
    case "package": {
      const row = packages.find((p) => p.key === target.key);
      return row ? <PackageSheet row={row} onClose={onClose} /> : null;
    }
    case "risk": {
      const risk = risks.find((r) => r.key === target.key);
      return risk ? <RiskSheet risk={risk} onClose={onClose} /> : null;
    }
    case "image": {
      const image = images.find((i) => i.key === target.key);
      return image ? <ImageSheet row={image} onClose={onClose} /> : null;
    }
    case "intel": {
      // A grouped entry is found by any of its reports.
      const item = intel.find((i) => i.id === target.id || i.related.some((r) => r.id === target.id));
      return item ? <IntelSheet item={item} onPackage={(key) => onOpen({ kind: "package", key })} onClose={onClose} /> : null;
    }
    case "changes":
      return <ChangesSheet changes={changes} onOpen={(c) => onOpen({ kind: c.risk ? "risk" : "package", key: c.key })} onClose={onClose} />;
  }
}
