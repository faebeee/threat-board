import { useEffect, useState } from "react";
import { api, useSnapshot, type Inventory } from "@/shared/api";

/**
 * Every installed package of every project, for the exposure globe's detail; null until it is loaded. It loads
 * again after each check. A failure leaves it null: the globe then shows stand-in dots, as it does while loading.
 */
export function useInventory(): Inventory[] | null {
  const { lastCheck, folders } = useSnapshot();
  const [inventory, setInventory] = useState<Inventory[] | null>(null);
  const scanned = folders.map((f) => `${f.id}:${f.lastScan}`).join("|");
  useEffect(() => {
    let current = true;
    api.inventory().then(
      (list) => current && setInventory(list),
      () => current && setInventory(null),
    );
    return () => {
      current = false;
    };
  }, [lastCheck, scanned]);
  return inventory;
}
