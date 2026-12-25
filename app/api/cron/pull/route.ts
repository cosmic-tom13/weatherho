import { NextResponse } from "next/server";
import { runPull } from "@/lib/runPull";
import { etParts, isPullHourET } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Daily 2 PM ET pull, triggered by Vercel Cron.
 *
 * Vercel Cron runs in UTC. 2 PM ET = 18:00 UTC (EDT) / 19:00 UTC (EST), so
 * vercel.json schedules BOTH 18:00 and 19:00 UTC and this guard ensures exactly
 * one of them proceeds — the one where local ET hour == 14. Pass ?force=1 to
 * bypass the guard (manual/testing); forced pulls never write to the Sheet.
 */
async function handle(req: Request): Promise<Response> {
  // Auth: Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const now = new Date();
  const { hour, dateStr } = etParts(now);

  if (!force && !isPullHourET(now)) {
    // Not the target hour — the sibling UTC schedule will handle it.
    return NextResponse.json({
      skipped: true,
      reason: `ET hour is ${hour}, waiting for 14`,
      etDate: dateStr,
    });
  }

  try {
    const { runDate, board } = await runPull({ toSheet: !force });
    return NextResponse.json({
      ok: true,
      runDate,
      models: board.rows.length,
      days: board.dates.length,
      generatedAt: board.generatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
