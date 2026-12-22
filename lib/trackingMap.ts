import { toOffsetKm } from "./geo";
import type { LngLat } from "./types";

/** Fits any number of coordinates into the 400x240 tracking canvas, keeping the first point's neighbourhood scale. Same maths as trackingMapPoints. */
export function projectPoints(points: ReadonlyArray<Readonly<LngLat>>): Array<[number, number]> {
  if (points.length === 0) return [];
  const origin = points[0];
  const local = points.map(([longitude, latitude]) => toOffsetKm([origin[0] + ((longitude - origin[0] + 540) % 360 - 180), latitude], origin));
  const xs = local.map(([x]) => x), ys = local.map(([, y]) => y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(352 / Math.max(1, maxX - minX), 192 / Math.max(1, maxY - minY));
  return local.map(([x, y]) => [200 + (x - (minX + maxX) / 2) * scale, 120 - (y - (minY + maxY) / 2) * scale]);
}
