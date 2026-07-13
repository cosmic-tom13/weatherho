# WeatherHQ — Model Temperature Aggregator for the Chief Meteorologist

## Context

Our chief meteorologist currently pulls raw guidance from **weathermodels.com** by hand and eyeballs high/low temperatures model-by-model. That's slow, error-prone, and leaves no history. This app automates a **daily 2:00 PM ET pull** of forecast **high and low temperatures** from the **five models he named** at **KRDU (Raleigh-Durham International Airport)** and lays them side-by-side in a grid he can scan in seconds — then archives each pull so he can see how the forecast is trending.

Key decisions (confirmed):
- **Data source: Open-Meteo API.** weathermodels.com has no public API and blocks automation (fragile + against ToS). All five requested models are served cleanly by Open-Meteo as JSON. *(The station is commercial, so we provision an Open-Meteo commercial API key.)*
- **Output: a shareable web dashboard PLUS an auto-updated Google Sheet** each day.
- **Coverage: a single point — KRDU (Raleigh-Durham International Airport, 35.8776°N, 78.7875°W).**
- **Forecast range: days 1–10.**

The five models → Open-Meteo mapping:

| Requested model | Type | Open-Meteo endpoint | `models=` value |
|---|---|---|---|
| ECMWF | Deterministic (HRES) | Forecast API | `ecmwf_ifs025` |
| ECMWF EPS | Ensemble (51 members) | Ensemble API | `ecmwf_ifs025` |
| GFS | Deterministic | Forecast API | `gfs_seamless` |
| GEFS | Ensemble (31 members) | Ensemble API | `gfs_seamless` |
| NWS NCEP Blend (NBM) | Blended guidance | Forecast API | `ncep_nbm_conus` |

Deterministic + NBM return `daily=temperature_2m_max,temperature_2m_min` directly. For the two **ensembles** we request hourly `temperature_2m` per member and compute each member's daily max/min, then report the **ensemble mean** high/low (and the spread) — this is what makes the ensemble rows meaningful vs. the deterministic ones.

---

## App Functionality (what it does)

1. **Scheduled daily pull @ 2:00 PM ET.** Timed to catch the fresh 12z GFS/ECMWF runs plus the latest GEFS/EPS. Fetches high/low for all 5 models at KRDU × forecast days 1–10.
2. **Persist every run.** Each 2pm snapshot is stored so nothing is overwritten — enables trend tracking, verification, and audit.
3. **Serve a grid dashboard** the meteorologist opens in a browser.
4. **Mirror the grid into a Google Sheet** (a new dated tab each day) for his existing spreadsheet workflow.
5. **Manual "Refresh now"** to pull an off-cycle run on demand.
6. **Alerting** on notable conditions (freeze, heat, record proximity, big model disagreement, big run-to-run swing).

---

## Format & Layout of the Grid

Because we pull a **single point (KRDU)**, the grid is a clean model × day matrix:

**Primary view — "Model Board":**
- Rows = the 5 models, each cell showing **High / Low °F**.
- Columns = **forecast days 1–10** (dated headers).
- A **Consensus** row = mean High/Low across the 5 models for each day.
- A **Spread** row = range (max−min) of the model highs per day → the disagreement / uncertainty flag.
- Ensemble rows (EPS/GEFS) also show their member spread.

The Google Sheet mirrors the Model Board: one tab per pull date, models as rows, forecast days 1–10 as columns (High/Low), plus consensus & spread rows.

---

## UI / UX

- **Dense but calm.** Broadcast meteorologists scan fast — monospaced/tabular numerals, tight rows, sticky model column and dated header row.
- **Color = meaning, not decoration.** Cells tinted on a diverging temperature scale (cool→warm); the **Spread** row heat-mapped so high-disagreement days jump out. (Follow the `dataviz` skill palette; must pass light/dark contrast.)
- **Trend arrows.** In each consensus cell, ▲/▼ vs. yesterday's 2pm run for the same valid day, with the delta (e.g., "▲ +3°"). This is the single most useful at-a-glance signal.
- **Flag chips** on cells: 🧊 freeze (low ≤ 32°), 🔥 heat (high ≥ 95°), 📈 record watch (within 2° of daily record), ⚠︎ high spread.
- **Header bar:** last-run timestamp + model run IDs (e.g., "ECMWF 12z, GFS 12z") and a **Refresh now** button.
- **Export buttons:** CSV, a branded **graphics-ready PNG** of the table for on-air/social, and a one-click "copy consensus summary sentence."
- Responsive; works on a newsroom desktop and a phone at the anchor desk.

---

## Backend Requirements

**Stack:** Next.js (App Router, TypeScript) on **Vercel**; **Vercel Postgres/Neon** for history; **Vercel Cron** for the schedule.

