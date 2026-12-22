import type { TrackingReport } from "./liveTracking";
import { estimateEta, type GeoPoint } from "./trackingEta";

/** Time allowed at the pickup stop for loading and checks. */
export const HANDLING_MINUTES = 5;

export interface DropoffEstimate {
  /** Minutes until the pickup; null once the goods are aboard. */
  toPickupMinutes: number | null;
  /** Minutes until the drop-off, including pickup handling when the goods are not yet aboard. */
  toDropoffMinutes: number;
  arriveAtMs: number;
}

/** Total time to drop: drive to the pickup, load, then drive to the drop-off. A planning estimate that ignores traffic. */
export function estimateDropoff(input: { driver: GeoPoint; pickup: GeoPoint; dropoff: GeoPoint; pickedUp: boolean; nowMs: number; handlingMinutes?: number }): DropoffEstimate {
  const { driver, pickup, dropoff, pickedUp, nowMs, handlingMinutes = HANDLING_MINUTES } = input;
  if (pickedUp) {
    const toDropoffMinutes = estimateEta(driver, dropoff).minutes;
    return { toPickupMinutes: null, toDropoffMinutes, arriveAtMs: nowMs + toDropoffMinutes * 60000 };
  }
  const toPickupMinutes = estimateEta(driver, pickup).minutes;
  const toDropoffMinutes = toPickupMinutes + handlingMinutes + estimateEta(pickup, dropoff).minutes;
  return { toPickupMinutes, toDropoffMinutes, arriveAtMs: nowMs + toDropoffMinutes * 60000 };
}

export type LiveState = "tracking" | "waiting_turn" | "not_sharing";

export interface LiveStatus {
  state: LiveState;
  headline: string;
  detail: string;
  estimate: DropoffEstimate | null;
}

/** What a shopkeeper or driver should be told about one active delivery right now. */
export function describeLive(report: TrackingReport, ctx: { role: "sender" | "driver"; pickedUp: boolean; nowMs: number }): LiveStatus | null {
  if (!report.active) return null;
  const { role, pickedUp, nowMs } = ctx;
  const p = report.position;
  if (p) {
    const estimate = estimateDropoff({
      driver: { latitude: p.latitude, longitude: p.longitude }, pickup: { latitude: p.pickup_latitude, longitude: p.pickup_longitude },
      dropoff: { latitude: p.dropoff_latitude, longitude: p.dropoff_longitude }, pickedUp, nowMs,
    });
    const who = role === "driver" ? "You are" : "Driver is";
    return { state: "tracking", headline: pickedUp ? `${who} on the way to the drop-off` : `${who} heading to the pickup`, detail: "", estimate };
  }
  if (report.driverSharing) {
    return role === "driver"
      ? { state: "waiting_turn", headline: "You are sharing your location", detail: "Senders see you only while their stop is next.", estimate: null }
      : { state: "waiting_turn", headline: "Driver is active", detail: "They are on another stop first. You will see them live as soon as yours is next.", estimate: null };
  }
  return role === "driver"
    ? { state: "not_sharing", headline: "You are not sharing your location", detail: "Start sharing so senders can follow you.", estimate: null }
    : { state: "not_sharing", headline: "Driver has not started sharing location", detail: "You will see them here as soon as they do.", estimate: null };
}
