import { TIMEZONE } from "./location";

/** Eastern-Time calendar parts for a given instant. */
export interface EtParts {
  /** YYYY-MM-DD in America/New_York. */
  dateStr: string;
  /** Hour 0..23 in America/New_York. */
  hour: number;
}

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hour12: false,
});

export function etParts(instant: Date = new Date()): EtParts {
  const parts = fmt.formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const y = get("year");
  const m = get("month");
  const d = get("day");
  // en-CA gives "24" for midnight; normalize to 0.
  let hour = parseInt(get("hour"), 10);
  if (hour === 24) hour = 0;
  return { dateStr: `${y}-${m}-${d}`, hour };
}

/** The ET calendar date used to key a daily run. */
export function etRunDate(instant: Date = new Date()): string {
  return etParts(instant).dateStr;
}

/** True when the local ET hour is the target pull hour (14 == 2 PM). */
export function isPullHourET(instant: Date = new Date(), targetHour = 14): boolean {
  return etParts(instant).hour === targetHour;
}
