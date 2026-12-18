/** "06:00" for 360 minutes after midnight, as a time input shows it. */
export function timeOfDay(minute: number): string {
  const m = Math.min(24 * 60 - 1, Math.max(0, Math.round(minute)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Minutes after midnight for "06:30"; null for anything that is not a time of day. */
export function minuteOf(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  return h < 24 && m < 60 ? h * 60 + m : null;
}
