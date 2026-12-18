import { render, type RenderOptions } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { vi } from "vitest";
import { SnapshotProvider, type Snapshot } from "@/shared/api";
import { ToastProvider } from "@/shared/ui";
import { makeSnapshot, NOW } from "./fixtures";

export interface RenderWithBoardOptions extends Omit<RenderOptions, "wrapper"> {
  snapshot?: Snapshot;
  /** Freezes the clock at `NOW`, so relative times are stable. Timers keep running. */
  frozenClock?: boolean;
}

/**
 * Renders a component inside the app's providers, with a user-event session.
 * `rerenderWith` swaps the snapshot, as a backend update would.
 */
export function renderWithBoard(ui: ReactElement, { snapshot = makeSnapshot(), frozenClock = true, ...options }: RenderWithBoardOptions = {}) {
  if (frozenClock) vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] });
  const user = userEvent.setup();
  const wrap = (s: Snapshot) =>
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <ToastProvider>
          <SnapshotProvider snapshot={s}>{children}</SnapshotProvider>
        </ToastProvider>
      );
    };
  const result = render(ui, { wrapper: wrap(snapshot), ...options });
  return {
    ...result,
    user,
    rerenderWith: (next: Snapshot, nextUi: ReactElement = ui) => result.rerender(<SnapshotProvider snapshot={next}>{nextUi}</SnapshotProvider>),
  };
}
