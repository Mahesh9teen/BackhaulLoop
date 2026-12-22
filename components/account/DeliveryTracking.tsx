"use client";

import { useEffect, useRef, useState } from "react";
import { backend } from "@/lib/backend";
import { createLocationSharing, parseTrackingReport, trackingFreshness, type DeliveryPosition, type TrackingReport } from "@/lib/liveTracking";
import { appendTrail, estimateEta, formatDistance, formatEta, routeProgress, type GeoPoint } from "@/lib/trackingEta";
import { estimateDropoff } from "@/lib/liveStatus";
import { Button } from "@/components/ui/Button";
import { EtaPanel } from "@/components/track/EtaPanel";
import { LiveMap } from "@/components/track/LiveMap";
import { errMessage } from "./errors";

const point = (latitude: number, longitude: number): GeoPoint => ({ latitude, longitude });

export function DeliveryLocationMap({ position, trail = [], towardsPickup = false }: { position: DeliveryPosition; trail?: readonly GeoPoint[]; towardsPickup?: boolean }) {
  const driver = point(position.latitude, position.longitude);
  const pickup = point(position.pickup_latitude, position.pickup_longitude);
  const dropoff = point(position.dropoff_latitude, position.dropoff_longitude);
  const eta = estimateEta(driver, towardsPickup ? pickup : dropoff);
  return <LiveMap ariaLabel="Driver GPS position relative to pickup and drop-off" driver={driver} pickup={pickup} dropoff={dropoff} trail={trail}
    driverLabel="Driver" destinationLabel="Drop-off" chip={`${formatEta(eta.minutes)} · ${formatDistance(eta.roadKm)} to ${towardsPickup ? "pickup" : "drop-off"}`}
    caption="Approximate coordinate overview. Straight lines are not roads or navigation; no external map service receives these positions." />;
}

