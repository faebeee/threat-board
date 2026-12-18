import { useState } from "react";
import { ContainerList } from "@/features/containers";
import { VulnerabilityList, type TierFilter } from "@/features/packages";
import { openRisks, RiskList } from "@/features/risks";
import type { ImageRow, PackageRow, Risk, Severity } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { Panel, Tabs } from "@/shared/ui";

type ExposureTab = "packages" | "risks" | "images";

export interface ExposurePanelProps {
  packages: PackageRow[];
  risks: Risk[];
  images: ImageRow[];
  severity: Severity | null;
  onClearSeverity: () => void;
  showFolder: boolean;
  /** Installed packages that were checked. */
  checked: number;
  newKeys: Set<string>;
  selectedKey: string | null;
  onOpenPackage: (key: string) => void;
  onOpenRisk: (key: string) => void;
  onOpenImage: (key: string) => void;
}

/** "Exposure": vulnerable packages, other risks and container images of the projects in view, with one search. */
export function ExposurePanel(props: ExposurePanelProps) {
  const { packages, risks, images, showFolder, newKeys } = props;
  const [tab, setTab] = useState<ExposureTab>("packages");
  const [tier, setTier] = useState<TierFilter>("all");
  const [query, setQuery] = useState("");
  const openCount = packages.filter((p) => p.tier !== "dismissed").length;
  const searchLabel = tab === "packages" ? "Find a package or CVE" : "Find";
  return (
    <Tabs value={tab} onChange={setTab}>
      <Panel className="exposure">
        <Panel.Header>
          <Panel.Title>Exposure</Panel.Title>
          <Tabs.List label="Kind of finding">
            <Tabs.Tab value="packages" title={`${plural(openCount, "package")} with open advisories, out of ${props.checked.toLocaleString("en")}`}>
              Vulnerabilities {openCount}
            </Tabs.Tab>
            <Tabs.Tab value="risks" title="Secrets, workflows, very new releases, end of life and install scripts">
              Other risks {openRisks(risks).length}
            </Tabs.Tab>
            <Tabs.Tab value="images" title="Images in Dockerfiles, compose files and workflows">
              Containers {images.length}
            </Tabs.Tab>
          </Tabs.List>
          <span className="spacer" />
          <input
            type="search"
            className="panel-search"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Panel.Header>
        <Tabs.Panel className="tab-panel">
          {tab === "risks" && <RiskList risks={risks} query={query} showFolder={showFolder} newKeys={newKeys} onOpen={props.onOpenRisk} />}
          {tab === "images" && <ContainerList images={images} query={query} showFolder={showFolder} onOpen={props.onOpenImage} />}
          {tab === "packages" && (
            <VulnerabilityList
              rows={packages}
              tier={tier}
              onTier={setTier}
              severity={props.severity}
              onClearSeverity={props.onClearSeverity}
              query={query}
              showFolder={showFolder}
              checked={props.checked}
              newKeys={newKeys}
              selectedKey={props.selectedKey}
              onOpen={props.onOpenPackage}
            />
          )}
        </Tabs.Panel>
      </Panel>
    </Tabs>
  );
}
