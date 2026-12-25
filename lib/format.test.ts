import { describe, expect, it } from "vitest";
import { tempHue } from "./format";

describe("temperature shading", () => {
  it("gets steadily warmer from winter through summer", () => {
    const hues = Array.from({ length: 30 }, (_, i) => tempHue(10 + i * 3)!);
    for (let i = 1; i < hues.length; i++) expect(hues[i]).toBeLessThan(hues[i - 1]);
  });

  it("separates winter highs, keeps the summer colors, and clamps extremes", () => {
    expect(tempHue(43)! - tempHue(55)!).toBeGreaterThan(30);
    expect(tempHue(83)).toBe(42);
    expect(tempHue(-10)).toBe(255);
    expect(tempHue(110)).toBe(7);
  });

  it("gives days without a forecast no color", () => {
    expect(tempHue(null)).toBeNull();
    expect(tempHue(undefined)).toBeNull();
  });
});
