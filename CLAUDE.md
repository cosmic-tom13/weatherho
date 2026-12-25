# WeatherHQ — Project Memory

Regional-news weather app for the RDU market. Aggregates forecast **high/low temperatures**
from 5 models, pulled **daily at 2:00 PM ET**, into a scannable grid + Google Sheet for the
chief meteorologist. Full spec: `docs/PLAN.md`.

## Locked decisions
- **Data source:** Open-Meteo API (NOT weathermodels.com — no API, blocks automation, ToS).
  Commercial API key required (TV station = commercial use).
- **Location:** single point, **KRDU** (Raleigh-Durham Intl, 35.8776, -78.7875).
- **Forecast range:** **10 days starting tomorrow** (Day 1 = tomorrow). We fetch 11
  days and drop today in `buildBoard` (`dropEarliestDate`) — by 2pm today's high is
  locked. Display labels: NBM, NWS (short); NWS is days 1–~6 only.
- **Output:** web dashboard **+** auto-updated Google Sheet (dated tab per day).
- **Stack:** Next.js (App Router, TS) on Vercel; Vercel Postgres; Vercel Cron.

## The 5 models (Open-Meteo, except NBM and GEFS)
| Model | Type | Endpoint | `models=` |
|---|---|---|---|
| ECMWF | deterministic | Forecast API | `ecmwf_ifs025` |
| ECMWF EPS | ensemble (51) | Ensemble API | `ecmwf_ifs025` |
| GFS | deterministic | Forecast API | `gfs_seamless` |
| GEFS | ensemble (31), 2.5 km downscaled mean | NOAA NOMADS (`lib/gefs.ts`) | `gfs_seamless` (raw fallback) |
| NWS NCEP Blend (NBM) | blend | NOAA station bulletins (`lib/nbm.ts`) | n/a |

Deterministic: `daily=temperature_2m_max,temperature_2m_min`. Ensembles: fetch hourly
`temperature_2m` per member → per-member daily max/min → report ensemble **mean** + **spread**.
Always `temperature_unit=fahrenheit&timezone=America/New_York&forecast_days=10`.

### NBM (`lib/nbm.ts`)
- Read from NOAA's public S3 bulletins (NBE + NBX, `TXN` line, station KRDU), **not** Open-Meteo,
  whose NBM lows ran 1–3°F warm vs. the official max/min. 12Z = that morning's low; 00Z = prior day's high.
- Uses the newest complete run; evening runs lack tomorrow's low, filled from the run 6 h earlier.

### GEFS (`lib/gefs.ts`, `lib/grib2.ts`)
- The meteorologist relies on the **downscaled** GEFS, so the row is NOAA's 2.5 km NDGD ensemble mean from
  NOMADS' GRIB filter (~66 tiny requests per pull; NOMADS allows 120/min). Mean only, so no ± spread.
- Files hold 3-/6-hourly temperatures, not daily max/min: highs run ~1°F under weathermodels.com. Shown as is.
- Backups, in order: retry; previous run if the newest is missing/partial; raw Open-Meteo GEFS.
  The row's `note` ("downscaled 2.5 km" / "raw, not downscaled") always says which one is shown.
- Finished runs are cached with `unstable_cache`; a first pull takes ~25 s.

### Extra source: NWS official forecast (`lib/nws.ts`)
- **api.weather.gov** point forecast added as a 6th row (`source: "nws"`). Two-step:
  `/points/{lat},{lon}` → forecast URL → day/night periods (day=high; each
  overnight low is the FOLLOWING day's morning low — attached to next date so
  lows align with the models' calendar-day minimums).
  ~7 days only (days 8–10 blank). Requires a `User-Agent` (env `NWS_USER_AGENT`).
- Shown as a **reference row only**: `excludeFromConsensus: true` keeps it OUT of
  Consensus/Spread (it's NBM-derived, so it would double-weight the blend).
- Sources are now fetched with **per-source tolerance**: one failed feed yields an empty
  row with an `error` note instead of failing the whole board (`buildBoard`).

### Google Sheet auto-append (`lib/sheets.ts`)
- The 2pm pull POSTs the board to a Google **Apps Script web app** bound to one
  evergreen sheet ("WeatherHQ — KRDU Model Board (daily)"); the script writes a
  new **dated tab** per run. Setup steps + script: `docs/APPS_SCRIPT.md`.
- **Only the scheduled 2 PM pull writes the Sheet** (`runPull({ toSheet: true })`). Page loads,
  "Refresh now" and `?force=1` must not: they would overwrite the day's 2 PM record.
- Env: `SHEETS_WEBHOOK_URL`, `SHEETS_WEBHOOK_SECRET`. Mirror is **no-op + never
  throws** when unset, so the pull is unaffected until configured.
- Chosen over a service account to avoid key management and keep the sheet
  user-owned. `boardToRows()` mirrors the dashboard (low/high, 2-line day
  headers, Consensus/Spread); run line is only "Run: <date>, 2:00 PM ET".
- Column A labels are short to fit 115 px: "GEFS (2.5 km)" / "GEFS (raw)", "NWS (ref)", "Consensus", "Spread (high)".
  The dashboard keeps the full wording.
- Script sets widths (A 115 px, B–K 55 px), column A overflow (no wrap) and `onOpen` jumps to the newest tab (editors, desktop only).
  Script edits need a new version of the existing Apps Script deployment, done by the user.

## Grid layout
Model Board = 5 models (rows) × 10 forecast days (columns), each cell High/Low °F, plus a
**Consensus** row (mean) and a **Spread** row (max−min of highs, heat-mapped).

## Key gotchas
- **DST cron:** Vercel Cron is UTC. 2pm ET = 18:00 UTC (EDT) / 19:00 UTC (EST). Schedule BOTH
  18:00 & 19:00 UTC; guard handler to run only when local ET hour == 14.
- Every pull is stored append-only (enables trend arrows, verification, audit).
- ACIS (`data.rcc-acis.org`) is the free source for KRDU observed highs/lows, records & normals
  (powers verification scorecard + records context).

## Roadmap
- **P1 (MVP):** Open-Meteo client, KRDU, days 1–10, DB schema, 2pm cron, Model Board grid
  (Consensus/Spread), Google Sheet mirror, manual refresh.
- **P2:** trend arrows, records/normals + alerts + 2pm digest, CSV/PNG export.
- **P3:** verification scorecard (bias/MAE), ensemble probabilities/spaghetti, precip/wind.

## Branch
Develop on `claude/weather-models-aggregator-plan-egsu04`.
