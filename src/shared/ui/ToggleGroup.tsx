import { createContext, useContext, type ReactNode } from "react";

interface ToggleState {
  value: string;
  select: (value: string) => void;
}

const ToggleContext = createContext<ToggleState | null>(null);

export interface ToggleGroupProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}

/**
 * A segmented set of pressed buttons that filter the same content, where tabs would switch to other content.
 *
 * ```tsx
 * <ToggleGroup label="Show" value={show} onChange={setShow}>
 *   <ToggleGroup.Item value="relevant">Relevant</ToggleGroup.Item>
 *   <ToggleGroup.Item value="all">All</ToggleGroup.Item>
 * </ToggleGroup>
 * ```
 */
function ToggleGroupRoot<T extends string>({ label, value, onChange, children }: ToggleGroupProps<T>) {
  // Items only ever pass back one of the values they were given.
  const select = (next: string) => onChange(next as T);
  return (
    <ToggleContext value={{ value, select }}>
      <div className="segmented small" role="group" aria-label={label}>
        {children}
      </div>
    </ToggleContext>
  );
}

function ToggleItem({ value, children }: { value: string; children: ReactNode }) {
  const state = useContext(ToggleContext);
  if (!state) throw new Error("<ToggleGroup.Item> must be inside <ToggleGroup>");
  return (
    <button aria-pressed={state.value === value} onClick={() => state.select(value)}>
      {children}
    </button>
  );
}

export const ToggleGroup = Object.assign(ToggleGroupRoot, { Item: ToggleItem });
