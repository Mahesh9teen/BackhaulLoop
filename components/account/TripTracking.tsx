"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { backend } from "@/lib/backend";
import { createLocationSharing, trackingFreshness } from "@/lib/liveTracking";
import { errMessage } from "./errors";

interface TripStatus {
  active: boolean;
  sharing: boolean;
  position: null | { latitude: number; longitude: number; accuracy_m: number; observed_at: string; expires_at: string };
}

/** One foreground GPS share for the whole trip; each sender sees it only while their own load is next or aboard. */
export function TripTracking({ legId }: { legId: string }) {
  const [consent, setConsent] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<TripStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const controller = useRef<ReturnType<typeof createLocationSharing> | null>(null);

  useEffect(() => {
    let mounted = true, reading = false;
    const fail = (message: string) => { if (mounted) setError(message); };
    const device = navigator.geolocation ? createLocationSharing(navigator.geolocation, {
      start: async () => {
        const result = await backend().rpc("start_trip_tracking", { p_leg_id: legId });
        if (result.error) throw new Error(errMessage(result.error));
        if (typeof result.data !== "string") throw new Error("No trip sharing session returned.");
        return result.data;
      },
      publish: async (session, fix) => {
        const result = await backend().rpc("publish_trip_location", { p_leg_id: legId, p_session_id: session,
          p_latitude: fix.latitude, p_longitude: fix.longitude, p_accuracy_m: fix.accuracy_m, p_observed_at: fix.observed_at });
        if (result.error) throw new Error(errMessage(result.error));
        const deadline = typeof result.data === "string" ? Date.parse(result.data) : NaN;
        if (!Number.isFinite(deadline)) throw new Error("No location expiry returned.");
        void refresh();
        return deadline;
      },
      stop: async (session) => {
        const result = await backend().rpc("stop_trip_tracking", { p_leg_id: legId, p_session_id: session });
        if (result.error) throw new Error(errMessage(result.error));
        if (typeof result.data !== "boolean") throw new Error("No stop confirmation returned.");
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
        const result = await backend().rpc("trip_tracking_for_leg", { p_leg_id: legId });
        if (result.error) throw result.error;
        const data = result.data as TripStatus;
        if (!mounted) return;
        setStatus(data); setNow(Date.now());
        if (!data.active) await stopDevice();
      } catch (err) { fail(`Trip status unavailable: ${errMessage(err)}`); await stopDevice(); }
      finally { reading = false; }
    }
    const pause = () => { if (document.visibilityState !== "visible") void stopDevice(); };
    const leave = () => { void stopDevice(); };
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
      void device?.stop().catch((err: unknown) => console.error("Could not revoke trip location sharing on exit:", errMessage(err)));
    };
  }, [legId]);

  async function act(start: boolean) {
    setBusy(true); setError(null);
    try {
      if (start) {
        if (!consent) throw new Error("Confirm location sharing consent first.");
        if (!window.isSecureContext || document.visibilityState !== "visible") throw new Error("GPS sharing requires HTTPS and a visible page.");
        if (!controller.current) throw new Error("Geolocation is not supported by this browser.");
        await controller.current.start();
      } else if (controller.current) await controller.current.stop(true);
      else {
        const result = await backend().rpc("stop_trip_tracking", { p_leg_id: legId, p_session_id: null });
        if (result.error) throw result.error;
      }
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }

  const freshness = status?.position ? trackingFreshness({ observed_at: status.position.observed_at, expires_at: status.position.expires_at }, now) : null;
  return <section className="stack callout" aria-label="Trip GPS sharing">
    <strong>Share my GPS for this whole trip</strong>
    <p className="small muted">
      One share covers every accepted delivery on this trip. A sender sees the van only while one of their own stops is the trip&apos;s next stop, never while it serves other senders. While a sender&apos;s stop is next, the van may still be close to the stop it just left.
      Only the last position is kept (no history) and it expires 5 minutes after the last update.
    </p>
    <label className="small"><input type="checkbox" checked={consent} disabled={sharing || busy} onChange={(e) => setConsent(e.target.checked)} /> I consent to share this device&apos;s GPS with the senders on this trip, under those limits, while this page is visible.</label>
    <div className="btn-row">
      <Button type="button" size="sm" variant="primary" disabled={!consent || sharing || !status?.active} loading={busy} onClick={() => void act(true)}>Start sharing</Button>
      <Button type="button" size="sm" disabled={busy} onClick={() => void act(false)}>Stop sharing</Button>
    </div>
    <p className="small" role="status">
      {sharing ? "This tab is sharing. " : "This tab is not sharing. "}
      {!status ? "Loading status…" : !status.active ? "No mutually accepted delivery is on this trip, so sharing is unavailable."
        : status.position ? `${freshness === "stale" ? "Stale: no fresh GPS for 60 seconds." : "Recent GPS."} Last server fix ${new Date(status.position.observed_at).toLocaleTimeString()}, accuracy ${Math.round(status.position.accuracy_m)} m.`
          : "No position is currently shared."}
    </p>
    <p className="small muted">Hiding, leaving or closing the page stops collection. A locked phone needs a native app for reliable background GPS.</p>
    {error && <div className="alert" role="alert">{error}</div>}
  </section>;
}
