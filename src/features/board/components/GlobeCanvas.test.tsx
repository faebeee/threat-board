import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { buildGlobe } from "../model/globe";
import { satelliteAt } from "../model/satellites";
import { project } from "../model/sphere";
import { GlobeCanvas, type GlobeCanvasProps } from "./GlobeCanvas";

const shop = makeFolder();
const globe = buildGlobe({ projects: [shop], packages: [makePackage({ tier: "act", severity: "critical" })], inventory: null, lit: () => true, focus: null });
const finding = globe.findings[0];
// The canvas is 800 × 500, so the globe's centre is at 400, 250 and its radius 210.
const stage = { cx: 400, cy: 250, radius: 210 };
const at = project(finding.at, { yaw: 0, pitch: 0, zoom: 1 }, stage);

/** A 2D context that counts frames and records the text drawn. */
function fakeContext() {
  const state = { frames: 0, texts: [] as string[], lines: [] as string[], canvas: { width: 0, height: 0 } };
  const target: Record<string | symbol, unknown> = state;
  const ctx = new Proxy(target, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "clearRect") return () => state.frames++;
      if (key === "fillText") return (t: string) => state.texts.push(t);
      if (key === "lineTo") return (x: number, y: number) => state.lines.push(`${Math.round(x)},${Math.round(y)}`);
      if (key === "measureText") return (t: string) => ({ width: t.length * 6 });
      if (key === "createRadialGradient") return () => ({ addColorStop: () => {} });
      return () => {};
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  return state;
}

function reduceMotion(on: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
  );
}

let frames: FrameRequestCallback[];
/** Runs the frames that are waiting, a few times over, as the browser would. */
function tick(times = 3) {
  for (let i = 0; i < times; i++) {
    const now = performance.now() + 2000 * (i + 1);
    const waiting = frames.splice(0);
    act(() => waiting.forEach((f) => f(now)));
  }
}

function setup(o: Partial<GlobeCanvasProps> = {}) {
  const props: GlobeCanvasProps = {
    globe,
    label: "Exposure globe",
    pointed: null,
    focusOn: null,
    busy: false,
    crowded: false,
    callouts: [],
    tip: createRef<HTMLElement>(),
    onPoint: vi.fn(),
    onPick: vi.fn(),
    ...o,
  };
  const r = render(<GlobeCanvas {...props} />);
  const canvas = screen.getByLabelText(/^Exposure globe\. Arrow keys turn the globe/);
  return { ...r, props, canvas };
}

