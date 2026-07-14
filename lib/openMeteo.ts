import { promises as fs } from "node:fs";
import path from "node:path";
import type { ModelConfig, GeoPoint } from "./types";
import { TIMEZONE } from "./location";
import { FORECAST_DAYS } from "./models";

/**
 * Open-Meteo client. Works against the FREE tier by default (no API key).
 * To move to the commercial tier at launch, set the *_BASE hosts to the
 * customer hosts and provide OPENMETEO_API_KEY — no code change needed.
 *
 * FREE TIER IS LICENSED NON-COMMERCIAL. Fine for development/testing; the
 * station must be on a commercial key before this runs in production.
 *
 * Set USE_FIXTURE=1 to read canned Open-Meteo responses from /fixtures instead
 * of hitting the network (used for local end-to-end runs and tests).
 */

const FORECAST_BASE =
  process.env.OPENMETEO_FORECAST_BASE ?? "https://api.open-meteo.com";
const ENSEMBLE_BASE =
  process.env.OPENMETEO_ENSEMBLE_BASE ?? "https://ensemble-api.open-meteo.com";
const API_KEY = process.env.OPENMETEO_API_KEY ?? "";
const USE_FIXTURE = process.env.USE_FIXTURE === "1";

const FIXTURE_DIR = path.join(process.cwd(), "fixtures");

/** Raw daily block from the Forecast API for a single model. */
export interface RawDaily {
  time: string[];
  temperature_2m_max: (number | null)[];
  temperature_2m_min: (number | null)[];
}

/** Raw hourly block from the Ensemble API: control + N members. */
export interface RawEnsembleHourly {
  time: string[];
  /** Member series keyed by the Open-Meteo variable name. */
  members: Record<string, (number | null)[]>;
}

interface OpenMeteoError {
  error?: boolean;
  reason?: string;
}

async function readFixture<T>(name: string): Promise<T> {
  const file = path.join(FIXTURE_DIR, name);
  const raw = await fs.readFile(file, "utf8");
  return JSON.parse(raw) as T;
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const body = (await res.json()) as OpenMeteoError & Record<string, unknown>;
  if (!res.ok || body?.error) {
    throw new Error(
      `Open-Meteo ${res.status}: ${body?.reason ?? res.statusText} (${url})`,
    );
  }
  return body;
}

function withKey(params: URLSearchParams): URLSearchParams {
  if (API_KEY) params.set("apikey", API_KEY);
  return params;
}

/** Fetch daily max/min °F for a deterministic or blend model. */
export async function fetchForecastDaily(
  model: ModelConfig,
  loc: GeoPoint,
): Promise<RawDaily> {
  const om = model.omModel;
  if (!om) throw new Error(`Model ${model.id} has no Open-Meteo model id`);
  if (USE_FIXTURE) {
    const raw = await readFixture<{ daily: RawDaily }>(`forecast_${om}.json`);
    return raw.daily;
  }
  const params = withKey(
    new URLSearchParams({
      latitude: String(loc.latitude),
      longitude: String(loc.longitude),
      daily: "temperature_2m_max,temperature_2m_min",
      temperature_unit: "fahrenheit",
      timezone: TIMEZONE,
      forecast_days: String(FORECAST_DAYS),
      models: om,
    }),
  );
  const body = await getJson(`${FORECAST_BASE}/v1/forecast?${params}`);
  const daily = body.daily as RawDaily | undefined;
  if (!daily?.time) {
    throw new Error(`No daily block for ${model.id} (${model.omModel})`);
  }
  return daily;
}

/** Fetch hourly temperature per ensemble member. */
export async function fetchEnsembleHourly(
  model: ModelConfig,
  loc: GeoPoint,
): Promise<RawEnsembleHourly> {
  const om = model.omModel;
  if (!om) throw new Error(`Model ${model.id} has no Open-Meteo model id`);
  const body = USE_FIXTURE
    ? await readFixture<{ hourly: Record<string, unknown> }>(
        `ensemble_${om}.json`,
      )
    : await getJson(
        `${ENSEMBLE_BASE}/v1/ensemble?${withKey(
          new URLSearchParams({
            latitude: String(loc.latitude),
            longitude: String(loc.longitude),
            hourly: "temperature_2m",
            temperature_unit: "fahrenheit",
            timezone: TIMEZONE,
            forecast_days: String(FORECAST_DAYS),
            models: om,
          }),
        )}`,
      );

  const hourly = body.hourly as Record<string, unknown> | undefined;
  if (!hourly || !Array.isArray(hourly.time)) {
    throw new Error(`No hourly block for ${model.id} (${model.omModel})`);
  }

  // Every key that starts with temperature_2m is a member series
  // ("temperature_2m" is the control member; "_memberNN" are the rest).
  const members: Record<string, (number | null)[]> = {};
  for (const [key, value] of Object.entries(hourly)) {
    if (key.startsWith("temperature_2m") && Array.isArray(value)) {
      members[key] = value as (number | null)[];
    }
  }
  if (Object.keys(members).length === 0) {
    throw new Error(`No ensemble members for ${model.id} (${model.omModel})`);
  }

  return { time: hourly.time as string[], members };
}

export const openMeteoConfig = {
  forecastBase: FORECAST_BASE,
  ensembleBase: ENSEMBLE_BASE,
  usingApiKey: Boolean(API_KEY),
  usingFixtures: USE_FIXTURE,
};
