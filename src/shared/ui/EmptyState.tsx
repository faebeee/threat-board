import type { ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * What a list shows when it has nothing to show, and what to do about it.
 *
 * ```tsx
 * <EmptyState allClear>
 *   <EmptyState.Title>No known vulnerabilities</EmptyState.Title>
 *   <EmptyState.Text>All 120 installed packages were checked.</EmptyState.Text>
 * </EmptyState>
 * ```
 */
function EmptyStateRoot({ allClear = false, children }: { /** Shows a green check: nothing found is good news. */ allClear?: boolean; children: ReactNode }) {
  return (
    <div className="empty-state">
      {allClear && <Icon name="check" size={28} color="var(--accent)" />}
      {children}
    </div>
  );
}

function EmptyStateTitle({ children }: { children: ReactNode }) {
  return <strong>{children}</strong>;
}

function EmptyStateText({ children }: { children: ReactNode }) {
  return <span>{children}</span>;
}

export const EmptyState = Object.assign(EmptyStateRoot, { Title: EmptyStateTitle, Text: EmptyStateText });
