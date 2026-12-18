import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { IntelItem } from "../model/intel";
import { makeIntelItem, makePackage, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
import { IntelSheet } from "./IntelSheet";

const item = (o: Partial<IntelItem>): IntelItem => makeIntelItem({ id: "news:1", title: "Report", source: "Feed", ...o });

const urgent = item({
  id: "adv:1",
  kind: "advisory",
  title: "Lodash command injection",
  band: "act",
  relevant: true,
  severity: "critical",
  exploited: true,
  note: "Update now.",
});

const quiet = item({ id: "news:2", title: "Unrelated breach", related: [{ id: "news:3", source: "Other", title: "Also", url: "", published: NOW - 7200 }] });

describe("IntelSheet", () => {
  it("explains the rating, links related reports and offers the fix", async () => {
    const row = makePackage();
    const onPackage = vi.fn();
    const report = {
      ...urgent,
      cves: ["CVE-2021-23337"],
      evidence: [{ kind: "ok" as const, text: "lodash 4.17.15 is installed" }],
      rows: [row],
      related: quiet.related,
    };
    const { user } = renderWithBoard(<IntelSheet item={report} onPackage={onPackage} onClose={() => {}} />, { snapshot: makeSnapshot({ packages: [row] }) });
    expect(screen.getByText("Exploited in the wild · CISA KEV")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Why this rating" })).toHaveTextContent("lodash 4.17.15 is installed");
    expect(screen.getByRole("region", { name: "Related reports" })).toHaveTextContent("Also");
    expect(screen.getByText("Update lodash to 4.17.21 or later.")).toBeInTheDocument();
    expect(screen.getByText("npm install lodash@4.17.21")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open lodash in shop" }));
    expect(onPackage).toHaveBeenCalledWith(row.key);
    await user.click(screen.getByRole("link", { name: "Open source" }));
    expect(openUrl).toHaveBeenCalledWith(urgent.url);
  });

  it("says when nothing matches the user's code", () => {
    renderWithBoard(<IntelSheet item={quiet} onPackage={() => {}} onClose={() => {}} />);
    expect(screen.getByText("Nothing in this report matches a package in this project.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Fix" })).toBeNull();
  });
});
