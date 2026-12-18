import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

interface MenuState {
  open: boolean;
  /** Opened from the keyboard, so the first item takes the focus. */
  byKeyboard: boolean;
  toggle: (byKeyboard: boolean) => void;
  close: (returnFocus: boolean) => void;
  listId: string;
  trigger: RefObject<HTMLButtonElement | null>;
}

const MenuContext = createContext<MenuState | null>(null);

function useMenu(part: string): MenuState {
  const state = useContext(MenuContext);
  if (!state) throw new Error(`<Menu.${part}> must be inside <Menu>`);
  return state;
}

/**
 * A button that opens a list of actions. Esc or a press outside closes it; arrow keys move between items.
 *
 * ```tsx
 * <Menu className="project-switch">
 *   <Menu.Trigger>All projects</Menu.Trigger>
 *   <Menu.List>
 *     <Menu.Item current onSelect={() => pick(null)}>All projects</Menu.Item>
 *     <Menu.Separator />
 *     <Menu.Item onSelect={add}>Add project…</Menu.Item>
 *   </Menu.List>
 * </Menu>
 * ```
 */
function MenuRoot({ className, children }: { className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [byKeyboard, setByKeyboard] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const state: MenuState = {
    open,
    byKeyboard,
    toggle: (keyboard) => {
      setByKeyboard(keyboard);
      setOpen(!open);
    },
    close,
    listId,
    trigger,
  };
  return (
    <MenuContext value={state}>
      <div className={className} ref={root}>
        {children}
      </div>
    </MenuContext>
  );
}

/** The button that opens and closes the menu. Other button props, such as `title`, pass through. */
function MenuTrigger({ children, ...rest }: Omit<ComponentPropsWithoutRef<"button">, "onClick">) {
  const { open, toggle, listId, trigger } = useMenu("Trigger");
  return (
    <button
      {...rest}
      ref={trigger}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      // A click from Enter or Space has no pointer position, so detail is 0.
      onClick={(e) => toggle(e.detail === 0)}
    >
      {children}
    </button>
  );
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };

/** The items, shown while the menu is open. */
function MenuList({ children }: { children: ReactNode }) {
  const { open, byKeyboard, listId } = useMenu("List");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && byKeyboard) list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open, byKeyboard]);
  if (!open) return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = STEPS[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = step === -Infinity ? 0 : step === Infinity ? items.length - 1 : (at + step + items.length) % items.length;
    items[next]?.focus();
  }
  return (
    <div ref={list} id={listId} className="menu" role="menu" tabIndex={-1} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}

export interface MenuItemProps {
  /** Runs after the menu closed. */
  onSelect: () => void;
  /** Marks the item that is chosen now, such as the project in view. */
  current?: boolean;
  title?: string;
  children: ReactNode;
}

function MenuItem({ onSelect, current, title, children }: MenuItemProps) {
  const { close } = useMenu("Item");
  return (
    <button
      role="menuitem"
      aria-current={current}
      title={title}
      onClick={(e) => {
        close(e.detail === 0);
        onSelect();
      }}
    >
      {children}
    </button>
  );
}

function MenuSeparator() {
  return <hr />;
}

export const Menu = Object.assign(MenuRoot, { Trigger: MenuTrigger, List: MenuList, Item: MenuItem, Separator: MenuSeparator });
