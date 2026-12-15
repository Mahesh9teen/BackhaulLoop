"use client";

import { useEffect, useRef, useState } from "react";
import { backend } from "@/lib/backend";
import { createLocationSharing, parseTrackingReport, trackingFreshness, trackingMapPoints, type DeliveryPosition, type TrackingReport } from "@/lib/liveTracking";
import { Button } from "@/components/ui/Button";
import { errMessage } from "./errors";

export function DeliveryLocationMap({ position }: { position: DeliveryPosition }) {
  const points = trackingMapPoints([
    [position.longitude, position.latitude],
    [position.pickup_longitude, position.pickup_latitude],
    [position.dropoff_longitude, position.dropoff_latitude],
  ]);
  const labels = ["Driver", "Pickup", "Drop-off"], colors = ["#7569ed", "#bd6600", "#16835e"];
  return <figure style={{ margin: 0 }}>
    <svg viewBox="0 0 400 240" role="img" aria-label="Driver GPS position relative to pickup and drop-off" style={{ display: "block", width: "100%", border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
      {[80, 160, 240, 320].map((x) => <path key={`x${x}`} d={`M${x} 0V240`} stroke="var(--border)" />)}
      {[60, 120, 180].map((y) => <path key={`y${y}`} d={`M0 ${y}H400`} stroke="var(--border)" />)}
      <path d={`M${points[1].join(" ")}L${points[2].join(" ")}`} stroke="var(--muted)" strokeDasharray="5 5" fill="none" />
      <text x="12" y="20" fill="var(--muted)" fontSize="12">North</text>
      {points.map(([x, y], i) => <g key={labels[i]}>
        <circle cx={x} cy={y} r={i === 0 ? 8 : 5} fill={colors[i]} stroke="var(--surface)" strokeWidth={2}><title>{labels[i]}</title></circle>
        <text x={x} y={y - 12} textAnchor="middle" fill="var(--text)" fontSize="12">{labels[i]}</text>
      </g>)}
    </svg>
    <figcaption className="small muted">Approximate coordinate overview. Straight lines are not roads or navigation; no external map service receives these positions.</figcaption>
  </figure>;
}

export function DeliveryTracking({ id, driver }: { id: string; driver: boolean }) {
  const [consent, setConsent] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<TrackingReport | null>(null);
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
        const result = await backend().rpc("delivery_tracking_for_request", { p_request_id: id });
        if (result.error) throw result.error;
        const data = parseTrackingReport(result.data);
        if (!mounted) return;
        setReport(data); setReadError(null); setNow(Date.now());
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
        setReport((current) => current && { ...current, position: null });
      }
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  const freshness = report?.position ? trackingFreshness(report.position, now) : null;
  const position = freshness !== "expired" ? report?.position : null;
  return <section className="stack callout" aria-label="Live delivery tracking">
    <strong>Live delivery tracking</strong>
    <p className="small muted">Optional, for this delivery only. Only you and the other accepted party can view the last position. No location history, traffic ETA or verified proof of location.</p>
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
          : "No shared location. Stopped or expired positions are not displayed."}</p>
    {position && <>
      <p className="small">Latitude {position.latitude.toFixed(6)}, longitude {position.longitude.toFixed(6)}. Reported accuracy: {Math.round(position.accuracy_m)} m{position.accuracy_m > 100 ? " (low accuracy)" : ""}.</p>
      <DeliveryLocationMap position={position} />
    </>}
    <p className="small muted">Updates are sent at most once per 10 seconds. Positions expire from reads after 5 minutes without updates. Stop, delivery or cancellation deletes them on the server. Abrupt-close revocation is best effort; a viewer may retain a previously received position.</p>
    {(error || readError) && <div className="alert" role="alert">{error}{error && readError ? " " : ""}{readError}</div>}
  </section>;
}
