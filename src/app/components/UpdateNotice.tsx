import { openExternal, useSnapshot } from "@/shared/api";
import { useAction } from "@/shared/ui";

/** Says that a newer release of the app is out, when the backend found one, and opens its release page. */
export function UpdateNotice() {
  const { update } = useSnapshot();
  const run = useAction();
  if (!update) return null;
  return (
    <button className="update" title="Pull the latest changes and run pnpm install:app to update" onClick={() => run(openExternal(update.url))}>
      Version {update.version} is out · See what's new
    </button>
  );
}
