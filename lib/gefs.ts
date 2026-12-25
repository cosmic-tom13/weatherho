import type { DailyTemp, GeoPoint } from "./types";
import { decodeTemperatureGrid, temperatureAtF } from "./grib2";
import { round1 } from "./ensemble";
import { DISPLAY_DAYS } from "./models";
import { etRunDate } from "./time";

/**
 * NOAA's own downscaled GEFS: the bias-corrected ensemble mean on the 2.5 km
 * NDGD CONUS grid, read from NOMADS one time step at a time via its GRIB filter
 * (a small box around the station, <1 KB each).
 *
 * The files hold temperatures at set times (3-hourly to F192, then 6-hourly),
 * not daily extremes, so highs can sit ~1°F under products that estimate the peak.
 *
 * Failure handling: brief errors are retried; a run that is missing or
 * incomplete falls back to the run before it; anything else throws, and the
 * pipeline then shows the raw Open-Meteo GEFS instead.
 */
const GEFS_BASE = process.env.GEFS_BASE ?? "https://nomads.ncep.noaa.gov";

const HOUR_MS = 3_600_000;
const RUN_EVERY_H = 6;
/** Runs are posted ~6.6 h after their nominal time; don't ask for newer ones. */
const MIN_RUN_AGE_H = 6;
const MAX_RUNS_TRIED = 3;
/** ~66 requests per pull, against NOMADS' limit of 120/min. */
const CONCURRENCY = 4;
const ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;
const RUN_TIMEOUT_MS = 75_000;
const RETRY_DELAY_MS = 1_000;

/** The run (or part of it) is not on the server; an older run may be. */
export class RunMissingError extends Error {}

export interface GefsRun {
  /** Model run time, ISO. */
  run: string;
  days: DailyTemp[];
}

export type RunLoader = (
  runIso: string,
  dates: string[],
  loc: GeoPoint,
) => Promise<GefsRun>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function addDays(date: string, n: number): string {
  return new Date(Date.parse(date) + n * 24 * HOUR_MS).toISOString().slice(0, 10);
}

/** Forecast hours of a run that fall on the wanted ET calendar dates. */
export function hoursFor(runMs: number, dates: string[]): number[] {
  const wanted = new Set(dates);
  const out: number[] = [];
  for (let h = 3; h <= 384; h += h < 192 ? 3 : 6) {
    if (wanted.has(etRunDate(new Date(runMs + h * HOUR_MS)))) out.push(h);
  }
  return out;
}

function stepUrl(runIso: string, hour: number, loc: GeoPoint): string {
  const ymd = runIso.slice(0, 10).replaceAll("-", "");
  const hh = runIso.slice(11, 13);
  const params = new URLSearchParams({
    dir: `/gefs.${ymd}/${hh}/ndgd_gb2`,
    file: `gefs.t${hh}z.geavg.f${String(hour).padStart(3, "0")}.conus_ext_2p5.grib2`,
    var_TMP: "on",
    lev_2_m_above_ground: "on",
    subregion: "",
    toplat: (loc.latitude + 0.2).toFixed(2),
    bottomlat: (loc.latitude - 0.2).toFixed(2),
    leftlon: (loc.longitude - 0.25).toFixed(2),
    rightlon: (loc.longitude + 0.25).toFixed(2),
  });
  return `${GEFS_BASE}/cgi-bin/filter_gensbc_ndgd.pl?${params}`;
}

/** Temperature (°F) at the location for one forecast hour, with retries. */
async function fetchStep(
  runIso: string,
  hour: number,
  loc: GeoPoint,
  signal: AbortSignal,
): Promise<number> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    signal.throwIfAborted();
    try {
      const res = await fetch(stepUrl(runIso, hour, loc), {
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      if (res.status === 404) {
        throw new RunMissingError(`GEFS ${runIso} F${hour} not published`);
      }
      if (!res.ok) throw new Error(`GEFS ${res.status} (${runIso} F${hour})`);
      const grid = decodeTemperatureGrid(new Uint8Array(await res.arrayBuffer()));
      if (grid.runMs !== Date.parse(runIso) || grid.forecastHour !== hour) {
        throw new Error(`GEFS returned the wrong time step (${runIso} F${hour})`);
      }
      return temperatureAtF(grid, loc.latitude, loc.longitude);
    } catch (err) {
      if (err instanceof RunMissingError) throw err;
      lastError = err;
      if (attempt < ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
    }
  }
  throw lastError;
}

/** Load the daily highs/lows for `dates` from one run. All-or-nothing. */
export const loadGefsRun: RunLoader = async (runIso, dates, loc) => {
  const runMs = Date.parse(runIso);
  const hours = hoursFor(runMs, dates);
  if (hours.length === 0) throw new Error("GEFS: no forecast hours for those dates");

  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(RUN_TIMEOUT_MS)]);
  const temps = new Map<number, number>();
  // Last hour first: if the run is still being posted, that is what's missing.
  const last = hours[hours.length - 1];
  temps.set(last, await fetchStep(runIso, last, loc, signal));

  const queue = hours.slice(0, -1);
  const worker = async () => {
    for (let h = queue.shift(); h !== undefined; h = queue.shift()) {
      temps.set(h, await fetchStep(runIso, h, loc, signal));
    }
  };
  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } catch (err) {
    stop.abort();
    throw err;
  }

  const byDate = new Map<string, number[]>(dates.map((d) => [d, []]));
  for (const [h, f] of temps) {
    byDate.get(etRunDate(new Date(runMs + h * HOUR_MS)))!.push(f);
  }
  return {
    run: runIso,
    days: dates.map((date) => {
      const t = byDate.get(date)!;
      return {
        date,
        highF: t.length ? round1(Math.max(...t)) : null,
        lowF: t.length ? round1(Math.min(...t)) : null,
      };
    }),
  };
};

/** Downscaled GEFS mean from the newest complete run, starting tomorrow. */
export async function fetchGefsDownscaled(
  loc: GeoPoint,
  now: Date = new Date(),
  loadRun: RunLoader = loadGefsRun,
): Promise<GefsRun> {
  const today = etRunDate(now);
  const dates = Array.from({ length: DISPLAY_DAYS }, (_, i) => addDays(today, i + 1));
  const step = RUN_EVERY_H * HOUR_MS;
  const newest = Math.floor((now.getTime() - MIN_RUN_AGE_H * HOUR_MS) / step) * step;

  let missing: unknown;
  for (let i = 0; i < MAX_RUNS_TRIED; i++) {
    try {
      const got = await loadRun(new Date(newest - i * step).toISOString(), dates, loc);
      // Today is never displayed, but the board drops its earliest date.
      return { ...got, days: [{ date: today, highF: null, lowF: null }, ...got.days] };
    } catch (err) {
      if (!(err instanceof RunMissingError)) throw err;
      missing = err;
    }
  }
  throw missing;
}
