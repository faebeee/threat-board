import { describe, expect, it } from "vitest";
import { makeImage } from "@/test/fixtures";
import { filterImages, imageNotes } from "./images";

describe("images", () => {
  it("filterImages searches image names", () => {
    const node = makeImage({ image: "node:16" });
    expect(filterImages([node, makeImage({ image: "nginx" })], " node")).toEqual([node]);
  });

  it("imageNotes joins the notes and warns about a floating tag", () => {
    expect(imageNotes(makeImage({ notes: ["Node.js 16: support ended"], floating: true }))).toBe(
      "Node.js 16: support ended. No fixed version, so it can change without notice",
    );
    expect(imageNotes(makeImage())).toBe("");
  });
});
