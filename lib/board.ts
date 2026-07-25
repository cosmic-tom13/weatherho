import type {
  ConsensusDay,
  DailyTemp,
  GeoPoint,
  ModelBoard,
  ModelForecast,
  ModelId,
  SpreadDay,
} from "./types";
import type { RawDaily } from "./openMeteo";
import { round1 } from "./ensemble";

/** Map a Forecast-API daily block to DailyTemp[] (deterministic / blend). */
export function dailyFromRaw(raw: RawDaily): DailyTemp[] {
  return raw.time.map((date, i) => ({
    date,
    highF: round1(raw.temperature_2m_max[i] ?? null),
    lowF: round1(raw.temperature_2m_min[i] ?? null),
  }));
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function range(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.max(...values) - Math.min(...values);
}

/** Ordered union of all forecast dates across the model rows. */
function collectDates(rows: ModelForecast[]): string[] {
  const set = new Set<string>();
  for (const row of rows) for (const d of row.days) set.add(d.date);
  return [...set].sort();
}

/**
 * Drop the earliest forecast date (today) from every row, so the board starts
 * at tomorrow. The earliest date across all rows is the run day; removing it
 * shifts the window forward by one (Day 1 = tomorrow). Returns rows unchanged
 * if there are no dates.
 */
export function dropEarliestDate(rows: ModelForecast[]): ModelForecast[] {
  const dates = collectDates(rows);
  if (dates.length === 0) return rows;
  const drop = dates[0];
  return rows.map((r) => ({ ...r, days: r.days.filter((d) => d.date !== drop) }));
}

function valuesForDate(
  rows: ModelForecast[],
  date: string,
  pick: (d: DailyTemp) => number | null,
): number[] {
  const out: number[] = [];
  for (const row of rows) {
    const day = row.days.find((d) => d.date === date);
    const v = day ? pick(day) : null;
    if (v !== null && v !== undefined && !Number.isNaN(v)) out.push(v);
  }
  return out;
}

/**
 * Assemble the Model Board: align model rows on a shared set of dates and
 * derive the Consensus (mean) and Spread (range) rows.
 *
 * `consensusIds`, when provided, restricts which rows feed Consensus/Spread
 * (all displayed rows still appear in the grid). Omit to include every row.
 */
export function assembleBoard(
  location: GeoPoint,
  rows: ModelForecast[],
  generatedAt: string,
  consensusIds?: Set<ModelId>,
): ModelBoard {
  const dates = collectDates(rows);
  const consensusRows = consensusIds
    ? rows.filter((r) => consensusIds.has(r.modelId))
    : rows;

  const consensus: ConsensusDay[] = dates.map((date) => {
    const highs = valuesForDate(consensusRows, date, (d) => d.highF);
    const lows = valuesForDate(consensusRows, date, (d) => d.lowF);
    return {
      date,
      highF: round1(mean(highs)),
      lowF: round1(mean(lows)),
      highCount: highs.length,
      lowCount: lows.length,
    };
  });

  const spread: SpreadDay[] = dates.map((date) => {
    const highs = valuesForDate(consensusRows, date, (d) => d.highF);
    const lows = valuesForDate(consensusRows, date, (d) => d.lowF);
    return {
      date,
      highRangeF: round1(range(highs)),
      lowRangeF: round1(range(lows)),
    };
  });

  return { location, generatedAt, dates, rows, consensus, spread };
}
