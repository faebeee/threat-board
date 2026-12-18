import { createContext, useContext, useId, type KeyboardEvent, type ReactNode } from "react";

interface TabsState {
  value: string;
  select: (value: string) => void;
  /** Base of the ids that tie tabs to their panel. */
  id: string;
}

const TabsContext = createContext<TabsState | null>(null);

function useTabs(part: string): TabsState {
  const state = useContext(TabsContext);
  if (!state) throw new Error(`<Tabs.${part}> must be inside <Tabs>`);
  return state;
}

const tabId = (base: string, value: string) => `${base}tab-${value}`;
const panelId = (base: string) => `${base}panel`;

export interface TabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}

/**
 * Tabs that switch what is shown below them (DESIGN_SPEC.md "Segmented"), following the ARIA tabs pattern:
 * one tab stop, arrow keys, Home and End move between tabs, and the panel is named by the selected tab.
 * The root renders no element, so the list and the panel can sit anywhere inside it.
 *
 * ```tsx
 * <Tabs value={tab} onChange={setTab}>
 *   <Tabs.List label="Kind of finding">
 *     <Tabs.Tab value="packages">Vulnerabilities 4</Tabs.Tab>
 *     <Tabs.Tab value="risks">Other risks 2</Tabs.Tab>
 *   </Tabs.List>
 *   <Tabs.Panel>{tab === "packages" ? <Packages /> : <Risks />}</Tabs.Panel>
 * </Tabs>
 * ```
 */
function TabsRoot<T extends string>({ value, onChange, children }: TabsProps<T>) {
  const id = useId();
  // Tabs.Tab only ever passes back one of the values it was given.
  const select = (next: string) => onChange(next as T);
  return <TabsContext value={{ value, select, id }}>{children}</TabsContext>;
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity };

function TabList({ label, small = true, children }: { label: string; small?: boolean; children: ReactNode }) {
  return (
    <div className={small ? "segmented small" : "segmented"} role="tablist" aria-label={label}>
      {children}
    </div>
  );
}

function Tab({ value, title, children }: { value: string; title?: string; children: ReactNode }) {
  const { value: current, select, id } = useTabs("Tab");
  const selected = value === current;

  /** Arrow keys, Home and End move to another tab of the same list and select it. */
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const step = STEPS[e.key];
    const list = e.currentTarget.closest('[role="tablist"]');
    if (step === undefined || !list) return;
    e.preventDefault();
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const at = tabs.indexOf(e.currentTarget);
    const next = step === -Infinity ? 0 : step === Infinity ? tabs.length - 1 : (at + step + tabs.length) % tabs.length;
    tabs[next].focus();
    select(tabs[next].dataset.value ?? "");
  }

  return (
    <button
      role="tab"
      id={tabId(id, value)}
      data-value={value}
      aria-selected={selected}
      aria-controls={panelId(id)}
      tabIndex={selected ? undefined : -1}
      title={title}
      onClick={() => select(value)}
      onKeyDown={onKeyDown}
    >
      {children}
    </button>
  );
}

/** What the selected tab shows. */
function TabPanel({ className, children }: { className?: string; children: ReactNode }) {
  const { value, id } = useTabs("Panel");
  return (
    <div role="tabpanel" id={panelId(id)} aria-labelledby={tabId(id, value)} className={className}>
      {children}
    </div>
  );
}

export const Tabs = Object.assign(TabsRoot, { List: TabList, Tab, Panel: TabPanel });