export function DeliveryTracking({ id, driver, pickedUp = false }: { id: string; driver: boolean; pickedUp?: boolean }) {
  const [consent, setConsent] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<TrackingReport | null>(null);
  const [trail, setTrail] = useState<GeoPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const controller = useRef<ReturnType<typeof createLocationSharing> | null>(null);

  useEffect(() => {
    let mounted = true, reading = false;
    const fail = (message: string) => { if (mounted) setError(message); };
    const device = driver && navigator.geolocation ? createLocationSharing(navigator.geolocation, {
      start: async () => {
        const result = await backend().rpc("start_delivery_tracking", { p_request_id: id });
        if (result.error) throw new Error(errMessage(result.error));
        if (typeof result.data !== "string") throw new Error("No location sharing session returned.");
        return result.data;
      },
      publish: async (session, fix) => {
        const result = await backend().rpc("publish_delivery_location", { p_request_id: id, p_session_id: session,
          p_latitude: fix.latitude, p_longitude: fix.longitude, p_accuracy_m: fix.accuracy_m, p_observed_at: fix.observed_at });
        if (result.error) throw new Error(errMessage(result.error));
        const deadline = typeof result.data === "string" ? Date.parse(result.data) : NaN;
        if (!Number.isFinite(deadline)) throw new Error("No location expiry returned.");
        void refresh();
        return deadline;
      },
      stop: async (session) => {
        const result = await backend().rpc("stop_delivery_tracking", { p_request_id: id, p_session_id: session });
        if (result.error) throw new Error(errMessage(result.error));
        if (typeof result.data !== "boolean") throw new Error("No location stop confirmation returned.");
        return result.data;
      },
    }, (active) => { if (mounted) setSharing(active); }, fail) : null;
    controller.current = device;
    async function stopDevice() {
      try { await device?.stop(); }
      catch (err) { fail(`Device GPS stopped; could not confirm server revocation: ${errMessage(err)}. Retry Stop sharing.`); }
    }
    async function refresh() {
      if (!mounted || reading) return;
      reading = true;
      try {
        const result = await backend().rpc("tracking_for_request", { p_request_id: id });
        if (result.error) throw result.error;
        const data = parseTrackingReport(result.data);
        if (!mounted) return;
        setReport(data); setReadError(null); setNow(Date.now());
        setTrail((current) => (data.position ? appendTrail(current, point(data.position.latitude, data.position.longitude)) : []));
        if (!data.active) await stopDevice();
      } catch (err) {
        if (mounted) { setReport(null); setReadError(`Location refresh failed: ${errMessage(err)}`); }
        await stopDevice();
      } finally { reading = false; }
    }
    function pause() {
      if (document.visibilityState !== "visible") void stopDevice();
    }
    function leave() { void stopDevice(); }
    document.addEventListener("visibilitychange", pause);
    window.addEventListener("pagehide", leave);
    const interval = window.setInterval(() => {
      setNow(Date.now());
      void device?.expire().catch((err: unknown) => fail(`GPS stopped; server revocation failed: ${errMessage(err)}. Retry Stop sharing.`));
      void refresh();
    }, 10000);
    void refresh();
    return () => {
      mounted = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", pause);
      window.removeEventListener("pagehide", leave);
      controller.current = null;
      void device?.stop().catch((err: unknown) => console.error("Could not revoke delivery location sharing on exit:", errMessage(err)));
    };
  }, [id, driver]);

  async function act(start: boolean) {
    setBusy(true); setError(null);
    try {
      if (start) {
        if (!consent) throw new Error("Confirm location sharing consent first.");
        if (!window.isSecureContext || document.visibilityState !== "visible") throw new Error("GPS sharing requires HTTPS and a visible page.");
        if (!controller.current) throw new Error("Geolocation is not supported by this browser.");
        await controller.current.start();
      } else {
        if (controller.current) await controller.current.stop(true);
        else {
          const result = await backend().rpc("stop_delivery_tracking", { p_request_id: id, p_session_id: null });
          if (result.error) throw result.error;
          if (result.data !== true) throw new Error("Location sharing stop was not confirmed.");
        }
        setReport((current) => current && { ...current, position: null }); setTrail([]);
      }
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  const freshness = report?.position ? trackingFreshness(report.position, now) : null;
  const position = freshness !== "expired" ? report?.position : null;
  return <section className="stack callout" aria-label="Live delivery tracking">
    <strong>Live delivery tracking</strong>
    <p className="small muted">Optional, for this delivery only. Only you and the other accepted party can view the last position. No stored location history, traffic ETA or verified proof of location.</p>
    {driver ? <>
      <label className="small"><input type="checkbox" checked={consent} disabled={sharing || busy} onChange={(e) => setConsent(e.target.checked)} /> I consent to share this device&apos;s GPS with this delivery&apos;s sender while this page is visible.</label>
      <div className="btn-row">
        <Button type="button" size="sm" variant="primary" disabled={!consent || sharing || !report?.active} loading={busy} onClick={() => void act(true)}>Start sharing</Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => void act(false)}>Stop sharing</Button>
      </div>
      <p className="small muted">{sharing ? "This tab is sharing. " : "This tab is not sharing. "}Hiding, leaving or closing the page stops device collection. Resume requires Start again; a locked phone needs a native app for reliable background GPS.</p>
    </> : <p className="small muted">The driver chooses whether to share GPS. This page refreshes every 10 seconds.</p>}
    <p className="small" role="status">{!report ? readError ? "Location status unavailable." : "Loading location status..."
      : !report.active ? "Delivery is no longer mutually accepted; tracking stopped."
        : position ? `${freshness === "stale" ? "Stale location: no fresh GPS for at least 60 seconds." : "Recent GPS location."} Device fix ${new Date(position.observed_at).toLocaleTimeString()}; server received ${new Date(position.recorded_at).toLocaleTimeString()}.`
          : report.driverSharing && !driver ? "The driver is active and sharing location, but is on another stop first. You will see them live as soon as your delivery is next."
            : "No shared location. Stopped or expired positions are not displayed."}</p>
    {position && <>
      <p className="small">Latitude {position.latitude.toFixed(6)}, longitude {position.longitude.toFixed(6)}. Reported accuracy: {Math.round(position.accuracy_m)} m{position.accuracy_m > 100 ? " (low accuracy)" : ""}.</p>
      <EtaPanel driver={point(position.latitude, position.longitude)} destination={pickedUp ? point(position.dropoff_latitude, position.dropoff_longitude) : point(position.pickup_latitude, position.pickup_longitude)}
        towards={pickedUp ? "the drop-off" : "the pickup"} stale={freshness === "stale"}
        progress={pickedUp ? routeProgress(point(position.latitude, position.longitude), point(position.pickup_latitude, position.pickup_longitude), point(position.dropoff_latitude, position.dropoff_longitude)) : null}
        dropoff={(() => {
          const total = estimateDropoff({ driver: point(position.latitude, position.longitude), pickup: point(position.pickup_latitude, position.pickup_longitude), dropoff: point(position.dropoff_latitude, position.dropoff_longitude), pickedUp, nowMs: now });
          return { minutes: total.toDropoffMinutes, arriveAtMs: total.arriveAtMs, includesPickup: !pickedUp };
        })()} />
      <DeliveryLocationMap position={position} trail={trail} towardsPickup={!pickedUp} />
    </>}
    <p className="small muted">Updates are sent at most once per 10 seconds. Positions expire from reads after 5 minutes without updates. Stop, delivery or cancellation deletes them on the server. A short trail of positions already received is kept in this tab only and is never stored. Abrupt-close revocation is best effort; a viewer may retain a previously received position.</p>
    {(error || readError) && <div className="alert" role="alert">{error}{error && readError ? " " : ""}{readError}</div>}
  </section>;
}
