import { describe, it, expect } from "vitest";
import { reduceNwsPeriods, type NwsPeriod } from "./nws";

describe("reduceNwsPeriods", () => {
  it("pairs day (high) and night (low) periods per local date", () => {
    const periods: NwsPeriod[] = [
      { startTime: "2026-07-13T06:00:00-04:00", isDaytime: true, temperature: 92 },
      { startTime: "2026-07-13T18:00:00-04:00", isDaytime: false, temperature: 71 },
      { startTime: "2026-07-14T06:00:00-04:00", isDaytime: true, temperature: 95 },
      { startTime: "2026-07-14T18:00:00-04:00", isDaytime: false, temperature: 73 },
    ];
    expect(reduceNwsPeriods(periods)).toEqual([
      { date: "2026-07-13", highF: 92, lowF: 71 },
      { date: "2026-07-14", highF: 95, lowF: 73 },
    ]);
  });

  it("handles a leading night period (no daytime high that date)", () => {
    // Forecast issued in the evening: first period is 'Tonight'.
    const periods: NwsPeriod[] = [
      { startTime: "2026-07-13T20:00:00-04:00", isDaytime: false, temperature: 70 },
      { startTime: "2026-07-14T06:00:00-04:00", isDaytime: true, temperature: 96 },
      { startTime: "2026-07-14T18:00:00-04:00", isDaytime: false, temperature: 72 },
    ];
    expect(reduceNwsPeriods(periods)).toEqual([
      { date: "2026-07-13", highF: null, lowF: 70 },
      { date: "2026-07-14", highF: 96, lowF: 72 },
    ]);
  });
});
