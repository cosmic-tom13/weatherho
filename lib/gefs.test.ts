import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// unstable_cache only works inside a Next server.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { decodeTemperatureGrid, temperatureAtF } from "./grib2";
import { fetchGefsDownscaled, hoursFor } from "./gefs";
import { KRDU } from "./location";
import { MODELS } from "./models";
import { fetchModelForecast } from "./pipeline";

// Real NOMADS subset: 2026-12-25 06Z, F030, around KRDU.
const GRIB = readFileSync(path.join(process.cwd(), "fixtures/gefs_ndgd_f030.grib2"));
const NOW = new Date("2026-12-25T19:00:00Z"); // 2 PM EST

/** The fixture re-stamped as another run and forecast hour. */
function stamped(url: string): Uint8Array {
  const u = new URL(url);
  const [, ymd, hh] = u.searchParams.get("dir")!.match(/gefs\.(\d{8})\/(\d{2})/)!;
  const hour = Number(u.searchParams.get("file")!.match(/\.f(\d{3})\./)![1]);
  const bytes = new Uint8Array(GRIB);
  const v = new DataView(bytes.buffer);
  for (let p = 16; p < bytes.length - 4; p += v.getUint32(p)) {
    if (bytes[p + 4] === 1) {
      v.setUint16(p + 12, Number(ymd.slice(0, 4)));
      bytes.set([+ymd.slice(4, 6), +ymd.slice(6, 8), +hh], p + 14);
    }
    if (bytes[p + 4] === 4) v.setUint32(p + 18, hour);
  }
  return bytes;
}
const ok = (url: string) => new Response(stamped(url) as BodyInit);
const isNomads = (url: string) => url.includes("nomads");

const rawGefs = () => {
  const time = Array.from({ length: 48 }, (_, i) =>
    `2026-12-${25 + Math.floor(i / 24)}T${String(i % 24).padStart(2, "0")}:00`,
  );
  const temps = time.map((_, i) => 40 + (i % 24) / 2);
  return Response.json({
    hourly: { time, temperature_2m: temps, temperature_2m_member01: temps },
  });
};

let calls: string[];
function mockFetch(handler: (url: string, n: number) => Response | Promise<Response>) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string) => {
    calls.push(String(input));
    return handler(String(input), calls.length);
  });
}
const runsAsked = () =>
  [...new Set(calls.filter(isNomads).map((u) => decodeURIComponent(u).match(/gefs\.(\d{8}\/\d{2})/)![1]))];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  // Skip the pauses between retries.
  vi.stubGlobal("setTimeout", (fn: () => void) => setImmediate(fn));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GRIB2 decoding", () => {
  const grid = decodeTemperatureGrid(new Uint8Array(GRIB));

  it("matches ecCodes on the grid and the values around KRDU", () => {
    expect([grid.nx, grid.ny, grid.forecastHour]).toEqual([24, 25, 30]);
    expect(new Date(grid.runMs).toISOString()).toBe("2026-12-25T06:00:00.000Z");
    expect(grid.values[0]).toBeCloseTo(271.47, 2);
    // ecCodes' four nearest points: 272.15, 272.03, 272.14, 271.93 K
    const { x, y } = grid.toGrid(KRDU.latitude, KRDU.longitude);
    const around = [0, 1].flatMap((j) =>
      [0, 1].map((i) => grid.values[(Math.floor(y) + j) * grid.nx + Math.floor(x) + i]),
    );
    expect(around.map((k) => k.toFixed(2)).sort()).toEqual(["271.93", "272.03", "272.14", "272.15"]);
    expect(temperatureAtF(grid, KRDU.latitude, KRDU.longitude)).toBeCloseTo(30.1, 0);
  });

  it("rejects error pages and truncated files", () => {
    expect(() => decodeTemperatureGrid(new TextEncoder().encode("<html>down for maintenance</html>"))).toThrow("not a GRIB");
    expect(() => decodeTemperatureGrid(new Uint8Array(GRIB.subarray(0, 500)))).toThrow("truncated");
  });
});

describe("downscaled GEFS", () => {
  it("maps forecast hours onto ET calendar days", () => {
    // 06Z run: Dec 26 ET is 05Z Dec 26 through 04Z Dec 27.
    expect(hoursFor(Date.parse("2026-12-25T06:00:00Z"), ["2026-12-26"])).toEqual([24, 27, 30, 33, 36, 39, 42, 45]);
  });

  it("covers tomorrow through day 10, under the NOMADS rate limit", async () => {
    mockFetch(ok);
    const { run, days } = await fetchGefsDownscaled(KRDU, NOW);
    expect(run).toBe("2026-12-25T12:00:00.000Z");
    expect(days.map((d) => d.date).slice(0, 2)).toEqual(["2026-12-25", "2026-12-26"]);
    expect(days).toHaveLength(11);
    expect(days.at(-1)!.date).toBe("2027-01-04");
    expect(days.slice(1).every((d) => d.highF !== null && d.lowF !== null)).toBe(true);
    expect(calls.length).toBeLessThan(80);
  });

  it("backup 1: retries a brief error", async () => {
    mockFetch((url, n) => (n === 1 || n === 5 ? new Response("busy", { status: 503 }) : ok(url)));
    expect((await fetchGefsDownscaled(KRDU, NOW)).run).toBe("2026-12-25T12:00:00.000Z");
  });

  it("backup 2: uses the previous run when the newest is missing or partial", async () => {
    mockFetch((url) =>
      decodeURIComponent(url).includes("20261225/12") && url.includes(".f060.")
        ? new Response("not present", { status: 404 })
        : ok(url),
    );
    expect((await fetchGefsDownscaled(KRDU, NOW)).run).toBe("2026-12-25T06:00:00.000Z");
    expect(runsAsked()).toEqual(["20261225/12", "20261225/06"]);
  });
});

describe("GEFS row", () => {
  const gefs = MODELS.find((m) => m.id === "gefs")!;

  it("is labeled downscaled in normal operation", async () => {
    mockFetch(ok);
    const row = await fetchModelForecast(gefs, KRDU);
    expect(row.note).toBe("downscaled 2.5 km");
    expect(row.days[1].highSpreadF).toBeUndefined();
  });

  it.each([
    ["unreachable", () => { throw new TypeError("fetch failed"); }],
    ["serving an error page", () => new Response("<html>maintenance</html>")],
    ["missing every run", () => new Response("", { status: 404 })],
  ])("backup 3: shows raw GEFS, labeled raw, when NOMADS is %s", async (_, down) => {
    mockFetch((url) => (isNomads(url) ? down() : rawGefs()));
    const row = await fetchModelForecast(gefs, KRDU);
    expect(row.note).toBe("raw, not downscaled");
    expect(row.days[0]).toMatchObject({ date: "2026-12-25", highF: 51.5, lowF: 40 });
  });

  it("fails only when both sources are down", async () => {
    mockFetch(() => { throw new TypeError("fetch failed"); });
    await expect(fetchModelForecast(gefs, KRDU)).rejects.toThrow("fetch failed");
  });
});
