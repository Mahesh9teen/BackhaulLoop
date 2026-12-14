import { haversineMeters, offsetKm } from "./geo";
import type { LngLat } from "./types";

/** Public, anonymised district labels. Mirrored by the `zones` seed in migrations/. */
export const ZONES: ReadonlyArray<{ label: string; center: LngLat }> = [
  { label: "Zone A", center: offsetKm(1.5, 2) },
  { label: "Zone B", center: offsetKm(2.5, 4.5) },
  { label: "Zone C", center: offsetKm(4.5, 1.5) },
  { label: "Zone D", center: offsetKm(4.5, 4.5) },
  { label: "Zone E", center: offsetKm(7, 2.5) },
  { label: "Zone F", center: offsetKm(7, 5.5) },
];

export function zoneFor(point: LngLat): string {
  let best = ZONES[0];
  let bestDistance = Infinity;
  for (const zone of ZONES) {
    const d = haversineMeters(point, zone.center);
    if (d < bestDistance) {
      best = zone;
      bestDistance = d;
    }
  }
  return best.label;
}
