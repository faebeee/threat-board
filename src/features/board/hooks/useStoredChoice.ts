import { useCallback, useState } from "react";

/** One of a few choices, remembered between restarts in localStorage under `key`. A stored value it doesn't know falls back to the first choice. */
export function useStoredChoice<T extends string>(key: string, choices: readonly T[]): [T, (choice: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key);
    return choices.find((c) => c === stored) ?? choices[0];
  });
  const choose = useCallback(
    (next: T) => {
      localStorage.setItem(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, choose];
}
