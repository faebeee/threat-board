import { describe, expect, it } from "vitest";
import { isOpenableLink, parseSummaryLink } from "./links";

describe("parseSummaryLink", () => {
  it.each([
    ["package:/work/shop|npm|lodash", { kind: "package", key: "/work/shop|npm|lodash" }],
    ["risk:/work/shop|risk|secret:1", { kind: "risk", key: "/work/shop|risk|secret:1" }],
    ["news:rss:feed#https://x.example/1", { kind: "intel", id: "news:rss:feed#https://x.example/1" }],
    ["changes:", { kind: "changes" }],
  ])("opens %s", (link, target) => {
    expect(parseSummaryLink(link)).toEqual(target);
    expect(isOpenableLink(link)).toBe(true);
  });

  it.each(["more:", "service:x", "nonsense"])("opens nothing for %s", (link) => {
    expect(parseSummaryLink(link)).toBeNull();
    expect(isOpenableLink(link)).toBe(false);
  });
});
