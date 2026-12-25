"use client";

import { useCallback, useEffect, useState } from "react";
import type { ModelBoard, ModelId, DailyTemp, ConsensusDay, SpreadDay } from "@/lib/types";
import { MODELS } from "@/lib/models";
import { fmtTemp, fmtDayHeader } from "@/lib/format";

function dayFor(
  board: ModelBoard,
  modelId: ModelId,
  date: string,
): DailyTemp | undefined {
  const row = board.rows.find((r) => r.modelId === modelId);
  return row?.days.find((d) => d.date === date);
}

/** Cell hue (0-60, blue→red), matching the shareable-artifact palette. */
function cellHue(f: number | null | undefined): number {
  if (f === null || f === undefined || Number.isNaN(f)) return 210;
  return Math.max(6, Math.min(60, Math.round(42 - 2.48 * (f - 83))));
}

/** Spread-row saturation ratio (0-1), saturates around 12°F. */
function spreadRatio(rangeF: number | null | undefined): number {
  if (rangeF === null || rangeF === undefined || Number.isNaN(rangeF)) return 0;
  return Math.max(0, Math.min(1, rangeF / 12));
}

/** Which version of the data a row holds, e.g. "downscaled 2.5 km". */
function noteFor(board: ModelBoard, id: ModelId): string | undefined {
  return board.rows.find((r) => r.modelId === id)?.note;
}

function kindLabel(m: (typeof MODELS)[number]): string {
  const base =
    m.kind === "ensemble"
      ? `ensemble · ${m.members}-member mean`
      : m.kind === "blend"
        ? "NWS blend"
        : m.kind;
  return m.excludeFromConsensus ? `${base} · reference (not in consensus)` : base;
}

function fullDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function summarize(board: ModelBoard) {
  const highs = board.consensus.map((c) => c.highF).filter((h): h is number => h !== null);
  const ranges = board.spread
    .map((s) => s.highRangeF)
    .filter((r): r is number => r !== null);

  const warm = board.consensus.reduce<ConsensusDay | null>(
    (best, c) => (c.highF !== null && (best === null || c.highF > (best.highF ?? -Infinity)) ? c : best),
    null,
  );
  const cool = board.consensus.reduce<ConsensusDay | null>(
    (best, c) => (c.highF !== null && (best === null || c.highF < (best.highF ?? Infinity)) ? c : best),
    null,
  );
  const widest = board.spread.reduce<SpreadDay | null>(
    (best, s) =>
      s.highRangeF !== null && (best === null || s.highRangeF > (best.highRangeF ?? -Infinity)) ? s : best,
    null,
  );

  return {
    warm: warm && highs.length ? { value: Math.round(warm.highF!), date: warm.date } : null,
    cool: cool && highs.length ? { value: Math.round(cool.highF!), date: cool.date } : null,
    widest: widest && ranges.length ? { value: widest.highRangeF!, date: widest.date } : null,
  };
}

