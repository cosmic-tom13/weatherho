import type { GeoPoint, ModelBoard, ModelConfig, ModelForecast } from "./types";
import { MODELS } from "./models";
import { KRDU } from "./location";
import { fetchForecastDaily, fetchEnsembleHourly } from "./openMeteo";
import { reduceEnsemble } from "./ensemble";
import { assembleBoard, dailyFromRaw } from "./board";

/** Fetch and normalize a single model into a ModelForecast. */
export async function fetchModelForecast(
  model: ModelConfig,
  loc: GeoPoint,
): Promise<ModelForecast> {
  const retrievedAt = new Date().toISOString();
  if (model.endpoint === "ensemble") {
    const raw = await fetchEnsembleHourly(model, loc);
    return { modelId: model.id, retrievedAt, days: reduceEnsemble(raw) };
  }
  const raw = await fetchForecastDaily(model, loc);
  return { modelId: model.id, retrievedAt, days: dailyFromRaw(raw) };
}

/**
 * Pull all 5 models for the location and assemble the Model Board.
 * Each model is fetched independently; a single model failure is surfaced
 * (fail-fast) so the operator knows the board is incomplete.
 */
export async function buildBoard(loc: GeoPoint = KRDU): Promise<ModelBoard> {
  const rows = await Promise.all(
    MODELS.map((m) => fetchModelForecast(m, loc)),
  );
  return assembleBoard(loc, rows, new Date().toISOString());
}