describe("GlobeCanvas", () => {
  beforeEach(() => {
    frames = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 500,
      right: 800,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("does nothing without a canvas, but stays usable from the keyboard", () => {
    reduceMotion(false);
    const { canvas } = setup();
    expect(canvas).toHaveAttribute("tabindex", "0");
    expect(frames).toHaveLength(0);
  });

  it("draws at the screen's density, names what it shows, and keeps going while things move", () => {
    reduceMotion(false);
    vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(2);
    const ctx = fakeContext();
    const { canvas } = setup();
    tick(1);
    expect([(canvas as HTMLCanvasElement).width, (canvas as HTMLCanvasElement).height]).toEqual([1600, 1000]);
    expect(ctx.texts).toEqual(expect.arrayContaining(["shop", "lodash"]));
    expect(frames).toHaveLength(1);
  });

  it("with Reduce Motion stops drawing once nothing moves", () => {
    reduceMotion(true);
    const ctx = fakeContext();
    setup();
    tick();
    const drawn = ctx.frames;
    expect(drawn).toBeGreaterThan(0);
    expect(frames).toHaveLength(0);
  });

  it("points at and picks what is under the pointer", () => {
    reduceMotion(true);
    fakeContext();
    const { canvas, props } = setup();
    tick();
    fireEvent.pointerMove(canvas, { clientX: at.x, clientY: at.y });
    expect(props.onPoint).toHaveBeenCalledWith(`finding:${finding.name}`, at.x / 800);
    fireEvent.pointerDown(canvas, { clientX: at.x, clientY: at.y });
    fireEvent.pointerUp(canvas, { clientX: at.x, clientY: at.y });
    expect(props.onPick).toHaveBeenCalledWith(`finding:${finding.name}`);
    fireEvent.pointerDown(canvas, { clientX: 400, clientY: 250 });
    fireEvent.pointerUp(canvas, { clientX: 400, clientY: 250 });
    expect(props.onPick).toHaveBeenLastCalledWith(`project:${shop.id}`);
  });

  it("shows the watched services round the globe and picks one", () => {
    reduceMotion(true);
    const ctx = fakeContext();
    const { canvas, props } = setup({ satellites: [{ kind: "service", folderIds: [], id: "gh", name: "GitHub", state: "warn", text: "Degraded" }] });
    tick();
    expect(ctx.texts).toEqual(expect.arrayContaining(["GitHub", "Degraded"]));
    const spot = satelliteAt(0, 1, { yaw: 0, pitch: 0, zoom: 1 }, stage);
    fireEvent.pointerDown(canvas, { clientX: spot.x, clientY: spot.y });
    fireEvent.pointerUp(canvas, { clientX: spot.x, clientY: spot.y });
    expect(props.onPick).toHaveBeenCalledWith("service:gh");
  });

  it("turns when dragged, zooms with the buttons, wheel and keys, and resets", async () => {
    reduceMotion(true);
    fakeContext();
    const { canvas, props } = setup();
    tick();
    const reset = screen.getByRole("button", { name: "Reset the view" });
    const out = screen.getByRole("button", { name: "Zoom out" });
    expect(reset).toBeDisabled();
    expect(out).toBeDisabled();

    fireEvent.pointerDown(canvas, { clientX: 300, clientY: 300 });
    fireEvent.pointerMove(canvas, { clientX: 360, clientY: 300 });
    fireEvent.pointerUp(canvas, { clientX: 360, clientY: 300 });
    tick();
    expect(reset).toBeEnabled();
    expect(props.onPick).not.toHaveBeenCalled();

    await userEvent.click(reset);
    tick();
    expect(reset).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    tick();
    expect(out).toBeEnabled();
    await userEvent.click(out);
    tick();
    expect(out).toBeDisabled();

    fireEvent.wheel(canvas, { deltaY: -400, clientX: 400, clientY: 250 });
    tick();
    expect(out).toBeEnabled();

    canvas.focus();
    await userEvent.keyboard("0");
    tick();
    expect(out).toBeDisabled();
    await userEvent.keyboard("{ArrowLeft}");
    tick();
    expect(reset).toBeEnabled();
    await userEvent.keyboard("+");
    tick();
    expect(out).toBeEnabled();
  });

  it("puts the tooltip's anchor on the pointed finding, and draws callout lines", () => {
    reduceMotion(true);
    const ctx = fakeContext();
    const tip = createRef<HTMLDivElement>();
    const card = document.createElement("button");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
      left: 600,
      top: 20,
      width: 180,
      height: 60,
      right: 780,
      bottom: 80,
      x: 600,
      y: 20,
      toJSON: () => ({}),
    });
    render(
      <>
        <div ref={tip} />
        <GlobeCanvas
          globe={globe}
          label="g"
          pointed={`finding:${finding.name}`}
          focusOn={null}
          busy={false}
          crowded={false}
          callouts={[{ name: finding.name, card: { current: card } }]}
          tip={tip}
          onPoint={vi.fn()}
          onPick={vi.fn()}
        />
      </>,
    );
    tick();
    expect(tip.current?.style.visibility).toBe("visible");
    expect(tip.current?.style.translate).toBe(`${Number(at.x.toFixed(1))}px ${Number(at.y.toFixed(1))}px`);
    // From the finding up or down to the card's middle, then across to its edge.
    expect(ctx.lines).toEqual(expect.arrayContaining([`${Math.round(at.x)},50`, "600,50"]));
  });

  it("stops while the window is hidden and starts again when it shows", () => {
    reduceMotion(false);
    fakeContext();
    setup();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    tick(1);
    expect(frames).toHaveLength(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(frames).toHaveLength(1);
  });
});
