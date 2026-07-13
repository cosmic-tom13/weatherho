import type { ModelBoard } from "./types";
import { KRDU } from "./location";
import { buildBoard } from "./pipeline";
import { getStore } from "./store";
import { etRunDate } from "./time";

export interface PullResult {
  runDate: string;
  board: ModelBoard;
}

/**
 * The daily pull: fetch all models, assemble the board, persist it.
 * (Phase 2 will also mirror to Google Sheets and evaluate alerts here.)
 */
export async function runPull(): Promise<PullResult> {
  const board = await buildBoard(KRDU);
  const runDate = etRunDate();
  await getStore().saveBoard(board, runDate);
  return { runDate, board };
}
