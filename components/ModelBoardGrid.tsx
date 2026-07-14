"use client";

import { useCallback, useEffect, useState } from "react";
import type { ModelBoard, ModelId, DailyTemp } from "@/lib/types";
import { MODELS, MODEL_BY_ID } from "@/lib/models";
import {
  fmtTemp,
  fmtDayHeader,
  tempBg,
  spreadBg,
} from "@/lib/format";

function dayFor(
  board: ModelBoard,
  modelId: ModelId,
  date: string,
): DailyTemp | undefined {
  const row = board.rows.find((r) => r.modelId === modelId);
  return row?.days.find((d) => d.date === date);
}

function Cell({ hi, lo, bg }: { hi: string; lo: string; bg: string }) {
  return (
    <td className="daycell" style={{ background: bg }}>
      <span className="lo">{lo}</span>
      <span className="sep">/</span>
      <span className="hi">{hi}</span>
    </td>
  );
}

export default function ModelBoardGrid() {
  const [board, setBoard] = useState<ModelBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/data", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
    setBoard(json.board as ModelBoard);
  }, []);

  useEffect(() => {
    load()
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  if (loading) return <div className="loading">Loading model guidance…</div>;

  if (error) {
    return (
      <div>
        <div className="error">Failed to load data: {error}</div>
        <div style={{ marginTop: 12 }}>
          <button className="refresh" onClick={refresh} disabled={refreshing}>
            {refreshing ? "Retrying…" : "Retry"}
          </button>
        </div>
      </div>
    );
  }

  if (!board) return null;

  const generated = new Date(board.generatedAt).toLocaleString("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div>
      <div className="topbar">
        <div>
          <div className="title">Model Board · {board.location.label}</div>
        </div>
        <button className="refresh" onClick={refresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh now"}
        </button>
      </div>

      <div className="meta">
        <span className="pill">Last run: {generated} ET</span>
        <span className="pill">
          {board.rows.length} sources · {board.dates.length} days
        </span>
        <span className="pill warn">Dev data · free tier (non-commercial)</span>
      </div>

      <div className="panel">
        <table className="board">
          <thead>
            <tr>
              <th className="modelcol">Model</th>
              {board.dates.map((date, i) => {
                const { weekday, day } = fmtDayHeader(date);
                return (
                  <th key={date}>
                    <div>Day {i + 1}</div>
                    <div style={{ fontWeight: 400, color: "#6b7280" }}>
                      {weekday} {day}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {MODELS.map((m) => (
              <tr key={m.id}>
                <th className="modelcol">
                  {m.label}
                  <span className="kind">
                    {m.kind === "ensemble"
                      ? `ensemble · ${m.members} members (mean)`
                      : m.kind}
                    {m.excludeFromConsensus ? " · reference (not in consensus)" : ""}
                  </span>
                </th>
                {board.dates.map((date) => {
                  const d = dayFor(board, m.id, date);
                  const hasSpread =
                    m.kind === "ensemble" &&
                    d?.highSpreadF !== null &&
                    d?.highSpreadF !== undefined;
                  return (
                    <td
                      key={date}
                      className="daycell"
                      style={{ background: tempBg(d?.highF ?? null) }}
                    >
                      <span className="lo">{fmtTemp(d?.lowF)}</span>
                      <span className="sep">/</span>
                      <span className="hi">{fmtTemp(d?.highF)}</span>
                      {hasSpread && (
                        <span className="spreadval">±{d!.highSpreadF}° hi</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}

            <tr className="consensus">
              <th className="modelcol">
                Consensus
                <span className="kind">mean of models</span>
              </th>
              {board.consensus.map((c) => (
                <Cell
                  key={c.date}
                  hi={fmtTemp(c.highF)}
                  lo={fmtTemp(c.lowF)}
                  bg={tempBg(c.highF)}
                />
              ))}
            </tr>

            <tr className="spread">
              <th className="modelcol">Spread (high range)</th>
              {board.spread.map((s) => (
                <td key={s.date} style={{ background: spreadBg(s.highRangeF) }}>
                  {s.highRangeF === null ? "–" : `${s.highRangeF}°`}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="legend">
        <span>
          <strong>Each cell: low / high °F</strong>
        </span>
        <span>
          <span className="sw" style={{ background: tempBg(30) }} />
          cooler
        </span>
        <span>
          <span className="sw" style={{ background: tempBg(90) }} />
          warmer
        </span>
        <span>
          <span className="sw" style={{ background: spreadBg(12) }} />
          high model disagreement
        </span>
        <span>Ensemble cells show ± member spread of daily highs.</span>
      </div>
    </div>
  );
}
