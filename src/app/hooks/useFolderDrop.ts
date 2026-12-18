import { useEffect, useRef, useState } from "react";
import { unsubscribe, onFolderDrop } from "@/shared/api";

/** Folders dropped anywhere on the window go to `onDrop`. Returns whether something is being dragged over the window. */
export function useFolderDrop(onDrop: (paths: string[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  // The latest handler, without subscribing again on every render.
  const handler = useRef(onDrop);
  useEffect(() => {
    handler.current = onDrop;
  });
  useEffect(() => {
    const subscription = onFolderDrop(
      (state) => setDragging(state === "hover"),
      (paths) => handler.current(paths),
    );
    return () => unsubscribe(subscription);
  }, []);
  return dragging;
}
