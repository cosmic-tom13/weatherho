import { promises as fs } from "node:fs";
import path from "node:path";
import type { ModelBoard } from "./types";
import { etRunDate } from "./time";

/**
 * Append-only store of daily Model Board snapshots.
 *
 * Phase 1 ships a local JSON-file store so the app runs end-to-end without a
 * database. The interface mirrors what the Vercel Postgres implementation will
 * provide (see db/schema.sql), so swapping in Postgres later is drop-in.
 */
export interface ForecastStore {
  /** Persist a board under its ET run date (append-only; overwrites same day). */
  saveBoard(board: ModelBoard, runDate?: string): Promise<void>;
  /** Most recent stored board, or null if none. */
  latestBoard(): Promise<ModelBoard | null>;
  /** Board for a specific ET run date, or null. */
  boardForRunDate(runDate: string): Promise<ModelBoard | null>;
  /** All stored run dates, most recent first. */
  listRunDates(): Promise<string[]>;
}

// On Vercel the project filesystem is read-only; only /tmp is writable (and
// ephemeral per instance). Locally we use ./.data. Override with WEATHERHQ_DATA_DIR.
// NOTE: /tmp is per-instance and non-durable — production should swap in the
// Postgres store (db/schema.sql) via the same ForecastStore interface.
const DATA_DIR =
  process.env.WEATHERHQ_DATA_DIR ??
  (process.env.VERCEL ? "/tmp/weatherhq-data" : path.join(process.cwd(), ".data"));
const RUNS_DIR = path.join(DATA_DIR, "runs");

class FileStore implements ForecastStore {
  private async ensure(): Promise<void> {
    await fs.mkdir(RUNS_DIR, { recursive: true });
  }

  async saveBoard(board: ModelBoard, runDate = etRunDate()): Promise<void> {
    // Best-effort: a read-only FS must not fail the request that built the board.
    try {
      await this.ensure();
      const file = path.join(RUNS_DIR, `${runDate}.json`);
      await fs.writeFile(file, JSON.stringify(board, null, 2), "utf8");
    } catch (err) {
      console.warn("saveBoard skipped (non-writable store):", err);
    }
  }

  async listRunDates(): Promise<string[]> {
    await this.ensure();
    const files = await fs.readdir(RUNS_DIR);
    return files
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(/\.json$/, ""))
      .sort()
      .reverse();
  }

  async boardForRunDate(runDate: string): Promise<ModelBoard | null> {
    try {
      const raw = await fs.readFile(
        path.join(RUNS_DIR, `${runDate}.json`),
        "utf8",
      );
      return JSON.parse(raw) as ModelBoard;
    } catch {
      return null;
    }
  }

  async latestBoard(): Promise<ModelBoard | null> {
    const dates = await this.listRunDates();
    if (dates.length === 0) return null;
    return this.boardForRunDate(dates[0]);
  }
}

let store: ForecastStore | null = null;

export function getStore(): ForecastStore {
  if (!store) store = new FileStore();
  return store;
}
