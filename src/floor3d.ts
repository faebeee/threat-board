// The tilted floor shared by the 3D views (DESIGN_SPEC.md §16.9 and §17).
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export const TILT = 0.42; // vertical squash of the floor
export const LIFT = Math.sqrt(1 - TILT * TILT); // how much of a height shows on screen

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Floor point at `deg` (clockwise from 12 o'clock) and radius `r`. */
export function polar(deg: number, r: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
}

/** Projects floor coordinates (x, y around the centre, z up) onto the screen for a floor turned by `angle` degrees. */
export function projector(angle: number, cx: number, cy: number) {
  const r = (angle * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return (x: number, y: number, z = 0): [number, number] => [cx + x * cos - y * sin, cy + (x * sin + y * cos) * TILT - z * LIFT];
}

/** Turning the floor: drag, arrow keys, rotate buttons and double-click to reset, eased unless Reduce Motion is on. */
export function useOrbit(initial: number) {
  const [angle, setAngle] = useState(initial);
  const cur = useRef(initial);
  const target = useRef(initial);
  const anim = useRef(0);
  const drag = useRef<{ x: number; a: number } | null>(null);
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  function turnTo(a: number) {
    target.current = a;
    if (reducedMotion()) {
      cur.current = a;
      setAngle(a);
      return;
    }
    if (anim.current) return;
    const step = () => {
      const d = target.current - cur.current;
      cur.current = Math.abs(d) < 0.5 ? target.current : cur.current + d * 0.18;
      setAngle(cur.current);
      anim.current = cur.current === target.current ? 0 : requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }
  const turnBy = (d: number) => turnTo(target.current + d);
  const fromControl = (t: EventTarget) => !!(t as HTMLElement).closest("button, a");

  const handlers = {
    onKeyDown(e: KeyboardEvent) {
      if (e.target !== e.currentTarget) return;
      if (e.key === "ArrowLeft") turnBy(-15);
      else if (e.key === "ArrowRight") turnBy(15);
      else return;
      e.preventDefault();
    },
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (fromControl(e.target)) return;
      drag.current = { x: e.clientX, a: cur.current };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (!drag.current) return;
      const a = drag.current.a + (e.clientX - drag.current.x) * 0.4;
      cur.current = target.current = a;
      setAngle(a);
    },
    onPointerUp() {
      drag.current = null;
    },
    onPointerCancel() {
      drag.current = null;
    },
    onDoubleClick(e: React.MouseEvent) {
      if (!fromControl(e.target)) turnTo(initial);
    },
  };
  return { angle, turnBy, handlers };
}

/** A curve on the floor between two floor points, bowed toward the centre, as SVG path data. */
export function floorCurve(proj: (x: number, y: number) => [number, number], a: [number, number], b: [number, number]) {
  const m: [number, number] = [((a[0] + b[0]) / 2) * 0.8, ((a[1] + b[1]) / 2) * 0.8];
  const pts: string[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const x = (1 - u) ** 2 * a[0] + 2 * (1 - u) * u * m[0] + u * u * b[0];
    const y = (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * m[1] + u * u * b[1];
    const [sx, sy] = proj(x, y);
    pts.push(`${sx.toFixed(1)} ${sy.toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}