export default function ModelBoardGrid() {
  const [board, setBoard] = useState<ModelBoard | null>(null);
  const [commercial, setCommercial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/data", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
    setBoard(json.board as ModelBoard);
    setCommercial(Boolean(json.commercial));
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

  const header = (
    <div className="topline">
      <div>
        <div className="eyebrow">WeatherHQ · RDU Market Guidance</div>
        <h1>Model Board — low / high temperatures</h1>
      </div>
      <button className="refresh" onClick={refresh} disabled={refreshing || loading}>
        {refreshing ? "Refreshing…" : "Refresh now"}
      </button>
    </div>
  );

  if (loading) {
    return (
      <div className="page">
        {header}
        <div className="loading">Loading model guidance…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page">
        {header}
        <div className="error" style={{ marginTop: 18 }}>
          Failed to load data: {error}
        </div>
      </div>
    );
  }

  if (!board) return null;

  const generated = new Date(board.generatedAt).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const consensusModelCount = MODELS.filter((m) => !m.excludeFromConsensus).length;
  const { warm, cool, widest } = summarize(board);

  return (
    <div className="page">
      {header}
      <p className="sub">
        Ten-day forecast (<b>Day 1 = tomorrow</b>) lows and highs from {consensusModelCount}{" "}
        guidance models plus the official NWS forecast (reference) for{" "}
        <b>{board.location.label}</b>. Each cell reads low / high °F. Cells are shaded by
        the daily high; the Consensus row is the model mean and Spread flags where the
        models disagree.
      </p>

      <div className="meta">
        <span className="pill">
          <span className="dot" /> Last run <b>{generated} ET</b>
        </span>
        <span className="pill">
          {board.rows.length} sources · <b>{board.dates.length} days</b>
        </span>
        <span className="pill">
          Sources <b>Open-Meteo · NOAA/NWS</b>
        </span>
        <span className="pill warn">
          Live data · {commercial ? "commercial tier" : "free tier (non-commercial)"}
        </span>
      </div>

      {(warm || cool || widest) && (
        <div className="cards">
          {warm && (
            <div className="card">
              <div className="k">Warmest day (consensus high)</div>
              <div className="v">
                {warm.value}
                <span className="u">°F</span>
              </div>
              <div className="d">{fullDate(warm.date)}</div>
            </div>
          )}
          {cool && (
            <div className="card">
              <div className="k">Coolest day (consensus high)</div>
              <div className="v">
                {cool.value}
                <span className="u">°F</span>
              </div>
              <div className="d">{fullDate(cool.date)}</div>
            </div>
          )}
          {widest && (
            <div className="card">
              <div className="k">Largest model disagreement</div>
              <div className="v">
                {widest.value}
                <span className="u">°F range</span>
              </div>
              <div className="d">{fullDate(widest.date)} · on the daily high</div>
            </div>
          )}
        </div>
      )}

      <div className="board-wrap">
        <table className="board">
          <thead>
            <tr>
              <th scope="col">Model</th>
              {board.dates.map((date, i) => {
                const { weekday, day } = fmtDayHeader(date);
                return (
                  <th scope="col" key={date}>
                    <span className="dnum">Day {i + 1}</span>
                    <span className="ddate">
                      {weekday} {day}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {MODELS.map((m) => (
              <tr key={m.id}>
                <th scope="row" className="rowh">
                  <span className="mlabel">{m.label}</span>
                  <span className="mkind">{kindLabel(m)}</span>
                  {noteFor(board, m.id) && (
                    <span className="mkind">{noteFor(board, m.id)}</span>
                  )}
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
                      className="cell"
                      style={{ ["--h" as string]: cellHue(d?.highF) }}
                    >
                      <span className="lo">{fmtTemp(d?.lowF)}</span>
                      <span className="hi">{fmtTemp(d?.highF)}</span>
                      {hasSpread && <span className="pm">±{d!.highSpreadF}°</span>}
                    </td>
                  );
                })}
              </tr>
            ))}

            <tr className="consensus sumtop">
              <th scope="row" className="rowh">
                <span className="mlabel">Consensus</span>
                <span className="mkind">mean of {consensusModelCount} models</span>
              </th>
              {board.consensus.map((c) => (
                <td key={c.date} className="cell" style={{ ["--h" as string]: cellHue(c.highF) }}>
                  <span className="lo">{fmtTemp(c.lowF)}</span>
                  <span className="hi">{fmtTemp(c.highF)}</span>
                </td>
              ))}
            </tr>

            <tr className="spread">
              <th scope="row" className="rowh">
                <span className="mlabel">Spread</span>
                <span className="mkind">high range (max − min)</span>
              </th>
              {board.spread.map((s) => (
                <td
                  key={s.date}
                  className="scell"
                  style={{ ["--s" as string]: spreadRatio(s.highRangeF) }}
                >
                  {s.highRangeF === null ? "–" : `${s.highRangeF}°`}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="legend">
        <span className="grp">
          Temperature
          <span style={{ display: "inline-flex", flexDirection: "column", gap: 3 }}>
            <span className="ramp" />
            <span className="rlabels">
              <span>cooler</span>
              <span>warmer</span>
            </span>
          </span>
        </span>
        <span className="grp">
          <span
            className="sw"
            style={{ background: "color-mix(in srgb, var(--danger) 55%, var(--panel))" }}
          />{" "}
          high model disagreement
        </span>
        <span className="grp">
          Each cell: low / <b style={{ color: "var(--ink)" }}>high</b> °F · ensembles show
          ± member spread.
        </span>
      </div>

      <div className="foot">
        <span>
          <b>Sources:</b> ECMWF · ECMWF EPS · GFS · GEFS · NBM · NWS (official, reference)
        </span>
        <span>
          <b>Point:</b> {board.location.id.toUpperCase()} {board.location.latitude.toFixed(2)}
          °N, {Math.abs(board.location.longitude).toFixed(2)}°W
        </span>
        <span>
          <b>Cadence:</b> pulled daily at 2:00 PM ET
        </span>
      </div>
    </div>
  );
}
