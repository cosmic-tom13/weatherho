import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { runPull } from "@/lib/runPull";

export const dynamic = "force-dynamic";

/**
 * Returns the latest Model Board for the dashboard.
 * If nothing is stored yet, performs a first pull so the page has data.
 */
export async function GET() {
  try {
    const store = getStore();
    let board = await store.latestBoard();
    if (!board) {
      const result = await runPull();
      board = result.board;
    }
    return NextResponse.json({ board });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
