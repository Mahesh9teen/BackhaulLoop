import { toOffsetKm } from "./geo";
import type { LngLat } from "./types";

export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  observed_at: string;
}
export interface DeliveryPosition extends LocationFix {
  recorded_at: string;
  expires_at: string;
  pickup_latitude: number;
  pickup_longitude: number;
  dropoff_latitude: number;
  dropoff_longitude: number;
}
export interface TrackingReport {
  active: boolean;
  position: DeliveryPosition | null;
  /** True while the driver has an unexpired sharing session, even if this viewer may not yet see the position. */
  driverSharing?: boolean;
}

function coordinates(latitude: unknown, longitude: unknown) {
  if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error("The device returned invalid GPS coordinates.");
  }
  return { latitude, longitude };
}
function accuracyMetres(accuracy: unknown) {
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10000) throw new Error("GPS accuracy must be between 0 and 10,000 metres.");
  return accuracy;
}
function timestamp(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new Error("Invalid location time returned by the backend.");
  return value;
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function parseTrackingReport(value: unknown): TrackingReport {
  if (!record(value) || typeof value.active !== "boolean" || (value.position !== null && !record(value.position))) {
    throw new Error("No valid location status returned.");
  }
  const sharing = value.driver_sharing === true ? { driverSharing: true } : {};
  if (value.position === null) return { active: value.active, position: null, ...sharing };
  if (!value.active) throw new Error("Inactive delivery cannot expose a location.");
  const p = value.position, driver = coordinates(p.latitude, p.longitude),
    pickup = coordinates(p.pickup_latitude, p.pickup_longitude), dropoff = coordinates(p.dropoff_latitude, p.dropoff_longitude);
  return { active: value.active, ...sharing, position: { ...driver, accuracy_m: accuracyMetres(p.accuracy_m),
    observed_at: timestamp(p.observed_at), recorded_at: timestamp(p.recorded_at), expires_at: timestamp(p.expires_at),
    pickup_latitude: pickup.latitude, pickup_longitude: pickup.longitude, dropoff_latitude: dropoff.latitude, dropoff_longitude: dropoff.longitude } };
}

export function locationFix(position: GeolocationPosition, now: number): LocationFix {
  const point = coordinates(position.coords.latitude, position.coords.longitude), accuracy = accuracyMetres(position.coords.accuracy);
  if (!Number.isFinite(position.timestamp) || position.timestamp < now - 60000 || position.timestamp > now + 30000) {
    throw new Error("GPS time is stale or invalid. Check the device clock and restart sharing.");
  }
  return { ...point, accuracy_m: accuracy, observed_at: new Date(position.timestamp).toISOString() };
}

export function trackingFreshness(position: Pick<DeliveryPosition, "observed_at" | "expires_at">, now: number): "live" | "stale" | "expired" {
  const observed = Date.parse(position.observed_at), expires = Date.parse(position.expires_at);
  if (!Number.isFinite(observed) || !Number.isFinite(expires)) throw new Error("Invalid location time returned by the backend.");
  if (now >= expires) return "expired";
  return now - observed >= 60000 ? "stale" : "live";
}

export function watchLocation(gps: Pick<Geolocation, "watchPosition" | "clearWatch">, publish: (fix: LocationFix) => Promise<void>,
  onError: (message: string) => void, now: () => number = Date.now): () => void {
  let active = true, pending = false, lastSent = -Infinity;
  let watchId: number | undefined = undefined;
  const stop = () => {
    if (!active) return;
    active = false;
    if (watchId !== undefined) gps.clearWatch(watchId);
  };
  const fail = (message: string) => { if (active) { stop(); onError(message); } };
  watchId = gps.watchPosition((position) => {
    if (!active) return;
    let fix: LocationFix;
    const time = now();
    try { fix = locationFix(position, time); }
    catch (err) { fail(err instanceof Error ? err.message : "Invalid GPS sample."); return; }
    if (pending || time - lastSent < 10000) return;
    pending = true; lastSent = time;
    void (async () => {
      try { await publish(fix); }
      catch (err) { fail(err instanceof Error ? err.message : "Location update failed."); }
      finally { pending = false; }
    })();
  }, (err) => {
    fail(err.code === 1 ? "Location permission denied. Allow GPS in your browser and restart sharing."
      : err.code === 2 ? "GPS is unavailable. Check location services and restart sharing."
        : "GPS timed out. Move to a better signal and restart sharing.");
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  if (!active) gps.clearWatch(watchId);
  return stop;
}

interface LocationSharingApi {
  start: () => Promise<string>;
  publish: (session: string, fix: LocationFix) => Promise<number>;
  stop: (session: string | null) => Promise<boolean>;
}

export function createLocationSharing(gps: Pick<Geolocation, "watchPosition" | "clearWatch">, api: LocationSharingApi,
  onChanged: (sharing: boolean) => void, onError: (message: string) => void, now: () => number = Date.now) {
  let generation = 0, session: string | null = null, stopWatch: (() => void) | null = null, expiresAt = 0;
  const clearDevice = () => { stopWatch?.(); stopWatch = null; onChanged(false); };
  const revoke = async (token: string | null) => {
    if (!await api.stop(token)) throw new Error("This tab stopped, but a newer sharing session is active. Use Stop sharing to revoke it.");
  };
  async function stop(force = false) {
    generation++; clearDevice();
    const token = session; session = null;
    if (token !== null || force) await revoke(force ? null : token);
  }
  async function start() {
    const current = ++generation;
    clearDevice();
    const previous = session; session = null;
    try {
      if (previous !== null) await revoke(previous);
      if (current !== generation) return;
      const token = await api.start();
      if (current !== generation) { await revoke(token); return; }
      session = token; expiresAt = now() + 300000;
      const cleanup = watchLocation(gps, async (fix) => {
        const deadline = await api.publish(token, fix);
        if (current === generation) expiresAt = deadline;
      }, (message) => {
        onError(message);
        void stop().catch((err: unknown) => onError(`Device GPS stopped; server revocation failed: ${err instanceof Error ? err.message : "unknown error"}. Retry Stop sharing; access expires within five minutes of the last update.`));
      }, now);
      if (current !== generation) { cleanup(); return; }
      stopWatch = cleanup; onChanged(true);
    } catch (err) {
      if (current === generation) await stop();
      throw err;
    }
  }
  async function expire() {
    if (session !== null && now() >= expiresAt) {
      onError("GPS sharing expired without fresh updates. Restart sharing when your device has a signal.");
      await stop();
    }
  }
  return { start, stop, expire };
}

export function trackingMapPoints(points: readonly [Readonly<LngLat>, Readonly<LngLat>, Readonly<LngLat>]): Array<[number, number]> {
  const origin = points[0];
  const local = points.map(([longitude, latitude]) => toOffsetKm([
    origin[0] + ((longitude - origin[0] + 540) % 360 - 180), latitude,
  ], origin));
  const xs = local.map(([x]) => x), ys = local.map(([, y]) => y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(352 / Math.max(1, maxX - minX), 192 / Math.max(1, maxY - minY));
  return local.map(([x, y]) => [200 + (x - (minX + maxX) / 2) * scale, 120 - (y - (minY + maxY) / 2) * scale]);
}
