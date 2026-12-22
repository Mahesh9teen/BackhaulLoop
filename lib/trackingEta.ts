export interface GeoPoint { latitude: number; longitude: number }

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;

export const DEFAULT_SPEED_KPH = 30;
/** Roads are longer than the straight line between two points; this allowance keeps the ETA from being optimistic. */
export const ROAD_FACTOR = 1.3;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from one point to another, 0 = north, clockwise. */
export function bearingDeg(from: GeoPoint, to: GeoPoint): number {
  const dLon = rad(to.longitude - from.longitude);
  const y = Math.sin(dLon) * Math.cos(rad(to.latitude));
  const x = Math.cos(rad(from.latitude)) * Math.sin(rad(to.latitude)) - Math.sin(rad(from.latitude)) * Math.cos(rad(to.latitude)) * Math.cos(dLon);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

export interface Eta { straightKm: number; roadKm: number; minutes: number }

/** A planning estimate from straight-line distance, a road allowance and an average speed. It does not know about traffic. */
export function estimateEta(from: GeoPoint, to: GeoPoint, options: { speedKph?: number; roadFactor?: number } = {}): Eta {
  const speed = Math.max(5, options.speedKph ?? DEFAULT_SPEED_KPH);
  const straightKm = haversineKm(from, to);
  const roadKm = straightKm * (options.roadFactor ?? ROAD_FACTOR);
  return { straightKm, roadKm, minutes: (roadKm / speed) * 60 };
}

export function formatEta(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return "unknown";
  if (minutes < 1) return "less than a minute";
  const total = Math.round(minutes);
  if (total < 60) return `about ${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `about ${h} h` : `about ${h} h ${m} min`;
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km < 0) return "unknown";
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(1)} km`;
}

/** How far along the pickup-to-drop-off line the driver is, 0 to 1, using a local flat projection (fine at delivery distances). */
export function routeProgress(driver: GeoPoint, from: GeoPoint, to: GeoPoint): number {
  const kmPerLon = Math.cos(rad(from.latitude)) * 111.32;
  const project = (p: GeoPoint) => ({ x: (p.longitude - from.longitude) * kmPerLon, y: (p.latitude - from.latitude) * 110.574 });
  const end = project(to);
  const here = project(driver);
  const lengthSq = end.x ** 2 + end.y ** 2;
  if (lengthSq === 0) return 0;
  return Math.min(1, Math.max(0, (here.x * end.x + here.y * end.y) / lengthSq));
}

export type ArrivalLevel = "far" | "soon" | "arriving" | "arrived";

export function arrivalLevel(eta: Eta): ArrivalLevel {
  if (eta.straightKm <= 0.1) return "arrived";
  if (eta.roadKm <= 0.5 || eta.minutes <= 3) return "arriving";
  if (eta.roadKm <= 2 || eta.minutes <= 10) return "soon";
  return "far";
}

export const ARRIVAL_COPY: Record<ArrivalLevel, string | null> = {
  far: null,
  soon: "Your driver is getting close.",
  arriving: "Your driver is arriving now.",
  arrived: "Your driver is at the drop-off.",
};

const LEVEL_ORDER: readonly ArrivalLevel[] = ["far", "soon", "arriving", "arrived"];
/** True only when the level moves closer, so an alert fires once per approach and never on a GPS wobble. */
export const levelIncreased = (previous: ArrivalLevel, next: ArrivalLevel) => LEVEL_ORDER.indexOf(next) > LEVEL_ORDER.indexOf(previous);

/** Keeps a short in-memory trail of positions the viewer has already received; points that barely moved are skipped. */
export function appendTrail<T extends GeoPoint>(trail: readonly T[], point: T, options: { max?: number; minMoveKm?: number } = {}): T[] {
  const { max = 20, minMoveKm = 0.01 } = options;
  const last = trail[trail.length - 1];
  if (last && haversineKm(last, point) < minMoveKm) return trail as T[];
  return [...trail, point].slice(-max);
}
