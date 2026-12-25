// Display helpers for the Model Board grid.

/** "72°" or "–" for null. */
export function fmtTemp(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  return `${Math.round(n)}°`;
}

/** "72.4" style, one decimal, for consensus. */
export function fmtTemp1(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  return `${(Math.round(n * 10) / 10).toFixed(1)}°`;
}

/** Short weekday + day-of-month header, e.g. "Mon 14". */
export function fmtDayHeader(isoDate: string): { weekday: string; day: string } {
  // Parse as a local date (no timezone shift): append noon to avoid UTC rollback.
  const d = new Date(`${isoDate}T12:00:00`);
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  const day = d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
  return { weekday, day };
}

/**
 * Year-round temperature color scale: °F → hue, cold blue to hot red. The
 * summer end (83°F and up) keeps the board's original colors. Keep `.ramp` in
 * globals.css in step with these stops.
 */
const HUE_STOPS: Array<[number, number]> = [
  [10, 255],
  [32, 215],
  [50, 160],
  [65, 95],
  [83, 42],
  [97, 7],
];

/** Hue for a daily high, or null when there is no value. */
export function tempHue(f: number | null | undefined): number | null {
  if (f === null || f === undefined || Number.isNaN(f)) return null;
  const last = HUE_STOPS[HUE_STOPS.length - 1];
  if (f <= HUE_STOPS[0][0]) return HUE_STOPS[0][1];
  if (f >= last[0]) return last[1];
  const i = HUE_STOPS.findIndex(([t]) => f < t);
  const [t0, h0] = HUE_STOPS[i - 1];
  const [t1, h1] = HUE_STOPS[i];
  return Math.round(h0 + ((f - t0) / (t1 - t0)) * (h1 - h0));
}