- `lib/models.ts` — the 5-model config (endpoint + `models=` value + type).
- `lib/location.ts` — the single KRDU point (`lat 35.8776, lon -78.7875`, label "KRDU — Raleigh-Durham Intl"). Kept as a small config so more points can be added later.
- `lib/openMeteo.ts` — typed client. Forecast API (`api.open-meteo.com/v1/forecast`) for ECMWF/GFS/NBM with `forecast_days=10&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=America/New_York`. Ensemble API (`ensemble-api.open-meteo.com/v1/ensemble`) for EPS/GEFS with `forecast_days=10` hourly `temperature_2m` per member. Retries with backoff; records the model run/init time.
- `lib/ensemble.ts` — reduce per-member hourly → per-member daily max/min → ensemble **mean** + **spread (stdev/range)**.
- `lib/db.ts` + `db/schema.sql` — table `forecasts(run_ts, run_date, model, location_id, forecast_date, high_f, low_f, ens_mean_high, ens_mean_low, ens_spread, retrieved_at)`, append-only; indexed on (run_date, location_id, model).
- `lib/sheets.ts` — Google Sheets API via a **service account** (so the deployed cron can write unattended) to append a dated tab. *(The Google Drive/Sheets MCP in this session is used only to create/seed the target spreadsheet during setup.)*
- `app/api/cron/pull/route.ts` — the 2pm job: fetch → normalize → write DB → write Sheet → evaluate alerts. Protected by a `CRON_SECRET`.
- `app/api/data/route.ts` — serves grid + trend data to the frontend.
- **DST-safe scheduling:** Vercel Cron runs in **UTC**. 2pm ET = 18:00 UTC (EDT) / 19:00 UTC (EST). Schedule the job at **both 18:00 and 19:00 UTC** and guard the handler so it only runs when local ET hour == 14 (exactly one fires year-round).

**Front-end requirements:** `app/page.tsx` (Model Board — models × days 1–10), `app/verification/page.tsx` (scorecard — see below), and `components/` (Grid, TempCell, SpreadBadge, TrendArrow, FlagChip, ExportBar). Server components fetch from `/api/data`; the grid is a client component for interactivity.

---

## Recommended Enhancements (in the meteorologist's shoes)

Beyond the raw ask, these make his day materially faster — proposed in priority order:

1. **Consensus + disagreement (in from day one).** Mean and spread rows turn 5 numbers into one decision plus a confidence read.
2. **Run-to-run trend arrows (day one).** "Are models trending warmer or colder than yesterday?" is his most-asked question; we already store history, so this is cheap.
3. **Model verification scorecard.** Compare each model's past forecasts to **observed** highs/lows at KRDU and show rolling **bias & MAE per model** (e.g., "GFS runs ~2° warm on KRDU lows"). Tells him which model to trust locally — arguably the highest-value feature. Observed data + records + normals from **ACIS (`data.rcc-acis.org`)** for station KRDU, which is free JSON.
4. **Records & normals context.** Show each date's record high/low and climatological normal beside the forecast ("forecast 96°, record 98° / 1954"). Instant on-air story hooks. (Same ACIS source as #3.)
5. **Ensemble probabilities.** From EPS/GEFS members: P(high ≥ threshold), P(low ≤ 32° freeze), and a spaghetti/box view — quantifies uncertainty for high-impact days.
6. **Threshold alerts + 2pm digest.** Auto-flag freeze/heat/record-watch/big-swing/high-spread, and send a **Slack or email digest** with the grid image and flags right after the pull — he gets the briefing without opening the app.
7. **Graphics-ready export.** Branded PNG table + copy-ready summary sentence for broadcast and social.
8. **Extensible to more elements.** Schema/model config generalize so **precip, wind, sky** can be added later without rework (temperature-only for v1).

---

## Phased Roadmap

- **Phase 1 (MVP):** Open-Meteo client + 5-model mapping, KRDU point, days 1–10, DB schema, 2pm DST-safe cron, Model Board grid with Consensus/Spread, Google Sheet mirror, manual refresh. *Delivers the core ask.*
- **Phase 2:** Trend arrows, records/normals + alerts + 2pm digest, CSV/PNG export.
- **Phase 3:** Verification scorecard (bias/MAE), ensemble probabilities & spaghetti, extensibility to precip/wind.

---

## Verification (how we'll prove it works)

1. **Unit:** `lib/ensemble.ts` reduction against a saved sample ensemble response (known members → expected daily max/min/spread); `lib/openMeteo.ts` model-mapping and unit/timezone params.
2. **Live integration:** run the pull handler once locally against Open-Meteo for KRDU and confirm all 5 models return finite High/Low in °F for days 1–10 and rows land in the DB.
3. **End-to-end (drive the real app):** start the app (`/run` skill / `next dev`), load the Model Board, confirm the grid renders all 5 model rows × days 1–10 with Consensus/Spread, and hit **Refresh now**. Confirm a dated tab appears in the Google Sheet.
4. **Cron/DST check:** invoke the cron route with the `CRON_SECRET` and confirm the ET-hour guard fires exactly once across an 18:00/19:00 UTC pair.
5. **Sanity vs. source:** spot-check one day against Open-Meteo's own site to confirm values match.

## Deployment

Deploy to Vercel (Vercel MCP available). Provision Vercel Postgres, `CRON_SECRET`, Open-Meteo commercial key, and Google service-account creds as env vars. Cron entries at 18:00 & 19:00 UTC in `vercel.json`. All code committed to branch `claude/weather-models-aggregator-plan-egsu04`.
