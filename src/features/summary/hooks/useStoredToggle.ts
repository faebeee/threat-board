import { useCallback, useState } from "react";

/** An open/closed state that survives restarts, stored in localStorage as "open" or "closed". */
export function useStoredToggle(key: string, initial: boolean): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored === null ? initial : stored !== "closed";
  });
  const toggle = useCallback(() => {
    setOpen((was) => {
      localStorage.setItem(key, was ? "closed" : "open");
      return !was;
    });
  }, [key]);
  return [open, toggle];
}
