import { describe, it, expect } from "vitest";
import { reduceNwsPeriods, type NwsPeriod } from "./nws";

describe("reduceNwsPeriods", () => {
  it("assigns each overnight low to the NEXT morning (not its start date)", () => {
    // NWS: 'Tonight' (Jul 13 evening) bottoms out at dawn Jul 14, so it is
    // Jul 14's morning low — NOT Jul 13's.
    const periods: NwsPeriod[] = [
      { startTime: "2026-07-13T06:00:00-04:00", isDaytime: true, temperature: 92 },
      { startTime: "2026-07-13T18:00:00-04:00", isDaytime: false, temperature: 71 },
      { startTime: "2026-07-14T06:00:00-04:00", isDaytime: true, temperature: 95 },
      { startTime: "2026-07-14T18:00:00-04:00", isDaytime: false, temperature: 73 },
    ];
    expect(reduceNwsPeriods(periods)).toEqual([
      { date: "2026-07-13", highF: 92, lowF: null }, // no prior night → no AM low
      { date: "2026-07-14", highF: 95, lowF: 71 }, // low = Jul 13 'Tonight'
      { date: "2026-07-15", highF: null, lowF: 73 }, // trailing overnight low
    ]);
  });

  it("pairs a day's high with the low from the previous night", () => {
    // Forecast issued in the evening: first period is 'Tonight' (Jul 13),
    // which is Jul 14's morning low.
    const periods: NwsPeriod[] = [
      { startTime: "2026-07-13T20:00:00-04:00", isDaytime: false, temperature: 70 },
      { startTime: "2026-07-14T06:00:00-04:00", isDaytime: true, temperature: 96 },
      { startTime: "2026-07-14T18:00:00-04:00", isDaytime: false, temperature: 72 },
    ];
    expect(reduceNwsPeriods(periods)).toEqual([
      { date: "2026-07-14", highF: 96, lowF: 70 }, // AM low from Jul 13 night
      { date: "2026-07-15", highF: null, lowF: 72 },
    ]);
  });
});
