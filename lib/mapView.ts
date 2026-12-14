import { offsetKm, toOffsetKm } from "./geo";
import type { LngLat } from "./types";

/** The map is a 10 km x 7.5 km window in kilometre space; SVG y grows downward, so north is flipped. */
export const MAP = { width: 10, height: 7.5 } as const;

export function project(point: LngLat): [number, number] {
  const [east, north] = toOffsetKm(point);
  return [round(east), round(MAP.height - north)];
}

/** Inverse of project(); turns a click in map space into a coordinate, clamped to the window. */
export function unproject(x: number, y: number): LngLat {
  const east = Math.min(MAP.width, Math.max(0, x));
  const north = Math.min(MAP.height, Math.max(0, MAP.height - y));
  return offsetKm(east, north);
}

export function pathFor(route: readonly LngLat[]): string {
  return route.map((p, i) => `${i === 0 ? "M" : "L"}${project(p).join(" ")}`).join(" ");
}

const round = (n: number) => Math.round(n * 1000) / 1000;
