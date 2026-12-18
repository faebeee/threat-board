import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

const DURATION = 400;

/** A number that counts to its new value in 400 ms when it changes (DESIGN_SPEC.md §16.11 "Count"). */
export function CountUp({ value }: { value: number }) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (still || start === value) return;
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now: number) {
      const t = Math.min(1, (now - began) / DURATION);
      setShown(Math.round(start + (value - start) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, still]);
  return <>{(still ? value : shown).toLocaleString("en")}</>;
}
