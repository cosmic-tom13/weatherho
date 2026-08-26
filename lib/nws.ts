import { promises as fs } from "node:fs";
import path from "node:path";
import type { DailyTemp, GeoPoint } from "./types";

/**
 * National Weather Service point-forecast client (api.weather.gov).
 *
 * This is the OFFICIAL NWS forecast for the point — a two-step API:
 *   1. GET /points/{lat},{lon}  -> properties.forecast (a gridpoint URL)
 *   2. GET {forecast}           -> properties.periods[] (alternating day/night)
 * The daytime period is the high; the matching night period is the low.
 * NWS publishes ~7 days, so days 8-10 come back empty (handled upstream).
 *
 * api.weather.gov requires a descriptive User-Agent; override via NWS_USER_AGENT.
 * Set USE_FIXTURE=1 to read fixtures/nws_forecast.json instead of the network.
 */

const NWS_BASE = process.env.NWS_BASE ?? "https://api.weather.gov";
const USER_AGENT =
  process.env.NWS_USER_AGENT ?? "WeatherHQ/1.0 (weatherho.vercel.app)";
const USE_FIXTURE = process.env.USE_FIXTURE === "1";
const FIXTURE_DIR = path.join(process.cwd(), "fixtures");

export interface NwsPeriod {
  startTime: string; // ISO with TZ offset, e.g. 2026-07-13T06:00:00-04:00
  isDaytime: boolean;
  temperature: number | null;
  temperatureUnit?: string;
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, accept: "application/geo+json" },
  });
  if (!res.ok) {
    throw new Error(`NWS ${res.status} ${res.statusText} (${url})`);
  }
  return res.json();
}

/**
 * Collapse NWS day/night periods into per-day high/low.
 *
 * A daytime period is that date's high. An overnight ("Tonight") period's low
 * bottoms out around the NEXT dawn, so it is the morning low of the FOLLOWING
 * calendar day — we attach it there. This keeps each day's low a true morning
 * low, aligned with the Open-Meteo model rows (whose daily minimum is the
 * calendar-day min, i.e. that morning). Pure function — unit tested.
 */
export function reduceNwsPeriods(periods: NwsPeriod[]): DailyTemp[] {
  const highs = new Map<string, number | null>();
  const lows = new Map<string, number | null>();

  for (const p of periods) {
    const startDate = p.startTime.slice(0, 10);
    const t =
      typeof p.temperature === "number" && !Number.isNaN(p.temperature)
        ? p.temperature
        : null;
    if (p.isDaytime) {
      if (!highs.has(startDate)) highs.set(startDate, t);
    } else {
      // overnight low → the following morning
      const morning = addOneDay(startDate);
      if (!lows.has(morning)) lows.set(morning, t);
    }
  }

  const dates = [...new Set([...highs.keys(), ...lows.keys()])].sort();
  return dates.map((date) => ({
    date,
    highF: highs.get(date) ?? null,
    lowF: lows.get(date) ?? null,
  }));
}

/** Add one calendar day to a YYYY-MM-DD string (UTC-safe). */
function addOneDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/** Fetch the official NWS point forecast as per-day high/low. */
export async function fetchNwsDaily(loc: GeoPoint): Promise<DailyTemp[]> {
  if (USE_FIXTURE) {
    const raw = await fs.readFile(
      path.join(FIXTURE_DIR, "nws_forecast.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as { properties?: { periods?: NwsPeriod[] } };
    return reduceNwsPeriods(parsed.properties?.periods ?? []);
  }

  const point = await getJson(
    `${NWS_BASE}/points/${loc.latitude},${loc.longitude}`,
  );
  const forecastUrl: string | undefined = point?.properties?.forecast;
  if (!forecastUrl) {
    throw new Error("NWS: no forecast URL in /points response");
  }
  const forecast = await getJson(forecastUrl);
  const periods = forecast?.properties?.periods as NwsPeriod[] | undefined;
  if (!Array.isArray(periods)) {
    throw new Error("NWS: no periods in forecast response");
  }
  return reduceNwsPeriods(periods);
}
