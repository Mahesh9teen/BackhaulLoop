"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { trackingFreshness } from "@/lib/liveTracking";
import { codeFromHash, formatCode, parseSharedTracking, STATUS_COPY, type SharedTracking } from "@/lib/sharedTracking";
import { appendTrail, type GeoPoint } from "@/lib/trackingEta";
import { EtaPanel } from "./EtaPanel";
import { LiveMap } from "./LiveMap";
import { StatusSteps } from "./StatusSteps";

const subscribeToHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

const vanPoint = (p: NonNullable<SharedTracking["position"]>): GeoPoint => ({ latitude: p.latitude, longitude: p.longitude });

function TrackMap({ position, trail }: { position: NonNullable<SharedTracking["position"]>; trail: readonly GeoPoint[] }) {
  return <LiveMap ariaLabel="Van position relative to your drop-off" driver={vanPoint(position)} dropoff={{ latitude: position.dropoffLatitude, longitude: position.dropoffLongitude }}
    trail={trail} driverLabel="Van" destinationLabel="You" caption="Approximate overview, not a street map. No external map service receives these positions." />;
}

/** The recipient's view: no account, refreshes while visible, keeps the delivery code client-side only. */
export function SharedTrackingView({ token }: { token: string }) {
  const [tracking, setTracking] = useState<SharedTracking | null>(null);
  const [trail, setTrail] = useState<GeoPoint[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const code = codeFromHash(hash);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/track/${token}`, { cache: "no-store" });
      if (response.status === 404) { setTracking(parseSharedTracking({ status: "not_found" })); setProblem(null); return; }
      if (!response.ok) throw new Error("Tracking is temporarily unavailable.");
      const next = parseSharedTracking(await response.json());
      setTracking(next);
      setTrail((current) => (next.position ? appendTrail(current, vanPoint(next.position)) : []));
      setProblem(null);
    } catch (err) { setProblem(err instanceof Error ? err.message : "Tracking is temporarily unavailable."); }
  }, [token]);

  const terminal = tracking !== null && ["delivered", "cancelled", "not_found"].includes(tracking.status);

  useEffect(() => {
    if (terminal) return;
    let live = true;
    const tick = () => { if (live && document.visibilityState === "visible") void refresh(); };
    tick();
    const interval = window.setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => { live = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", tick); };
  }, [refresh, terminal]);

  // Freshness keeps ageing even when refreshes fail, so a dead connection never shows a stale van as live.
  useEffect(() => {
    if (terminal) return;
    const clock = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(clock);
  }, [terminal]);
  const copy = tracking ? STATUS_COPY[tracking.status] : null;
  const fresh = tracking?.position ? trackingFreshness({ observed_at: tracking.position.observedAt, expires_at: tracking.position.expiresAt }, now) : null;
  return <main className="stack" id="main" tabIndex={-1} style={{ maxWidth: 560, margin: "0 auto", padding: "1.5rem 1rem" }}>
    <h1 style={{ margin: 0 }}>Track your delivery</h1>
    {!tracking && !problem && <p role="status" className="muted">Loading…</p>}
    {tracking && copy && <section className="card stack" aria-live="polite">
      <h2 style={{ margin: 0 }}>{copy.title}</h2>
      <p className="muted" style={{ margin: 0 }}>{copy.detail}</p>
      <StatusSteps status={tracking.status} />
      {!terminal && tracking.zoneFrom && tracking.zoneTo && <p className="small">{tracking.zoneFrom} → {tracking.zoneTo}</p>}
      {!terminal && tracking.estimatedDeliveryAt && <p className="small muted">Estimated delivery {new Date(tracking.estimatedDeliveryAt).toLocaleString()}. A planning estimate, not live traffic.</p>}
      {tracking.position && fresh !== "expired" && <>
        <p className="small" role="status">{fresh === "stale" ? "The last van position is more than a minute old." : "Live van position."}</p>
        <EtaPanel driver={vanPoint(tracking.position)} destination={{ latitude: tracking.position.dropoffLatitude, longitude: tracking.position.dropoffLongitude }}
          towards="you" stale={fresh === "stale"} offerAlerts={fresh === "live"} />
        <TrackMap position={tracking.position} trail={trail} />
      </>}
      {!terminal && !tracking.position && tracking.status !== "awaiting_recipient_code" && <p className="small muted">The driver is not sharing a position right now, or your delivery is not the next stop yet.</p>}
    </section>}
    {tracking && !terminal && tracking.recipientCodeRequired && <section className="card stack" aria-label="Delivery code">
      <h2 style={{ margin: 0 }}>Your delivery code</h2>
      {code
        ? <p style={{ margin: 0, fontSize: "1.6rem", letterSpacing: "0.12em", fontFamily: "var(--font-mono, monospace)" }} aria-label={`Delivery code ${code.split("").join(" ")}`}>{formatCode(code)}</p>
        : <p className="small muted" style={{ margin: 0 }}>The sender will give you a delivery code. If they meant it to be in this link, open the full link they sent.</p>}
      <p className="small muted" style={{ margin: 0 }}>Give this code to the driver only when you have your delivery. It never leaves your device through this page.</p>
    </section>}
    {problem && <div className="alert" role="alert">{problem}</div>}
    <p className="small muted">This private link was shared by the sender. It shows no business names or notes and stops working when the delivery ends, expires or is revoked.</p>
  </main>;
}
