import type { ModelBoard } from "./types";
import { MODELS } from "./models";
import { etRunDate } from "./time";

/**
 * Google Sheets mirror.
 *
 * The deployed 2 PM pull POSTs the assembled board to a Google Apps Script
 * "web app" that is bound to one fixed spreadsheet (see docs/APPS_SCRIPT.md).
 * The script writes a new dated tab. This keeps the sheet owned by the user
 * and avoids storing service-account keys in Vercel.
 *
 * No-op (and never throws) unless SHEETS_WEBHOOK_URL is configured, so it is
 * safe to ship before the webhook exists.
 */

const WEBHOOK_URL = process.env.SHEETS_WEBHOOK_URL ?? "";
const WEBHOOK_SECRET = process.env.SHEETS_WEBHOOK_SECRET ?? "";

const round = (n: number | null | undefined): string =>
  n === null || n === undefined || Number.isNaN(n) ? "" : String(Math.round(n));

/** Two-line day header: "Day N" over "Wed, Jul 15". */
function dayHeader(isoDate: string, i: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const label = d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `Day ${i + 1}\n${label}`;
}

/** Short forms of a row's note, so labels fit the Sheet's 115 px column A. */
const SHORT_NOTES: Record<string, string> = {
  "downscaled 2.5 km": "2.5 km",
  "raw, not downscaled": "raw",
};

/** The tab name for a run (ET calendar date, e.g. 2026-07-14). */
export function tabNameFor(board: ModelBoard): string {
  return etRunDate(new Date(board.generatedAt));
}

/**
 * Render the board as the 2D string grid that mirrors the dashboard:
 * models × 10 days (low / high per cell), plus Consensus and Spread rows.
 * Matches the layout the user approved for the manual sheet.
 */
export function boardToRows(board: ModelBoard): string[][] {
  const runDate = new Date(board.generatedAt).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const cell = (id: string, date: string): string => {
    const day = board.rows
      .find((r) => r.modelId === id)
      ?.days.find((d) => d.date === date);
    if (!day) return "";
    return `${round(day.lowF)} / ${round(day.highF)}`;
  };

  const rows: string[][] = [];
  rows.push([`WeatherHQ — Model Board — ${board.location.label}`]);
  rows.push([`Run: ${runDate}, 2:00 PM ET`]);
  rows.push([]);
  rows.push(["Model", ...board.dates.map((d, i) => dayHeader(d, i))]);

  for (const m of MODELS) {
    const note = board.rows.find((r) => r.modelId === m.id)?.note;
    const name = note ? `${m.label} (${SHORT_NOTES[note] ?? note})` : m.label;
    const label = m.excludeFromConsensus ? `${name} (ref)` : name;
    rows.push([label, ...board.dates.map((d) => cell(m.id, d))]);
  }

  rows.push([
    "Consensus",
    ...board.consensus.map((c) => `${round(c.lowF)} / ${round(c.highF)}`),
  ]);
  rows.push([
    "Spread (high)",
    ...board.spread.map((s) => (s.highRangeF === null ? "" : String(s.highRangeF))),
  ]);
  return rows;
}

/**
 * Mirror the board to the Google Sheet. Best-effort: logs and returns on any
 * failure so a Sheets problem never breaks the daily pull. No-op if unconfigured.
 */
export async function mirrorBoardToSheet(board: ModelBoard): Promise<void> {
  if (!WEBHOOK_URL) return;
  try {
    const res = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret: WEBHOOK_SECRET,
        tabName: tabNameFor(board),
        values: boardToRows(board),
      }),
    });
    if (!res.ok) {
      console.warn(`Sheets mirror failed: HTTP ${res.status}`);
    }
  } catch (err) {
    console.warn("Sheets mirror skipped:", err);
  }
}
