import type { ModelConfig, ModelId } from "./types";

/**
 * The 5 models the chief meteorologist tracks, mapped to Open-Meteo.
 * Order here is the display order in the Model Board (deterministic first,
 * then ensembles, then the blend).
 */
export const MODELS: ModelConfig[] = [
  {
    id: "ecmwf",
    label: "ECMWF",
    kind: "deterministic",
    source: "open-meteo",
    endpoint: "forecast",
    omModel: "ecmwf_ifs025",
  },
  {
    id: "ecmwf_eps",
    label: "ECMWF EPS",
    kind: "ensemble",
    source: "open-meteo",
    endpoint: "ensemble",
    omModel: "ecmwf_ifs025",
    members: 51,
  },
  {
    id: "gfs",
    label: "GFS",
    kind: "deterministic",
    source: "open-meteo",
    endpoint: "forecast",
    omModel: "gfs_seamless",
  },
  {
    id: "gefs",
    label: "GEFS",
    kind: "ensemble",
    // NOAA's 2.5 km downscaled mean (lib/gefs.ts); the Open-Meteo settings
    // below are the raw GEFS shown when NOAA's server is unavailable.
    source: "gefs-downscaled",
    endpoint: "ensemble",
    omModel: "gfs_seamless",
    members: 31,
  },
  {
    id: "nbm",
    label: "NBM",
    kind: "blend",
    // NOAA's station bulletins, not Open-Meteo: see lib/nbm.ts.
    source: "nbm",
  },
  {
    id: "nws",
    label: "NWS",
    kind: "official",
    source: "nws",
    // Official NWS point forecast — days 1–7 only. Reference row only: it is
    // largely NBM-derived (correlates with the NBM row), so we keep it OUT of
    // the Consensus/Spread math to avoid double-weighting the blend.
    excludeFromConsensus: true,
  },
];

export const MODEL_BY_ID: Record<ModelId, ModelConfig> = Object.fromEntries(
  MODELS.map((m) => [m.id, m]),
) as Record<ModelId, ModelConfig>;

// We fetch 11 days (today + 10) and drop today in buildBoard, so the board
// shows Day 1 = tomorrow through Day 10 (+10). By 2 PM ET today's high is
// effectively locked, so tomorrow-onward is the actionable guidance.
export const FORECAST_DAYS = 11;
export const DISPLAY_DAYS = 10;
