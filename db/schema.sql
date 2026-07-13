-- WeatherHQ — Postgres schema (Phase 1 target for Vercel Postgres/Neon).
-- Phase 1 runs on a local JSON-file store (lib/store.ts); this schema is the
-- drop-in production target with identical semantics: append-only snapshots.

-- One row per (run, model, forecast day). Append-only: every 2 PM pull inserts
-- a fresh set of rows keyed by run_date, so history is never overwritten.
CREATE TABLE IF NOT EXISTS forecasts (
  id             BIGSERIAL PRIMARY KEY,
  run_ts         TIMESTAMPTZ  NOT NULL,      -- exact pull instant
  run_date       DATE         NOT NULL,      -- ET calendar date of the pull
  location_id    TEXT         NOT NULL,      -- e.g. 'krdu'
  model          TEXT         NOT NULL,      -- ModelId: ecmwf, ecmwf_eps, ...
  forecast_date  DATE         NOT NULL,      -- valid date of the forecast
  high_f         REAL,
  low_f          REAL,
  -- ensemble-only spread (member range, °F); NULL for deterministic/blend
  high_spread_f  REAL,
  low_spread_f   REAL,
  retrieved_at   TIMESTAMPTZ  NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forecasts_run
  ON forecasts (run_date, location_id, model);

CREATE INDEX IF NOT EXISTS idx_forecasts_valid
  ON forecasts (location_id, model, forecast_date);
