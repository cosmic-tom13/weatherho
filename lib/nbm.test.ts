import { describe, it, expect } from "vitest";
import { clampWindow, extractStation, mergeDays, parseBulletin } from "./nbm";

// Excerpts of real KRDU bulletins, 12/25/2026 13Z.
const NBE = `
 KRDU    NBM  NBE GUIDANCE    12/25/2026  1300 UTC
 FHR    23| 35  47| 59  71| 83  95|107 119|131 143|155 167|179 191       
 TXN    24| 50  29| 48  33| 52  26| 49  26| 49  25| 50  27| 51  30  31 52
`;
const NBX = `
 KRDU    NBM  NBX GUIDANCE    12/25/2026  1300 UTC
 FHR 203 215|227 239|251 263|275 287|299 311|323 335|347 359|371          
 TXN  51  27| 50  30| 54  36|       |       |       |       |   
`;

describe("NBM bulletins", () => {
  it("reads 12Z values as that morning's low and 00Z as the prior day's high", () => {
    const days = mergeDays(parseBulletin(NBE), parseBulletin(NBX));
    expect(days.map((d) => [d.date.slice(5), d.lowF, d.highF])).toEqual([
      ["12-26", 24, 50],
      ["12-27", 29, 48],
      ["12-28", 33, 52],
      ["12-29", 26, 49],
      ["12-30", 26, 49],
      ["12-31", 25, 50],
      ["01-01", 27, 51],
      ["01-02", 30, 51],
      ["01-03", 27, 50],
      ["01-04", 30, 54],
      ["01-05", 36, null],
    ]);
  });

  it("drops the extra trailing day so the board stays at 10 columns", () => {
    const days = mergeDays(parseBulletin(NBE), parseBulletin(NBX));
    const kept = clampWindow(days, "2026-12-25");
    expect(kept).toHaveLength(10);
    expect(kept.at(-1)!.date).toBe("2027-01-04");
  });

  it("handles negative and three-digit temperatures", () => {
    const block = [
      " KRDU    NBM  NBE GUIDANCE     7/13/2026  0700 UTC",
      " FHR    17  29| 41",
      " TXN   101  -5|100",
    ].join("\n");
    expect(parseBulletin(block)).toEqual([
      { date: "2026-07-13", highF: 101, lowF: null },
      { date: "2026-07-14", highF: 100, lowF: -5 },
    ]);
  });

  it("fills gaps from later lists without overwriting", () => {
    expect(
      mergeDays(
        [{ date: "2026-12-26", highF: 50, lowF: null }],
        [{ date: "2026-12-26", highF: 40, lowF: 24 }],
      ),
    ).toEqual([{ date: "2026-12-26", highF: 50, lowF: 24 }]);
  });

  it("extracts one station and rejects a block cut off by the slice", () => {
    const other = NBE.replace("KRDU", "KRDM");
    expect(extractStation(`${other}\n${NBE}\n`, "KRDU")).toBe(NBE.trim().replace(/^/, " "));
    expect(extractStation(NBE.trimEnd(), "KRDU")).toBeNull();
  });
});
