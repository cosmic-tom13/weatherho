/**
 * Minimal GRIB2 reader for the one thing we need: a single 2 m temperature
 * field on a Lambert conformal grid with simple packing (what the NOMADS GRIB
 * filter returns for a subregion). Anything else is rejected, never guessed at.
 */
export interface TemperatureGrid {
  /** Model run time (ms since epoch). */
  runMs: number;
  forecastHour: number;
  nx: number;
  ny: number;
  /** Kelvin, row-major from the first grid point (+i, +j scan). */
  values: number[];
  /** Fractional grid indices of a lat/lon. */
  toGrid(lat: number, lon: number): { x: number; y: number };
}

const RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_229; // GRIB2 "shape of the earth" 6

function must(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(`GRIB2: ${what}`);
}

/** GRIB2 integers are sign-and-magnitude, not two's complement. */
const signed = (raw: number, bits: number) => {
  const sign = 2 ** (bits - 1);
  return raw >= sign ? sign - raw : raw;
};

export function decodeTemperatureGrid(bytes: Uint8Array): TemperatureGrid {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  must(bytes.length > 16 && v.getUint32(0) === 0x47524942, "not a GRIB file");
  must(v.getUint8(6) === 0 && v.getUint8(7) === 2, "unexpected discipline/edition");
  must(Number(v.getBigUint64(8)) === bytes.length, "truncated or multi-field file");

  // Section number -> byte offset of the section.
  const sec: Record<number, number> = {};
  for (let p = 16; p < bytes.length - 4; ) {
    const len = v.getUint32(p);
    must(len >= 5 && p + len <= bytes.length - 4, "bad section length");
    const n = v.getUint8(p + 4);
    must(!(n in sec), "more than one field");
    sec[n] = p;
    p += len;
  }
  for (const n of [1, 3, 4, 5, 6, 7]) must(n in sec, `section ${n} missing`);

  // `at(section, octet)` uses the 1-based octets of the GRIB2 tables.
  const at = (s: number, octet: number) => sec[s] + octet - 1;
  const deg = (octet: number) => signed(v.getUint32(at(3, octet)), 32) / 1e6;

  const runMs = Date.UTC(
    v.getUint16(at(1, 13)),
    v.getUint8(at(1, 15)) - 1,
    v.getUint8(at(1, 16)),
    v.getUint8(at(1, 17)),
  );

  must(v.getUint16(at(3, 13)) === 30, "grid is not Lambert conformal");
  must(v.getUint8(at(3, 15)) === 6, "unexpected earth shape");
  must(v.getUint8(at(3, 65)) === 64, "unexpected scan order");
  const nx = v.getUint32(at(3, 31));
  const ny = v.getUint32(at(3, 35));

  must(
    v.getUint8(at(4, 10)) === 0 && v.getUint8(at(4, 11)) === 0,
    "field is not temperature",
  );
  must(v.getUint8(at(4, 18)) === 1, "forecast time is not in hours");
  const forecastHour = v.getUint32(at(4, 19));

  must(v.getUint16(at(5, 10)) === 0, "field is not simple-packed");
  must(v.getUint8(at(6, 6)) === 255, "unexpected bitmap");
  const count = v.getUint32(at(5, 6));
  must(count === nx * ny, "grid size mismatch");
  const ref = v.getFloat32(at(5, 12));
  const binary = 2 ** signed(v.getUint16(at(5, 16)), 16);
  const decimal = 10 ** signed(v.getUint16(at(5, 18)), 16);
  const bits = v.getUint8(at(5, 20));
  must(v.getUint32(sec[7]) - 5 >= Math.ceil((count * bits) / 8), "data cut short");

  const data = at(7, 6);
  const values: number[] = [];
  for (let i = 0, bit = 0; i < count; i++) {
    let packed = 0;
    for (let b = 0; b < bits; b++, bit++) {
      packed = packed * 2 + ((bytes[data + (bit >> 3)] >> (7 - (bit & 7))) & 1);
    }
    values.push((ref + packed * binary) / decimal);
  }

  // Lambert conformal projection (spherical earth).
  const lat1 = deg(39);
  const lon1 = deg(43);
  const lonV = deg(52);
  const dx = v.getUint32(at(3, 56)) / 1000;
  const dy = v.getUint32(at(3, 60)) / 1000;
  const p1 = deg(66) * RAD;
  const p2 = deg(70) * RAD;
  const t = (phi: number) => Math.tan(Math.PI / 4 + phi / 2);
  const n =
    Math.abs(p1 - p2) < 1e-9
      ? Math.sin(p1)
      : Math.log(Math.cos(p1) / Math.cos(p2)) / Math.log(t(p2) / t(p1));
  const f = (Math.cos(p1) * t(p1) ** n) / n;
  const project = (lat: number, lon: number) => {
    const rho = (EARTH_RADIUS_M * f) / t(lat * RAD) ** n;
    const dLon = ((((lon - lonV + 180) % 360) + 360) % 360) - 180;
    const theta = n * dLon * RAD;
    return { x: rho * Math.sin(theta), y: -rho * Math.cos(theta) };
  };
  const origin = project(lat1, lon1);

  return {
    runMs,
    forecastHour,
    nx,
    ny,
    values,
    toGrid(lat, lon) {
      const p = project(lat, lon);
      return { x: (p.x - origin.x) / dx, y: (p.y - origin.y) / dy };
    },
  };
}

/** Bilinear interpolation of the four grid points around a location, in °F. */
export function temperatureAtF(g: TemperatureGrid, lat: number, lon: number): number {
  const { x, y } = g.toGrid(lat, lon);
  const i = Math.floor(x);
  const j = Math.floor(y);
  must(i >= 0 && j >= 0 && i + 1 < g.nx && j + 1 < g.ny, "location outside the grid");
  const at = (a: number, b: number) => g.values[b * g.nx + a];
  const fx = x - i;
  const fy = y - j;
  const kelvin =
    (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) +
    (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  const degF = (kelvin - 273.15) * 1.8 + 32;
  must(degF > -80 && degF < 140, "implausible temperature");
  return degF;
}
