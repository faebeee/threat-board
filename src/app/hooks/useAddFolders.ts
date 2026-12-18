import { useCallback, useState } from "react";
import { api, pickFolders } from "@/shared/api";
import { errorText } from "@/shared/lib/format";

/**
 * Adds folders to monitor, from the folder picker or a drop. When one folder is added, `onAdded` receives its id,
 * so the board can switch to it. The last failure is kept until it is cleared.
 */
export function useAddFolders(onAdded: (id: string) => void) {
  const [error, setError] = useState("");

  const add = useCallback(
    async (paths: string[]) => {
      setError("");
      for (const path of paths) {
        try {
          const id = await api.addFolder(path);
          if (paths.length === 1) onAdded(id);
        } catch (e) {
          setError(errorText(e));
        }
      }
    },
    [onAdded],
  );

  const choose = useCallback(async () => {
    const picked = await pickFolders();
    if (picked.length) await add(picked);
  }, [add]);

  return { add, choose, error, clearError: () => setError("") };
}
