"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { trackingFreshness, trackingMapPoints } from "@/lib/liveTracking";
import { codeFromHash, formatCode, parseSharedTracking, STATUS_COPY, type SharedTracking } from "@/lib/sharedTracking";

const subscribeToHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

function TrackMap({ position }: { position: NonNullable<SharedTracking["position"]> }) {
  const destination: [number, number] = [position.dropoffLongitude, position.dropoffLatitude];
  const points = trackingMapPoints([[position.longitude, position.latitude], destination, destination]);
  const markers = [{ label: "Van", at: points[0], color: "#7569ed", r: 8 }, { label: "You", at: points[1], color: "#16835e", r: 6 }];
  return <figure style={{ margin: 0 }}>
    <svg viewBox="0 0 400 240" role="img" aria-label="Van position relative to your drop-off" style={{ display: "block", width: "100%", border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
      {[80, 160, 240, 320].map((x) => <path key={`x${x}`} d={`M${x} 0V240`} stroke="var(--border)" />)}
      {[60, 120, 180].map((y) => <path key={`y${y}`} d={`M0 ${y}H400`} stroke="var(--border)" />)}
      <path d={`M${points[0].join(" ")}L${points[1].join(" ")}`} stroke="var(--muted)" strokeDasharray="5 5" fill="none" />
      {markers.map(({ label, at: [x, y], color, r }) => (
        <g key={label}>
          <circle cx={x} cy={y} r={r} fill={color} stroke="var(--surface)" strokeWidth={2} />
          <text x={x} y={y - 12} textAnchor="middle" fill="var(--text)" fontSize="12">{label}</text>
        </g>
      ))}
    </svg>
    <figcaption className="small muted">Approximate overview, not a street map. No external map service receives these positions.</figcaption>
  </figure>;
}

/** The recipient's view: no account, refreshes while visible, keeps the delivery code client-side only. */
export function SharedTrackingView({ token }: { token: string }) {
  const [tracking, setTracking] = useState<SharedTracking | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const code = codeFromHash(hash);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/track/${token}`, { cache: "no-store" });
      if (response.status === 404) { setTracking(parseSharedTracking({ status: "not_found" })); setProblem(null); return; }
      if (!response.ok) throw new Error("Tracking is temporarily unavailable.");
      setTracking(parseSharedTracking(await response.json()));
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
      {!terminal && tracking.zoneFrom && tracking.zoneTo && <p className="small">{tracking.zoneFrom} → {tracking.zoneTo}</p>}
      {!terminal && tracking.estimatedDeliveryAt && <p className="small muted">Estimated delivery {new Date(tracking.estimatedDeliveryAt).toLocaleString()}. A planning estimate, not live traffic.</p>}
      {tracking.position && fresh !== "expired" && <>
        <p className="small" role="status">{fresh === "stale" ? "The last van position is more than a minute old." : "Live van position."}</p>
        <TrackMap position={tracking.position} />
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
