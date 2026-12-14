import type { CargoProfile, LngLat } from "./types";

/** EWKT understood by PostgREST/PostGIS `geography` columns. */
export const pointWkt = ([lng, lat]: LngLat) => `SRID=4326;POINT(${lng} ${lat})`;

export const lineWkt = (route: readonly LngLat[]) =>
  `SRID=4326;LINESTRING(${route.map(([lng, lat]) => `${lng} ${lat}`).join(", ")})`;

/** pgvector text literal, e.g. "[0.5,1,0,...]". */
export function vectorLiteral(profile: CargoProfile): string {
  if (profile.length !== 8 || profile.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) {
    throw new Error("A cargo profile needs 8 numbers between 0 and 1");
  }
  return `[${profile.join(",")}]`;
}

/** Parses PostGIS GeoJSON-ish / WKT points returned by the data API into [lng, lat]. */
export function parsePoint(value: unknown): LngLat | null {
  if (typeof value === "string") {
    const m = /POINT\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i.exec(value);
    return m ? [Number(m[1]), Number(m[2])] : null;
  }
  if (value && typeof value === "object" && "coordinates" in value) {
    const c = (value as { coordinates: unknown }).coordinates;
    if (Array.isArray(c) && c.length >= 2 && c.every((n) => typeof n === "number")) {
      return [c[0] as number, c[1] as number];
    }
  }
  return null;
}
