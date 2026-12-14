import type { LngLat } from "./types";

const EARTH_RADIUS_M = 6371008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMeters(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Local flat projection (meters) centred on `origin`; accurate at neighbourhood scale. */
function toLocalXY(p: LngLat, origin: LngLat): [number, number] {
  const x = toRad(p[0] - origin[0]) * Math.cos(toRad(origin[1])) * EARTH_RADIUS_M;
  const y = toRad(p[1] - origin[1]) * EARTH_RADIUS_M;
  return [x, y];
}

export function routeLengthMeters(route: readonly LngLat[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += haversineMeters(route[i - 1], route[i]);
  return total;
}

export interface RouteLocation {
  /** Shortest distance from the point to the route (ST_Distance to the corridor). */
  distanceM: number;
  /** Position of the closest point along the route, 0..1 (ST_LineLocatePoint). */
  fraction: number;
}

export function locateOnRoute(route: readonly LngLat[], point: LngLat): RouteLocation {
  if (route.length < 2) throw new Error("A route needs at least two points");
  const xy = route.map((p) => toLocalXY(p, point));
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < xy.length; i++) {
    const len = Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    segLengths.push(len);
    total += len;
  }
  if (total === 0) throw new Error("A route cannot have zero length");

  let best = { distanceM: Infinity, alongM: 0 };
  let walked = 0;
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1];
    const [bx, by] = xy[i];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
    const distanceM = Math.hypot(ax + t * dx, ay + t * dy);
    if (distanceM < best.distanceM) {
      best = { distanceM, alongM: walked + t * segLengths[i - 1] };
    }
    walked += segLengths[i - 1];
  }
  return { distanceM: best.distanceM, fraction: best.alongM / total };
}

/** Fixed demo origin so scenario coordinates can be written as km offsets. */
export const DEMO_ORIGIN: LngLat = [-122.7, 45.49];

export function offsetKm(eastKm: number, northKm: number, origin: LngLat = DEMO_ORIGIN): LngLat {
  const lat = origin[1] + (((northKm * 1000) / EARTH_RADIUS_M) * 180) / Math.PI;
  const lng =
    origin[0] +
    (((eastKm * 1000) / (EARTH_RADIUS_M * Math.cos(toRad(origin[1])))) * 180) / Math.PI;
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

/** Inverse of offsetKm; used by the map to turn clicks into coordinates. */
export function toOffsetKm(point: LngLat, origin: LngLat = DEMO_ORIGIN): [number, number] {
  const [x, y] = toLocalXY(point, origin);
  return [x / 1000, y / 1000];
}
