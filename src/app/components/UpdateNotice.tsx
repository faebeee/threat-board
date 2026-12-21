import { api, useSnapshot } from "@/shared/api";
import { useAction } from "@/shared/ui";

/** Offers the new version of the app, when the backend found one, and installs it on request. */
export function UpdateNotice() {
  const { update } = useSnapshot();
  const run = useAction();
  if (!update) return null;
  if (update.installing) {
    return (
      <span className="update" role="status">
        Installing version {update.version}…
      </span>
    );
  }
  return (
    <button className="update" title={update.error ?? (update.notes || undefined)} onClick={() => run(api.installUpdate())}>
      Version {update.version} is ready · Restart to update
    </button>
  );
}
