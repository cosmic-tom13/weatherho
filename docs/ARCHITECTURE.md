# WeatherHQ — Architecture & Technical Overview

**What it is:** a Next.js app that, every day at **2:00 PM ET**, pulls forecast
**high/low temperatures** for **KRDU** (Raleigh-Durham) from **6 sources**, assembles a
**Model Board** (sources × 10 forecast days, starting tomorrow) with a **Consensus** and a
**Spread** row, stores every run, and mirrors the board into a **Google Sheet**. A web
dashboard renders the same board live.

## Data flow

```mermaid
flowchart TB
  cron["Vercel Cron<br/>18:00 & 19:00 UTC (both fire)"] --> guard{"/api/cron/pull<br/>local ET hour == 14?"}
  guard -- "no" --> skip["skip — the sibling<br/>UTC run handles it"]
  guard -- "yes (exactly one/day)" --> pull["runPull()"]

  pull --> fetch

  subgraph fetch["buildBoard(KRDU) — fetch 11 days"]
    direction LR
    om1["Open-Meteo Forecast API<br/><b>ECMWF · GFS</b><br/>daily max/min °F"]
    nbm["NOAA NBM bulletins (S3)<br/><b>NBM</b><br/>official max/min °F"]
    om2["Open-Meteo Ensemble API<br/><b>ECMWF EPS (51)</b> · raw GEFS (backup)<br/>hourly/member → mean + spread"]
    gefs["NOAA NOMADS<br/><b>GEFS</b> 2.5 km downscaled mean<br/>3-/6-hourly → daily max/min"]
    nws["api.weather.gov<br/><b>NWS</b> official (points→forecast)<br/>day = high / night = low"]
  end

  fetch --> shift["dropEarliestDate<br/>drop today → Day 1 = tomorrow"]
  shift --> assemble["assembleBoard<br/>Consensus (mean, excl. NWS) + Spread (range)"]

  assemble --> store[("append-only store<br/>/tmp on Vercel · Postgres-ready")]
  assemble -- "scheduled 2 PM pull only" --> sheet["mirrorBoardToSheet →<br/>Apps Script webhook →<br/>Google Sheet (new dated tab)"]
  assemble --> data["/api/data"]
  data --> ui["Dashboard grid<br/>Next.js · weatherho.vercel.app"]
```

## The 6 sources

| Row | Type | Upstream | Notes |
|---|---|---|---|
| ECMWF | deterministic | Open-Meteo Forecast (`ecmwf_ifs025`) | daily max/min |
| ECMWF EPS | ensemble (51) | Open-Meteo Ensemble (`ecmwf_ifs025`) | member mean + spread |
| GFS | deterministic | Open-Meteo Forecast (`gfs_seamless`) | daily max/min |
| GEFS | ensemble (31), downscaled mean | NOAA NOMADS, 2.5 km NDGD grid | no spread; backups: previous run, then raw Open-Meteo GEFS (labeled) |
| NBM | blend | NOAA station bulletins, `TXN` line | NWS National Blend of Models |
| NWS | official | api.weather.gov | **reference only** (excluded from Consensus); ~Days 1–6 |

Ensembles are fetched as hourly temperature per member → per-member daily max/min → the
**ensemble mean** (with member **spread**). NWS is NBM-derived, so it's shown as a reference
row and kept **out of Consensus/Spread** to avoid double-weighting the blend.

## Key design decisions

- **Day 1 = tomorrow.** We fetch 11 days and `dropEarliestDate` removes today — by 2 PM
  today's high is effectively locked, so tomorrow-onward is the actionable guidance.
- **DST-safe cron.** Vercel Cron is UTC; 2 PM ET is 18:00 UTC (EDT) / 19:00 UTC (EST). Both
  fire daily and an ET-hour guard lets exactly one proceed year-round.
- **Per-source fault tolerance.** A failed feed yields an empty row with an `error` note
  instead of failing the whole board (`buildBoard`).
- **Append-only history.** Every run is stored (enables future trend arrows / verification).
  Local dev uses a JSON-file store; production target is Vercel Postgres (`db/schema.sql`) —
  same `ForecastStore` interface.
- **Sheet mirror via Apps Script webhook** (not a service account): keeps the sheet
  user-owned and avoids key management. No-op + never throws when unconfigured.
- **Free vs commercial data.** Runs on Open-Meteo's free (non-commercial) tier for dev;
  a commercial key is a config swap (`OPENMETEO_*` env vars) — no code change.

## Tech stack

Next.js (App Router, TypeScript) · React · Vercel (hosting + Cron) · Google Apps Script
webhook · Open-Meteo + api.weather.gov (data) · Vitest (tests).

## Repository layout

```
app/                     Next.js App Router
  page.tsx               dashboard page
  api/data/route.ts      latest board (JSON) for the UI
  api/refresh/route.ts   manual "Refresh now"
  api/cron/pull/route.ts daily 2 PM pull (DST guard)
components/
  ModelBoardGrid.tsx     the grid UI
lib/
  models.ts location.ts time.ts        config + ET/DST helpers
  openMeteo.ts nws.ts                   data-source clients
  ensemble.ts board.ts pipeline.ts      reduce + assemble the board
  store.ts runPull.ts sheets.ts         persist + orchestrate + Sheet mirror
  format.ts types.ts                    display helpers + domain types
  *.test.ts                             unit tests (Vitest)
fixtures/                sample API responses (USE_FIXTURE=1 runs offline)
scripts/genFixtures.ts   regenerate fixtures
db/schema.sql            Postgres target schema
docs/                    PLAN.md · APPS_SCRIPT.md · ARCHITECTURE.md
vercel.json              cron schedule (18:00 & 19:00 UTC)
```

## Running it

```bash
npm install
USE_FIXTURE=1 npm run dev      # offline, no keys → http://localhost:3000
npm test                       # unit tests
npm run build                  # production build
```

Environment variables (all optional for local dev): `OPENMETEO_FORECAST_BASE` /
`OPENMETEO_ENSEMBLE_BASE` / `OPENMETEO_API_KEY` (commercial tier), `NWS_USER_AGENT`,
`CRON_SECRET`, `SHEETS_WEBHOOK_URL` / `SHEETS_WEBHOOK_SECRET` (Google Sheet mirror),
`WEATHERHQ_DATA_DIR`. See `README.md` and `docs/APPS_SCRIPT.md`.
