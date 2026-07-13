import type { GeoPoint } from "./types";

/**
 * Single point of interest for the RDU market.
 * Kept as a config object so additional points can be added later without
 * reworking the pipeline.
 */
export const KRDU: GeoPoint = {
  id: "krdu",
  label: "KRDU — Raleigh-Durham Intl",
  latitude: 35.8776,
  longitude: -78.7875,
};

export const TIMEZONE = "America/New_York";
