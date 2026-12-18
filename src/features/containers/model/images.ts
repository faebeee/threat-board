import type { ImageRow } from "@/shared/api";

/** Notes shown under an image name: end of life, and a missing version tag. */
export const imageNotes = (i: ImageRow): string => [...i.notes, i.floating && "No fixed version, so it can change without notice"].filter(Boolean).join(". ");

/** Images whose name contains the search. */
export function filterImages(images: ImageRow[], query: string): ImageRow[] {
  const q = query.trim().toLowerCase();
  return images.filter((i) => !q || i.image.includes(q));
}
