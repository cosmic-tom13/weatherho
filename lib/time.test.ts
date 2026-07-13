import { describe, it, expect } from "vitest";
import { etParts, isPullHourET, etRunDate } from "./time";

describe("Eastern-Time DST handling", () => {
  it("maps 18:00 UTC to 14:00 ET in summer (EDT)", () => {
    const summer = new Date("2026-07-15T18:00:00Z");
    expect(etParts(summer).hour).toBe(14);
    expect(isPullHourET(summer)).toBe(true);
  });

  it("maps 19:00 UTC to 14:00 ET in winter (EST)", () => {
    const winter = new Date("2026-01-15T19:00:00Z");
    expect(etParts(winter).hour).toBe(14);
    expect(isPullHourET(winter)).toBe(true);
  });

  it("does NOT fire at the wrong UTC hour for the season", () => {
    // 19:00 UTC in summer is 15:00 ET, not the pull hour.
    expect(isPullHourET(new Date("2026-07-15T19:00:00Z"))).toBe(false);
    // 18:00 UTC in winter is 13:00 ET, not the pull hour.
    expect(isPullHourET(new Date("2026-01-15T18:00:00Z"))).toBe(false);
  });

  it("derives the ET run date across the UTC midnight boundary", () => {
    // 03:00 UTC = 22:00 (prev day) ET in winter.
    expect(etRunDate(new Date("2026-01-16T03:00:00Z"))).toBe("2026-01-15");
  });
});
