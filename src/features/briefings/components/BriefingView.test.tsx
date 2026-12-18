import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeBriefing } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
import { BriefingView } from "./BriefingView";

describe("BriefingView", () => {
  it("shows what happened section by section, and opens what is still on the board", async () => {
    const onOpen = vi.fn();
    const b = makeBriefing();
    const { user } = renderWithBoard(<BriefingView briefing={b} canOpen={(l) => l.startsWith("package:")} onOpen={onOpen} />);
    expect(screen.getByText("1 new finding, 1 news report.")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "New or more urgent" });
    expect(section).toHaveTextContent("Critical");
    expect(section).toHaveTextContent("lodash 4.17.15 · shop");
    await user.click(screen.getByRole("button", { name: "Open lodash 4.17.15" }));
    expect(onOpen).toHaveBeenCalledWith(b.sections[0].items[0].link);
    await user.click(screen.getByRole("link", { name: "A worm in npm" }));
    expect(openUrl).toHaveBeenCalledWith("https://example.com/worm");
    expect(screen.queryByText(/Written on this computer/)).toBeNull();
  });

  it("shows the model's narrative, and how many items were left out", () => {
    const b = makeBriefing({ model: "Apple Intelligence", points: [{ text: "Update lodash in shop.", link: "" }] });
    b.sections[0].more = 3;
    renderWithBoard(<BriefingView briefing={b} canOpen={() => false} onOpen={vi.fn()} />);
    expect(screen.getByText("Written on this computer by Apple Intelligence")).toBeInTheDocument();
    expect(screen.getByText("Update lodash in shop.")).toBeInTheDocument();
    expect(screen.getByText("and 3 more")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Open/ })).toBeNull();
  });

  it("says when nothing happened", () => {
    renderWithBoard(<BriefingView briefing={makeBriefing({ sections: [] })} canOpen={() => false} onOpen={vi.fn()} />);
    expect(screen.getByText("Nothing happened in these 24 hours.")).toBeInTheDocument();
  });
});
