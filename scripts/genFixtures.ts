/**
 * Generate canned Open-Meteo responses under /fixtures for local (USE_FIXTURE=1)
 * end-to-end runs. Values are synthetic but schema-accurate and physically
 * plausible for a July day at KRDU. Seeded PRNG → stable output.
 *
 * Run: npx tsx scripts/genFixtures.ts
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const START = "2026-07-13";
const DAYS = 11; // fetch today+10; buildBoard drops today → 10 shown days
const FIX_DIR = path.join(process.cwd(), "fixtures");

// Small seeded PRNG (mulberry32) for reproducible fixtures.
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDate(startIso: string, addDays: number): string {
  const d = new Date(`${startIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString().slice(0, 10);
}

const dates = Array.from({ length: DAYS }, (_, i) => isoDate(START, i));

/** Seasonal baseline daily high/low (°F) with a gentle warming trend + dip. */
function baseHigh(day: number): number {
  return 90 + Math.sin(day / 2) * 3 + day * 0.2;
}
function baseLow(day: number): number {
  return 71 + Math.sin(day / 2 + 1) * 2 + day * 0.1;
}

// ---- Deterministic / blend models (Forecast API daily block) ----
function makeForecast(modelBias: number, seed: number) {
  const r = rng(seed);
  const time: string[] = [];
  const tmax: number[] = [];
  const tmin: number[] = [];
  dates.forEach((d, i) => {
    time.push(d);
    const jitter = (r() - 0.5) * 2.5;
    tmax.push(Math.round((baseHigh(i) + modelBias + jitter) * 10) / 10);
    tmin.push(Math.round((baseLow(i) + modelBias * 0.6 + jitter * 0.7) * 10) / 10);
  });
  return {
    latitude: 35.8776,
    longitude: -78.7875,
    timezone: "America/New_York",
    daily_units: { temperature_2m_max: "°F", temperature_2m_min: "°F" },
    daily: { time, temperature_2m_max: tmax, temperature_2m_min: tmin },
  };
}

// ---- Ensembles (Ensemble API hourly block: control + members) ----
function makeEnsemble(members: number, modelBias: number, seed: number) {
  const r = rng(seed);
  const time: string[] = [];
  for (let day = 0; day < DAYS; day++) {
    for (let h = 0; h < 24; h++) {
      time.push(`${dates[day]}T${String(h).padStart(2, "0")}:00`);
    }
  }

  const hourly: Record<string, unknown> = { time };
  // control member = "temperature_2m"; rest = "temperature_2m_memberNN"
  for (let m = 0; m < members; m++) {
    const key = m === 0 ? "temperature_2m" : `temperature_2m_member${String(m).padStart(2, "0")}`;
    const memberOffset = (r() - 0.5) * 6; // spread across members
    const series: number[] = [];
    for (let day = 0; day < DAYS; day++) {
      const dayHigh = baseHigh(day) + modelBias + memberOffset;
      const dayLow = baseLow(day) + modelBias * 0.6 + memberOffset * 0.7;
      const meanT = (dayHigh + dayLow) / 2;
      const amp = (dayHigh - dayLow) / 2;
      for (let h = 0; h < 24; h++) {
        // Diurnal cycle: min ~05:00, max ~15:00.
        const diurnal = -Math.cos(((h - 5) / 24) * 2 * Math.PI);
        const noise = (r() - 0.5) * 1.2;
        series.push(Math.round((meanT + amp * diurnal + noise) * 10) / 10);
      }
    }
    hourly[key] = series;
  }

  return {
    latitude: 35.8776,
    longitude: -78.7875,
    timezone: "America/New_York",
    hourly_units: { temperature_2m: "°F" },
    hourly,
  };
}

// ---- NWS official forecast (api.weather.gov): ~7 days of day/night periods ----
function makeNws(seed: number) {
  const r = rng(seed);
  const periods: Array<{
    number: number;
    name: string;
    startTime: string;
    isDaytime: boolean;
    temperature: number;
    temperatureUnit: string;
  }> = [];
  let n = 1;
  const NWS_DAYS = 7; // NWS publishes ~7 days
  for (let day = 0; day < NWS_DAYS; day++) {
    const jitter = (r() - 0.5) * 2;
    const high = Math.round(baseHigh(day) - 0.4 + jitter);
    const low = Math.round(baseLow(day) - 0.3 + jitter * 0.6);
    periods.push({
      number: n++,
      name: "Day",
      startTime: `${dates[day]}T06:00:00-04:00`,
      isDaytime: true,
      temperature: high,
      temperatureUnit: "F",
    });
    periods.push({
      number: n++,
      name: "Night",
      startTime: `${dates[day]}T18:00:00-04:00`,
      isDaytime: false,
      temperature: low,
      temperatureUnit: "F",
    });
  }
  return { properties: { periods } };
}

// ---- NBM station bulletin (NOAA text format): max/min on the TXN line ----
function makeNbm(seed: number): string {
  const { temperature_2m_max: hi, temperature_2m_min: lo } = makeForecast(-0.6, seed).daily;
  let fhr = " FHR";
  let txn = " TXN";
  // 07Z run: F17 = 00Z (that day's high), F29 = 12Z (next morning's low), ...
  for (let i = 0; i < DAYS; i++) {
    fhr += String(17 + 24 * i).padStart(4);
    txn += String(Math.round(hi[i])).padStart(4);
    if (i + 1 < DAYS) {
      fhr += String(29 + 24 * i).padStart(4);
      txn += String(Math.round(lo[i + 1])).padStart(4);
    }
  }
  const [y, m, d] = START.split("-");
  return ` KRDU    NBM  NBE GUIDANCE    ${Number(m)}/${d}/${y}  0700 UTC\n${fhr}\n${txn}\n\n`;
}

async function main() {
  await fs.mkdir(FIX_DIR, { recursive: true });
  const files: Array<[string, unknown]> = [
    ["forecast_ecmwf_ifs025.json", makeForecast(0, 101)],
    ["forecast_gfs_seamless.json", makeForecast(1.6, 202)],
    ["ensemble_ecmwf_ifs025.json", makeEnsemble(51, 0.2, 404)],
    ["ensemble_gfs_seamless.json", makeEnsemble(31, 1.4, 505)],
    ["nws_forecast.json", makeNws(606)],
  ];
  await fs.writeFile(path.join(FIX_DIR, "nbm_bulletin.txt"), makeNbm(303), "utf8");
  for (const [name, data] of files) {
    await fs.writeFile(path.join(FIX_DIR, name), JSON.stringify(data), "utf8");
    console.log("wrote", name);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
