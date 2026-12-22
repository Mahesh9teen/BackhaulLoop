"use client";

import { useEffect, useRef, useState } from "react";
import { ARRIVAL_COPY, arrivalLevel, estimateEta, formatDistance, formatEta, levelIncreased, type ArrivalLevel, type GeoPoint } from "@/lib/trackingEta";

interface EtaPanelProps {
  driver: GeoPoint;
  destination: GeoPoint;
  /** Where the driver is heading, as a phrase: "the drop-off", "you", "the pickup". */
  towards: string;
  /** 0 to 1 along the route, when the pickup is known. */
  progress?: number | null;
  /** The planning estimate made when the loop was confirmed, shown beside the live one. */
  plannedAt?: string | null;
  stale?: boolean;
  /** Offer a browser alert when the driver gets close (recipient page only). */
  offerAlerts?: boolean;
  /** Total time to the drop-off when the next stop is the pickup, or just the arrival clock time once the goods are aboard. */
  dropoff?: { minutes: number; arriveAtMs: number; includesPickup: boolean };
}

function alertUser(message: string) {
  try { navigator.vibrate?.(200); } catch { /* vibration is optional */ }
  if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState === "hidden") {
    new Notification("BackhaulLoop", { body: message, tag: "bhl-arrival" });
  }
}

/** Live ETA, distance, route progress and an arrival message. It is an estimate from straight-line distance, not live traffic. */
export function EtaPanel({ driver, destination, towards, progress = null, plannedAt = null, stale = false, offerAlerts = false, dropoff }: EtaPanelProps) {
  const eta = estimateEta(driver, destination);
  const level = arrivalLevel(eta);
  const [alerts, setAlerts] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const previous = useRef<ArrivalLevel>("far");

  useEffect(() => {
    const message = ARRIVAL_COPY[level];
    if (alerts && message && levelIncreased(previous.current, level)) alertUser(message);
    previous.current = level;
  }, [level, alerts]);

  async function toggleAlerts() {
    if (alerts) { setAlerts(false); return; }
    if (typeof Notification === "undefined") return;
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setBlocked(permission === "denied");
    setAlerts(permission === "granted");
  }

  const arrived = level === "arrived";
  return <div className="stack" style={{ gap: 8 }} data-testid="eta-panel">
    <p role="status" style={{ margin: 0 }}>
      <strong>{arrived ? `At ${towards}` : `${formatEta(eta.minutes)} away`}</strong>
      {!arrived && <span className="muted"> · {formatDistance(eta.roadKm)} from {towards}</span>}
    </p>
    {ARRIVAL_COPY[level] && <p className="small" role="status" style={{ margin: 0 }}>{ARRIVAL_COPY[level]}</p>}
    {dropoff && <p style={{ margin: 0 }} data-testid="dropoff-eta">
      {dropoff.includesPickup ? <>Drop-off in <strong>{formatEta(dropoff.minutes)}</strong></> : <>Arrives at the drop-off</>}
      <span className="muted"> · around {new Date(dropoff.arriveAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
    </p>}
    {progress !== null && <div className="progress" role="progressbar" aria-label="Route progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
    {plannedAt && <p className="small muted" style={{ margin: 0 }}>Planned arrival {new Date(plannedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>}
    <p className="small muted" style={{ margin: 0 }}>{stale ? "Last known position. " : ""}Estimated from straight-line distance and an average of 30 km/h, not live traffic.</p>
    {offerAlerts && typeof Notification !== "undefined" && <div>
      <button type="button" className="btn small" aria-pressed={alerts} onClick={() => void toggleAlerts()}>{alerts ? "Alerts on, tap to turn off" : "Alert me when the driver is close"}</button>
      {alerts && <p className="small muted" style={{ margin: "6px 0 0" }}>You will be alerted while this page stays open, even if you switch tabs. Closing it stops alerts.</p>}
      {blocked && <p className="small muted" style={{ margin: "6px 0 0" }}>Notifications are blocked in your browser settings.</p>}
    </div>}
  </div>;
}
