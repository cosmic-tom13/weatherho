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
