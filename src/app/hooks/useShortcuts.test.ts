import { renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { isMac } from "@/shared/lib/platform";
import { useShortcuts } from "./useShortcuts";

const mod = isMac ? "Meta" : "Control";

describe("useShortcuts", () => {
  it("runs a shortcut with the platform's modifier key only", async () => {
    const user = userEvent.setup();
    const refresh = vi.fn();
    renderHook(() => useShortcuts({ r: refresh }));
    await user.keyboard("r");
    expect(refresh).not.toHaveBeenCalled();
    await user.keyboard(`{${mod}>}r{/${mod}}`);
    await user.keyboard(`{${mod}>}x{/${mod}}`);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("uses the latest actions, and stops on unmount", async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = renderHook(({ action }) => useShortcuts({ ",": action }), { initialProps: { action: first } });
    rerender({ action: second });
    await user.keyboard(`{${mod}>},{/${mod}}`);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
    await user.keyboard(`{${mod}>},{/${mod}}`);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
