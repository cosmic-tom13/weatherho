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
 * Fetch all models, assemble the board and persist it.
 *
 * The Google Sheet is the meteorologist's daily 2 PM record, so only the
 * scheduled pull may write it (`toSheet`). Page loads and manual refreshes must
 * not, or they would overwrite that day's tab with off-cycle numbers.
 */
export async function runPull({ toSheet = false } = {}): Promise<PullResult> {
  const board = await buildBoard(KRDU);
  const runDate = etRunDate();
  await getStore().saveBoard(board, runDate);
  if (toSheet) await mirrorBoardToSheet(board);
  return { runDate, board };
}
