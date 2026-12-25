// Core domain types for WeatherHQ.
// Temperatures are always in °F (we request temperature_unit=fahrenheit).

export type ModelId =
  | "ecmwf"
  | "ecmwf_eps"
  | "gfs"
  | "gefs"
  | "nbm"
  | "nws";

export type ModelKind = "deterministic" | "ensemble" | "blend" | "official";

export type DataSource = "open-meteo" | "nbm" | "nws" | "gefs-downscaled";

export type OpenMeteoEndpoint = "forecast" | "ensemble";

export interface ModelConfig {
  /** Stable internal id. */
  id: ModelId;
  /** Human label shown in the grid. */
  label: string;
  kind: ModelKind;
  /** Which upstream API this source comes from. */
  source: DataSource;
  /** Open-Meteo API to use (open-meteo sources, and the GEFS fallback). */
  endpoint?: OpenMeteoEndpoint;
  /** Open-Meteo `models=` value (open-meteo sources, and the GEFS fallback). */
  omModel?: string;
  /** Approximate member count for ensembles (display only). */
  members?: number;
  /** When true, this row is shown but excluded from Consensus/Spread math. */
  excludeFromConsensus?: boolean;
}

/** A single forecast day's high/low for one model. */
export interface DailyTemp {
  /** ISO date, YYYY-MM-DD, in America/New_York. */
  date: string;
  highF: number | null;
  lowF: number | null;
  /**
   * Ensemble spread (°F) of member daily highs/lows for this day.
   * Present only for ensemble models. Reported as the member range (max − min).
   */
  highSpreadF?: number | null;
  lowSpreadF?: number | null;
}

/** One model's full 10-day forecast for the location. */
export interface ModelForecast {
  modelId: ModelId;
  /** ISO timestamp we captured this data (proxy for run availability). */
  retrievedAt: string;
  days: DailyTemp[];
  /** Set when this source failed to fetch; days will be empty. */
  error?: string;
  /** Which version of the data this is; shown with the label. */
  note?: string;
  /** Model run time (ISO), when the source tells us. */
  run?: string;
}

export interface GeoPoint {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
}

/** Consensus (mean across models) for one forecast day. */
export interface ConsensusDay {
  date: string;
  highF: number | null;
  lowF: number | null;
  /** number of models that contributed a high value. */
  highCount: number;
  lowCount: number;
}

/** Model disagreement for one forecast day. */
export interface SpreadDay {
  date: string;
  /** max − min of model highs (°F). */
  highRangeF: number | null;
  /** max − min of model lows (°F). */
  lowRangeF: number | null;
}

/** The fully-assembled Model Board ready for the UI and the Sheet. */
export interface ModelBoard {
  location: GeoPoint;
  /** ISO timestamp the board was generated. */
  generatedAt: string;
  /** The forecast dates (columns), ordered day 1..N. */
  dates: string[];
  /** One row per model, in display order. */
  rows: ModelForecast[];
  consensus: ConsensusDay[];
  spread: SpreadDay[];
}
