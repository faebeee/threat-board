import { createContext, useContext, useId, type ReactNode } from "react";
import { cx } from "@/shared/lib/classNames";

const PanelTitleContext = createContext<string | null>(null);

interface PartProps {
  className?: string;
  children: ReactNode;
}

/**
 * A bordered section of the board (DESIGN_SPEC.md "Panel"), named by its `Panel.Title`.
 *
 * ```tsx
 * <Panel className="intel">
 *   <Panel.Header><Panel.Title>Live intel</Panel.Title></Panel.Header>
 *   <Panel.Body>…</Panel.Body>
 * </Panel>
 * ```
 */
function PanelRoot({ className, children }: PartProps) {
  const titleId = useId();
  return (
    <section className={cx("panel", className)} aria-labelledby={titleId}>
      <PanelTitleContext value={titleId}>{children}</PanelTitleContext>
    </section>
  );
}

/** A bar of the panel: the title and controls, or with `sub`, a slimmer bar of filters under it. */
function PanelHeader({ sub = false, className, children }: PartProps & { sub?: boolean }) {
  return <div className={cx("panel-head", sub && "sub-head", className)}>{children}</div>;
}

/** The heading that names the panel. `level` 1 is for a panel that is the whole screen. */
function PanelTitle({ level = 2, className, children }: PartProps & { level?: 1 | 2 }) {
  const id = useContext(PanelTitleContext);
  if (id === null) throw new Error("<Panel.Title> must be inside a <Panel>");
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <Heading id={id} className={className}>
      {children}
    </Heading>
  );
}

/** The scrolling content of the panel. */
function PanelBody({ className, children }: PartProps) {
  return <div className={cx("panel-body", className)}>{children}</div>;
}

export const Panel = Object.assign(PanelRoot, { Header: PanelHeader, Title: PanelTitle, Body: PanelBody });
