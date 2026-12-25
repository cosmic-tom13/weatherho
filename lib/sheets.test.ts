import { describe, it, expect } from "vitest";
import { boardToRows, tabNameFor } from "./sheets";
import type { ModelBoard } from "./types";

const board: ModelBoard = {
  location: { id: "krdu", label: "KRDU", latitude: 35.8776, longitude: -78.7875 },
  generatedAt: "2026-07-14T18:00:00Z", // 2 PM EDT
  dates: ["2026-07-14", "2026-07-15"],
  rows: [
    { modelId: "ecmwf", retrievedAt: "x", days: [
      { date: "2026-07-14", highF: 86.4, lowF: 69.7 },
      { date: "2026-07-15", highF: 92.2, lowF: 68.3 },
    ] },
    { modelId: "nws", retrievedAt: "x", days: [
      { date: "2026-07-14", highF: 87, lowF: 67 },
    ] },
  ],
  consensus: [
    { date: "2026-07-14", highF: 86.8, lowF: 68.9, highCount: 1, lowCount: 1 },
    { date: "2026-07-15", highF: 94.5, lowF: 68.2, highCount: 1, lowCount: 1 },
  ],
  spread: [
    { date: "2026-07-14", highRangeF: 4.4, lowRangeF: 1.9 },
    { date: "2026-07-15", highRangeF: 6.5, lowRangeF: 2.5 },
  ],
};

describe("sheets grid", () => {
  it("names the tab by the ET run date", () => {
    expect(tabNameFor(board)).toBe("2026-07-14");
  });

  it("builds low/high cells, two-line day headers, and a reference tag", () => {
    const rows = boardToRows(board);
    // header row is index 3 (after title, run line, blank)
    expect(rows[3][0]).toBe("Model");
    expect(rows[3][1]).toBe("Day 1\nTue, Jul 14");
    // ecmwf row: low / high, rounded
    const ecmwf = rows.find((r) => r[0] === "ECMWF")!;
    expect(ecmwf[1]).toBe("70 / 86");
    // nws is the reference row and only has day 1
    const nws = rows.find((r) => r[0] === "NWS (ref)")!;
    expect(nws[1]).toBe("67 / 87");
    expect(nws[2]).toBe(""); // no day 2 for NWS
    // a row's data-version note follows its label, shortened to fit column A
    for (const [note, label] of [
      ["downscaled 2.5 km", "GEFS (2.5 km)"],
      ["raw, not downscaled", "GEFS (raw)"],
    ]) {
      const noted = boardToRows({
        ...board,
        rows: [{ modelId: "gefs", retrievedAt: "x", days: [], note }],
      });
      expect(noted.map((r) => r[0])).toContain(label);
    }
    // run line pins 2:00 PM
    expect(rows[1][0]).toMatch(/^Run: \w{3} \d{1,2}, \d{4}, 2:00 PM ET$/);
  });
});
