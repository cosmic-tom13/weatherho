# WeatherHQ

Daily **high/low temperature** aggregator for **KRDU** (Raleigh-Durham) — the RDU news
market. Pulls forecast highs/lows from **6 sources** (5 models + the official NWS forecast)
once a day at **2:00 PM ET**, assembles a scannable **Model Board** (sources × 10 forecast
days, starting tomorrow) with **Consensus** and **Spread** rows, archives every pull, and
mirrors it to a **Google Sheet** (a new dated tab per day). A web dashboard renders the same
board live.

**Docs:** [Architecture & overview](docs/ARCHITECTURE.md) · [full spec](docs/PLAN.md) ·
[Google Sheet setup](docs/APPS_SCRIPT.md) · [project memory](CLAUDE.md).

## The 5 models (Open-Meteo, except NBM and GEFS)

| Model | Type | Endpoint | `models=` |
|---|---|---|---|
| ECMWF | deterministic | Forecast | `ecmwf_ifs025` |
| ECMWF EPS | ensemble (51) | Ensemble | `ecmwf_ifs025` |
| GFS | deterministic | Forecast | `gfs_seamless` |
| GEFS | ensemble (31), 2.5 km downscaled mean | NOAA NOMADS (`lib/gefs.ts`) | `gfs_seamless` (raw fallback) |
| NWS NCEP Blend (NBM) | blend | NOAA station bulletins (`lib/nbm.ts`) | n/a |

Ensembles are fetched hourly per member, reduced to per-member daily max/min, then reported
as the ensemble **mean** with member **spread**.

## Quick start

```bash
npm install

# Run against local fixtures (no network needed):
USE_FIXTURE=1 npm run dev          # http://localhost:3000
# Regenerate fixtures if needed:
npx tsx scripts/genFixtures.ts

# Run against the live free Open-Meteo tier:
npm run dev
```

## Scripts

- `npm run dev` / `build` / `start` — Next.js.
- `npm test` — unit tests (ensemble reduction, board assembly, ET/DST handling).
- `npm run typecheck` — `tsc --noEmit`.

## Configuration (env)

Open-Meteo defaults to the **free, non-commercial** tier (no key). To move to the commercial
tier at launch, just set these — **no code change**:

| Var | Default | Notes |
|---|---|---|
| `OPENMETEO_FORECAST_BASE` | `https://api.open-meteo.com` | → `https://customer-api.open-meteo.com` |
| `OPENMETEO_ENSEMBLE_BASE` | `https://ensemble-api.open-meteo.com` | → customer host |
| `OPENMETEO_API_KEY` | _(empty)_ | commercial key; appended as `&apikey=` |
| `USE_FIXTURE` | _(unset)_ | `1` = read `/fixtures` instead of network |
| `CRON_SECRET` | _(unset)_ | required in prod; cron checks `Authorization: Bearer` |

> ⚠️ **Licensing:** the free tier is **non-commercial**. Fine for development/testing; the
> station must be on a commercial Open-Meteo key before production use.

## The daily pull

`/api/cron/pull` is triggered by Vercel Cron. Vercel Cron is UTC, so `vercel.json` schedules
**both 18:00 and 19:00 UTC** and the handler runs only when local ET hour == 14 — exactly one
fires year-round across DST. Add `?force=1` to bypass the guard for testing;
only the scheduled pull writes to the Google Sheet, so forced pulls, page loads and
"Refresh now" never change it.

- `GET /api/data` — latest board (builds a first pull if none stored).
- `POST /api/refresh` — manual "Refresh now".
- `GET|POST /api/cron/pull` — the scheduled pull (guarded).

## Storage

Phase 1 uses an append-only **JSON-file store** (`.data/runs/<ET-date>.json`) so the app runs
with no database. Production swaps in Vercel Postgres using the identical interface in
`lib/store.ts`; the target schema is [`db/schema.sql`](db/schema.sql).

## Status

Phase 1 (MVP) — Open-Meteo client, 5-model mapping, KRDU, days 1–10, DST-safe cron, Model
Board grid (Consensus/Spread), manual refresh. Phases 2–3 (trend arrows, records/normals,
alerts + digest, Google Sheet mirror, verification scorecard) per `docs/PLAN.md`.
