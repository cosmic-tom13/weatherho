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
 * Subtle diverging tint for a temperature (blue = cold → red = hot).
 * Returns an hsl() string suitable as a light cell background.
 */
export function tempBg(f: number | null | undefined): string {
  if (f === null || f === undefined || Number.isNaN(f)) return "transparent";
  const t = Math.max(0, Math.min(1, (f - 10) / 90)); // 10°F..100°F
  const hue = 220 * (1 - t); // 220 (blue) → 0 (red)
  return `hsl(${hue.toFixed(0)}, 75%, 90%)`;
}

/**
 * Heat tint for the model-disagreement (spread) row: near-white when models
 * agree, deepening red as the range grows. Saturates around 12°F.
 */
export function spreadBg(rangeF: number | null | undefined): string {
  if (rangeF === null || rangeF === undefined || Number.isNaN(rangeF)) {
    return "transparent";
  }
  const t = Math.max(0, Math.min(1, rangeF / 12));
  return `rgba(220, 45, 45, ${(t * 0.55).toFixed(2)})`;
}
