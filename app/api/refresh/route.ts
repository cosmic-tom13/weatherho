import { NextResponse } from "next/server";
import { runPull } from "@/lib/runPull";

export const dynamic = "force-dynamic";

/** Manual "Refresh now" — pulls an off-cycle run on demand (dashboard only, not the Sheet). */
export async function POST() {
  try {
    const { runDate, board } = await runPull();
    return NextResponse.json({ ok: true, runDate, generatedAt: board.generatedAt });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
