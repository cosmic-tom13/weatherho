import type { ModelBoard } from "./types";
import { KRDU } from "./location";
import { buildBoard } from "./pipeline";
import { getStore } from "./store";
import { etRunDate } from "./time";
import { mirrorBoardToSheet } from "./sheets";

export interface PullResult {
  runDate: string;
  board: ModelBoard;
}

/**
 * The daily pull: fetch all models, assemble the board, persist it, and mirror
 * it to the Google Sheet (best-effort; no-op unless the webhook is configured).
 */
export async function runPull(): Promise<PullResult> {
  const board = await buildBoard(KRDU);
  const runDate = etRunDate();
  await getStore().saveBoard(board, runDate);
  await mirrorBoardToSheet(board);
  return { runDate, board };
}
