import { describe, it, expect } from "vitest";
import { assembleBoard, dailyFromRaw, dropEarliestDate } from "./board";
import type { ModelForecast, GeoPoint } from "./types";

const LOC: GeoPoint = { id: "krdu", label: "KRDU", latitude: 35.8776, longitude: -78.7875 };

describe("dailyFromRaw", () => {
  it("maps a forecast daily block and rounds to 1 decimal", () => {
    const days = dailyFromRaw({
      time: ["2026-01-01", "2026-01-02"],
      temperature_2m_max: [80.44, 82.06],
      temperature_2m_min: [60.11, 61.99],
    });
    expect(days).toEqual([
      { date: "2026-01-01", highF: 80.4, lowF: 60.1 },
      { date: "2026-01-02", highF: 82.1, lowF: 62 },
    ]);
  });
});

describe("dropEarliestDate", () => {
  it("removes the earliest (today) date from every row", () => {
    const rows: ModelForecast[] = [
      { modelId: "ecmwf", retrievedAt: "x", days: [
        { date: "2026-07-14", highF: 86, lowF: 70 },
        { date: "2026-07-15", highF: 92, lowF: 68 },
        { date: "2026-07-16", highF: 95, lowF: 72 },
      ] },
      // NWS is shorter and does not include the last day
      { modelId: "nws", retrievedAt: "x", days: [
        { date: "2026-07-14", highF: 87, lowF: 67 },
        { date: "2026-07-15", highF: 95, lowF: 72 },
      ] },
    ];
    const out = dropEarliestDate(rows);
    expect(out[0].days.map((d) => d.date)).toEqual(["2026-07-15", "2026-07-16"]);
    expect(out[1].days.map((d) => d.date)).toEqual(["2026-07-15"]);
  });

  it("is a no-op when there are no dates", () => {
    const rows: ModelForecast[] = [{ modelId: "ecmwf", retrievedAt: "x", days: [] }];
    expect(dropEarliestDate(rows)).toEqual(rows);
  });
});

describe("assembleBoard", () => {
  it("derives consensus (mean) and spread (range) across models", () => {
    const rows: ModelForecast[] = [
      {
        modelId: "ecmwf",
        retrievedAt: "2026-01-01T19:00:00Z",
        days: [{ date: "2026-01-01", highF: 80, lowF: 60 }],
      },
      {
        modelId: "gfs",
        retrievedAt: "2026-01-01T19:00:00Z",
        days: [{ date: "2026-01-01", highF: 90, lowF: 64 }],
      },
    ];

    const board = assembleBoard(LOC, rows, "2026-01-01T19:00:00Z");
    expect(board.dates).toEqual(["2026-01-01"]);
    expect(board.consensus[0]).toEqual({
      date: "2026-01-01",
      highF: 85,
      lowF: 62,
      highCount: 2,
      lowCount: 2,
    });
    expect(board.spread[0]).toEqual({
      date: "2026-01-01",
      highRangeF: 10,
      lowRangeF: 4,
    });
  });

  it("excludes non-consensus rows from mean/spread but keeps them as rows", () => {
    const rows: ModelForecast[] = [
      { modelId: "ecmwf", retrievedAt: "x", days: [{ date: "2026-01-01", highF: 80, lowF: 60 }] },
      { modelId: "gfs", retrievedAt: "x", days: [{ date: "2026-01-01", highF: 90, lowF: 64 }] },
      // reference row with an outlier that must NOT move consensus/spread
      { modelId: "nws", retrievedAt: "x", days: [{ date: "2026-01-01", highF: 120, lowF: 40 }] },
    ];
    const board = assembleBoard(LOC, rows, "x", new Set(["ecmwf", "gfs"]));
    expect(board.rows).toHaveLength(3); // nws still displayed
    expect(board.consensus[0]).toEqual({
      date: "2026-01-01",
      highF: 85, // mean of 80,90 — not 96.7
      lowF: 62,
      highCount: 2,
      lowCount: 2,
    });
    expect(board.spread[0].highRangeF).toBe(10); // 90-80, not 120-80
  });

  it("handles missing days without counting nulls", () => {
    const rows: ModelForecast[] = [
      {
        modelId: "ecmwf",
        retrievedAt: "x",
        days: [
          { date: "2026-01-01", highF: 80, lowF: 60 },
          { date: "2026-01-02", highF: null, lowF: null },
        ],
      },
      {
        modelId: "gfs",
        retrievedAt: "x",
        days: [{ date: "2026-01-01", highF: 84, lowF: 62 }],
      },
    ];
    const board = assembleBoard(LOC, rows, "x");
    expect(board.dates).toEqual(["2026-01-01", "2026-01-02"]);
    // Day 2 only has a null high from ecmwf and no gfs entry -> count 0.
    expect(board.consensus[1]).toEqual({
      date: "2026-01-02",
      highF: null,
      lowF: null,
      highCount: 0,
      lowCount: 0,
    });
  });
});
