import { promises as fs } from "node:fs";
import path from "node:path";
import type { DailyTemp } from "./types";
import { FORECAST_DAYS } from "./models";
import { etRunDate } from "./time";

/**
 * National Blend of Models, read from NOAA's own station text bulletins.
 *
 * We use the bulletins' TXN line (NBM's dedicated max/min forecast) rather than
 * Open-Meteo's NBM feed: daily extremes taken from NBM's temperatures at set
 * hours run 1-3°F too warm on lows compared with the published TXN.
 *
 * NBE covers roughly days 1-8 and NBX the days after that. Both are ~20 MB
 * all-station files on NOAA's public S3 bucket, so we range-request the slice
 * around our station and only read the whole file if it has moved.
 */

const NBM_BASE =
  process.env.NBM_BASE ?? "https://noaa-nbm-grib2-pds.s3.amazonaws.com";
const USE_FIXTURE = process.env.USE_FIXTURE === "1";
const FIXTURE = path.join(process.cwd(), "fixtures", "nbm_bulletin.txt");

const STATION = "KRDU";
/** How far through each file the station sits, and the slice read around it. */
const STATION_FRACTION = 0.644;
const SLICE_BYTES = 600_000;
/** How many hourly runs to look back for a complete one. */
const MAX_LOOKBACK_HOURS = 12;
const HOUR_MS = 3_600_000;

type Product = "nbe" | "nbx";

/** Pull one station's block out of a multi-station bulletin, or null. */
export function extractStation(text: string, station: string): string | null {
  const lines = text.split("\n");
  const start = lines.findIndex((l) =>
    new RegExp(`^\\s*${station}\\s+NBM\\s`).test(l),
  );
  if (start === -1) return null;
  const end = lines.findIndex((l, i) => i > start && l.trim() === "");
  // No blank line after the block means the slice cut it short.
  return end === -1 ? null : lines.slice(start, end).join("\n");
}

/**
 * Parse a station block's TXN line into per-day high/low.
 *
 * Each TXN value sits under a forecast hour. One valid at 12Z is that morning's
 * low; one valid at 00Z is the high of the day that just ended.
 */
export function parseBulletin(block: string): DailyTemp[] {
  const run = block.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{2})00 UTC/);
  const lines = block.split("\n");
  const fhr = lines.find((l) => /^\s*FHR\s/.test(l));
  const txn = lines.find((l) => /^\s*TXN\s/.test(l));
  if (!run || !fhr || !txn) throw new Error("NBM: unrecognized bulletin format");
  const runMs = Date.UTC(+run[3], +run[1] - 1, +run[2], +run[4]);

  const days = new Map<string, DailyTemp>();
  let prevEnd = fhr.indexOf("FHR") + 3;
  for (const m of fhr.matchAll(/\d+/g)) {
    // Values are right-aligned with their forecast hour.
    const end = m.index + m[0].length;
    const raw = txn.slice(prevEnd, end).replace("|", "").trim();
    prevEnd = end;
    if (!/^-?\d+$/.test(raw) || raw === "-99") continue;

    const valid = new Date(runMs + Number(m[0]) * HOUR_MS);
    const isLow = valid.getUTCHours() === 12;
    if (!isLow && valid.getUTCHours() !== 0) {
      throw new Error(`NBM: max/min at unexpected hour (F${m[0]})`);
    }
    const date = new Date(valid.getTime() - (isLow ? 0 : 24 * HOUR_MS))
      .toISOString()
      .slice(0, 10);
    const day = days.get(date) ?? { date, highF: null, lowF: null };
    if (isLow) day.lowF = Number(raw);
    else day.highF = Number(raw);
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Merge day lists; earlier lists win, later ones only fill gaps. */
export function mergeDays(...lists: DailyTemp[][]): DailyTemp[] {
  const out = new Map<string, DailyTemp>();
  for (const d of lists.flat()) {
    const have = out.get(d.date);
    out.set(d.date, {
      date: d.date,
      highF: have?.highF ?? d.highF,
      lowF: have?.lowF ?? d.lowF,
    });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Keep today onward, same length as the other models (NBX runs a day longer). */
export function clampWindow(days: DailyTemp[], today: string): DailyTemp[] {
  const last = new Date(Date.parse(today) + (FORECAST_DAYS - 1) * 24 * HOUR_MS)
    .toISOString()
    .slice(0, 10);
  return days.filter((d) => d.date >= today && d.date <= last);
}

function bulletinUrl(run: Date, product: Product): string {
  const iso = run.toISOString();
  const hh = iso.slice(11, 13);
  return `${NBM_BASE}/blend.${iso.slice(0, 10).replaceAll("-", "")}/${hh}/text/blend_${product}tx.t${hh}z`;
}

/** File size, or null if the bulletin is not published. */
async function bulletinSize(url: string): Promise<number | null> {
  const res = await fetch(url, { method: "HEAD", cache: "no-store" });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`NBM ${res.status} (${url})`);
  return Number(res.headers.get("content-length"));
}

async function fetchStationDays(url: string, size: number): Promise<DailyTemp[]> {
  const from = Math.max(0, Math.floor(size * STATION_FRACTION - SLICE_BYTES / 2));
  const slice = await fetch(url, {
    headers: { range: `bytes=${from}-${from + SLICE_BYTES - 1}` },
    cache: "no-store",
  });
  if (!slice.ok) throw new Error(`NBM ${slice.status} (${url})`);
  let block = extractStation(await slice.text(), STATION);
  if (!block) {
    const full = await fetch(url, { cache: "no-store" });
    if (!full.ok) throw new Error(`NBM ${full.status} (${url})`);
    block = extractStation(await full.text(), STATION);
  }
  if (!block) throw new Error(`NBM: ${STATION} not found in ${url}`);
  return parseBulletin(block);
}

/** One run's days, or null if that run is not fully published. */
async function fetchRun(run: Date): Promise<DailyTemp[] | null> {
  const urls = (["nbe", "nbx"] as const).map((p) => bulletinUrl(run, p));
  const [nbe, nbx] = await Promise.all(urls.map(bulletinSize));
  if (!nbe || !nbx) return null;
  return mergeDays(
    ...(await Promise.all([
      fetchStationDays(urls[0], nbe),
      fetchStationDays(urls[1], nbx),
    ])),
  );
}

/** Official NBM highs/lows for KRDU from the newest complete run. */
export async function fetchNbmDaily(now: Date = new Date()): Promise<DailyTemp[]> {
  if (USE_FIXTURE) {
    const block = extractStation(await fs.readFile(FIXTURE, "utf8"), STATION);
    if (!block) throw new Error("NBM: station missing from fixture");
    return parseBulletin(block);
  }

  const thisHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  for (let back = 0; back <= MAX_LOOKBACK_HOURS; back++) {
    const run = new Date(thisHour - back * HOUR_MS);
    let days = await fetchRun(run);
    if (!days) continue;

    // Evening runs no longer carry tomorrow morning's low; the run 6 h earlier does.
    const today = etRunDate(now);
    const next = days.find((d) => d.date > today);
    if (!next || next.lowF === null || next.highF === null) {
      const earlier = await fetchRun(new Date(run.getTime() - 6 * HOUR_MS));
      if (earlier) days = mergeDays(days, earlier);
    }
    return clampWindow(days, today);
  }
  throw new Error(`NBM: no complete run in the last ${MAX_LOOKBACK_HOURS} h`);
}
