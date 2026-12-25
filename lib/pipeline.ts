import { unstable_cache } from "next/cache";
import type {
  GeoPoint,
  ModelBoard,
  ModelConfig,
  ModelForecast,
  ModelId,
} from "./types";
import { MODELS } from "./models";
import { KRDU } from "./location";
import { fetchForecastDaily, fetchEnsembleHourly } from "./openMeteo";
import { fetchGefsDownscaled, loadGefsRun } from "./gefs";
import { fetchNbmDaily } from "./nbm";
import { fetchNwsDaily } from "./nws";
import { reduceEnsemble } from "./ensemble";
import { assembleBoard, dailyFromRaw, dropEarliestDate } from "./board";

/** A finished run never changes, so share it between requests and instances. */
const cachedGefsRun = unstable_cache(loadGefsRun, ["gefs-downscaled-v1"], {
  revalidate: 86_400,
});

/** Downscaled GEFS, or the raw GEFS (labeled as such) if NOAA is unavailable. */
async function fetchGefs(model: ModelConfig, loc: GeoPoint): Promise<ModelForecast> {
  const base = { modelId: model.id, retrievedAt: new Date().toISOString() };
  if (process.env.USE_FIXTURE !== "1") {
    try {
      const { run, days } = await fetchGefsDownscaled(loc, new Date(), cachedGefsRun);
      return { ...base, days, run, note: "downscaled 2.5 km" };
    } catch (err) {
      console.warn("Downscaled GEFS unavailable, using raw GEFS:", err);
    }
  }
  const raw = await fetchEnsembleHourly(model, loc);
  return { ...base, days: reduceEnsemble(raw), note: "raw, not downscaled" };
}

/** Fetch and normalize a single source into a ModelForecast. */
export async function fetchModelForecast(
  model: ModelConfig,
  loc: GeoPoint,
): Promise<ModelForecast> {
  const retrievedAt = new Date().toISOString();
  if (model.source === "nws") {
    return { modelId: model.id, retrievedAt, days: await fetchNwsDaily(loc) };
  }
  if (model.source === "gefs-downscaled") return fetchGefs(model, loc);
  if (model.source === "nbm") {
    return { modelId: model.id, retrievedAt, days: await fetchNbmDaily() };
  }
  if (model.endpoint === "ensemble") {
    const raw = await fetchEnsembleHourly(model, loc);
    return { modelId: model.id, retrievedAt, days: reduceEnsemble(raw) };
  }
  const raw = await fetchForecastDaily(model, loc);
  return { modelId: model.id, retrievedAt, days: dailyFromRaw(raw) };
}

/**
 * Pull every configured source for the location and assemble the Model Board.
 * Sources are fetched independently and a single source failure is tolerated:
 * that row comes back empty with an `error` note rather than failing the whole
 * board. Consensus/Spread are computed only over consensus-eligible rows.
 */
export async function buildBoard(loc: GeoPoint = KRDU): Promise<ModelBoard> {
  const rows = await Promise.all(
    MODELS.map(async (m) => {
      try {
        return await fetchModelForecast(m, loc);
      } catch (err) {
        return {
          modelId: m.id,
          retrievedAt: new Date().toISOString(),
          days: [],
          error: err instanceof Error ? err.message : String(err),
        } satisfies ModelForecast;
      }
    }),
  );
  const consensusIds = new Set<ModelId>(
    MODELS.filter((m) => !m.excludeFromConsensus).map((m) => m.id),
  );
  // Drop today so the board starts at tomorrow (Day 1 = tomorrow, out to +10).
  const shifted = dropEarliestDate(rows);
  return assembleBoard(loc, shifted, new Date().toISOString(), consensusIds);
}
