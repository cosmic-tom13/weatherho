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
    endpoint: "forecast",
    omModel: "ecmwf_ifs025",
  },
  {
    id: "ecmwf_eps",
    label: "ECMWF EPS",
    kind: "ensemble",
    endpoint: "ensemble",
    omModel: "ecmwf_ifs025",
    members: 51,
  },
  {
    id: "gfs",
    label: "GFS",
    kind: "deterministic",
    endpoint: "forecast",
    omModel: "gfs_seamless",
  },
  {
    id: "gefs",
    label: "GEFS",
    kind: "ensemble",
    endpoint: "ensemble",
    omModel: "gfs_seamless",
    members: 31,
  },
  {
    id: "nbm",
    label: "NWS NCEP Blend (NBM)",
    kind: "blend",
    endpoint: "forecast",
    omModel: "ncep_nbm_conus",
  },
];

export const MODEL_BY_ID: Record<ModelId, ModelConfig> = Object.fromEntries(
  MODELS.map((m) => [m.id, m]),
) as Record<ModelId, ModelConfig>;

export const FORECAST_DAYS = 10;
