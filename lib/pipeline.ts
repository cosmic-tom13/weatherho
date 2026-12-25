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
import { fetchNbmDaily } from "./nbm";
import { fetchNwsDaily } from "./nws";
import { reduceEnsemble } from "./ensemble";
import { assembleBoard, dailyFromRaw, dropEarliestDate } from "./board";

/** Fetch and normalize a single source into a ModelForecast. */
export async function fetchModelForecast(
  model: ModelConfig,
  loc: GeoPoint,
): Promise<ModelForecast> {
  const retrievedAt = new Date().toISOString();
  if (model.source === "nws") {
    return { modelId: model.id, retrievedAt, days: await fetchNwsDaily(loc) };
  }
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
