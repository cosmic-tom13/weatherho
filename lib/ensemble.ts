import type { DailyTemp } from "./types";
import type { RawEnsembleHourly } from "./openMeteo";

/** Round to 1 decimal place, preserving null. */
export function round1(n: number | null): number | null {
  if (n === null || Number.isNaN(n)) return null;
  return Math.round(n * 10) / 10;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** max − min; null if fewer than 1 value. */
function range(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.max(...values) - Math.min(...values);
}

/** Local date portion (YYYY-MM-DD) of an Open-Meteo local time string. */
function dateOf(isoLocal: string): string {
  return isoLocal.slice(0, 10);
}

/**
 * Reduce a raw ensemble (hourly temps per member) into per-day high/low.
 *
 * For each member we take the max/min temperature across each local day, then
 * report the ensemble MEAN of those member highs/lows plus the member SPREAD
 * (max − min across members). This is what makes an ensemble column comparable
 * to a deterministic one while still exposing uncertainty.
 */
export function reduceEnsemble(raw: RawEnsembleHourly): DailyTemp[] {
  const { time, members } = raw;
  const memberKeys = Object.keys(members);

  // Ordered list of unique local dates as they first appear.
  const dates: string[] = [];
  const seen = new Set<string>();
  for (const t of time) {
    const d = dateOf(t);
    if (!seen.has(d)) {
      seen.add(d);
      dates.push(d);
    }
  }

  // Precompute, per date, the hour indices belonging to it.
  const indicesByDate = new Map<string, number[]>();
  for (const d of dates) indicesByDate.set(d, []);
  time.forEach((t, i) => {
    indicesByDate.get(dateOf(t))!.push(i);
  });

  return dates.map((date) => {
    const idxs = indicesByDate.get(date)!;
    const memberHighs: number[] = [];
    const memberLows: number[] = [];

    for (const key of memberKeys) {
      const series = members[key];
      const dayTemps: number[] = [];
      for (const i of idxs) {
        const v = series[i];
        if (v !== null && v !== undefined && !Number.isNaN(v)) dayTemps.push(v);
      }
      if (dayTemps.length === 0) continue;
      memberHighs.push(Math.max(...dayTemps));
      memberLows.push(Math.min(...dayTemps));
    }

    return {
      date,
      highF: round1(mean(memberHighs)),
      lowF: round1(mean(memberLows)),
      highSpreadF: round1(range(memberHighs)),
      lowSpreadF: round1(range(memberLows)),
    };
  });
}
