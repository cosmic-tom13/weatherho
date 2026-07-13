import { describe, it, expect } from "vitest";
import { reduceEnsemble } from "./ensemble";
import type { RawEnsembleHourly } from "./openMeteo";

describe("reduceEnsemble", () => {
  it("computes per-day member mean high/low and member range spread", () => {
    const raw: RawEnsembleHourly = {
      time: [
        "2026-01-01T00:00",
        "2026-01-01T06:00",
        "2026-01-02T00:00",
        "2026-01-02T06:00",
      ],
      members: {
        temperature_2m: [10, 20, 30, 40],
        temperature_2m_member01: [12, 30, 32, 50],
      },
    };

    const days = reduceEnsemble(raw);
    expect(days).toHaveLength(2);

    // Day 1: member highs [20,30] -> mean 25, range 10; lows [10,12] -> mean 11, range 2
    expect(days[0]).toEqual({
      date: "2026-01-01",
      highF: 25,
      lowF: 11,
      highSpreadF: 10,
      lowSpreadF: 2,
    });

    // Day 2: member highs [40,50] -> mean 45, range 10; lows [30,32] -> mean 31, range 2
    expect(days[1]).toEqual({
      date: "2026-01-02",
      highF: 45,
      lowF: 31,
      highSpreadF: 10,
      lowSpreadF: 2,
    });
  });

  it("ignores null hours and skips empty members", () => {
    const raw: RawEnsembleHourly = {
      time: ["2026-01-01T00:00", "2026-01-01T06:00"],
      members: {
        temperature_2m: [null, 50],
        temperature_2m_member01: [null, null],
      },
    };
    const days = reduceEnsemble(raw);
    // Only the control member contributes (single value 50).
    expect(days[0].highF).toBe(50);
    expect(days[0].lowF).toBe(50);
    expect(days[0].highSpreadF).toBe(0);
  });
});
