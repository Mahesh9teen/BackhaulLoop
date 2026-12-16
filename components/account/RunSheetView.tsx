"use client";

import { Navigation, Route as RouteIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { Badge, CardHeader, EmptyState, IconChip } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import { geoUri, parseRunSheet, runSheetProgress, stopBlocker, type RunSheet, type RunSheetStop } from "@/lib/runSheet";
import { CorridorRadarForLeg } from "./CorridorRadar";
import { errMessage } from "./errors";
import { HandoffChecks } from "./HandoffChecks";
import { HandoffPhotoViewer, HandoffUploader } from "./HandoffEvidence";
import { TripTracking } from "./TripTracking";

interface LegRow { id: string; depart_at: string; status: string }

const STATE_BADGE = { locked: "amber", done: "green", next: "violet", upcoming: "dark" } as const;
const STATE_LABEL = { locked: "Awaiting both accepts", done: "Done", next: "Next stop", upcoming: "Upcoming" } as const;

function StopCard({ stop, sheet, reload }: { stop: RunSheetStop; sheet: RunSheet; reload: () => Promise<void> }) {
  const blocker = stopBlocker(stop);
  const pickupDone = sheet.stops.some((s) => s.requestId === stop.requestId && s.stage === "pickup" && s.completed);
  const waitingForPickup = stop.stage === "delivery" && !pickupDone;
  const exact = stop.exact;
  return <li className="loop" style={{ cursor: "default", listStyle: "none" }} data-state={stop.state}>
    <div className="title">
      {stop.sequence}. {stop.stage === "pickup" ? "Pick up" : "Drop off"} · {stop.zone} · {stop.payloadKg} kg{" "}
      <Badge tone={STATE_BADGE[stop.state]}>{STATE_LABEL[stop.state]}</Badge>
    </div>
    <div className="meta">
      {stop.eta && <span>ETA {new Date(stop.eta).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>}
      {stop.issue && <span className="badge red">{stop.issue === "pickup_window" ? "Misses pickup window" : "Misses deadline"}</span>}
    </div>
    {!exact && <p className="small muted">Exact address and notes unlock when both businesses accept.</p>}
    {exact && <>
      <p className="small">Handling: {exact.handlingNote}</p>
      <p className="small">
        <a href={geoUri(exact.latitude, exact.longitude)} className="btn small"><Navigation size={13} aria-hidden="true" /> Open in maps</a>{" "}
        <span className="muted">{exact.latitude.toFixed(5)}, {exact.longitude.toFixed(5)}</span>
      </p>
      {!stop.completed && stop.state !== "locked" && <>
        {stop.stage === "pickup" && exact.loadingRequired && <HandoffChecks id={stop.requestId} driver loadingRequired loadingChecked={exact.loadingChecked}
          codeRequired={false} evidenceSaved={false} onChanged={reload} />}
        {stop.stage === "delivery" && exact.recipientCodeRequired && <HandoffChecks id={stop.requestId} driver loadingRequired={false} loadingChecked
          codeRequired evidenceSaved={false} onChanged={reload} />}
        {blocker ? <p className="small muted">{blocker}</p>
          : waitingForPickup ? <p className="small muted">Record the pickup photo before the delivery photo.</p>
            : <HandoffUploader requestId={stop.requestId} stage={stop.stage} onRecorded={reload} />}
      </>}
      {stop.completed && <>
        <p className="small">{stop.stage === "pickup" ? "Pickup" : "Delivery"} evidence recorded.</p>
        {stop.stage === "delivery" && exact.recipientCodeRequired && <HandoffChecks id={stop.requestId} driver loadingRequired={false} loadingChecked
          codeRequired evidenceSaved onChanged={reload} />}
        <HandoffPhotoViewer requestId={stop.requestId} stage={stop.stage} />
      </>}
    </>}
  </li>;
}

export function RunSheetView() {
  const { refreshKey } = useAccount();
  const [legs, setLegs] = useState<LegRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<RunSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const result = await backend().from("return_legs").select("id,depart_at,status").eq("status", "open").order("depart_at", { ascending: true }).limit(50);
      if (result.error) throw result.error;
      if (active) { setLegs((result.data ?? []) as LegRow[]); setLoaded(true); }
    }
    // Mount/refresh load: state is only set after the awaited request resolves.
    load().catch((err: unknown) => { if (active) { setError(errMessage(err)); setLoaded(true); } });
    return () => { active = false; };
  }, [refreshKey]);

  const legId = selected && legs.some((l) => l.id === selected) ? selected : legs[0]?.id ?? null;

  const reload = useCallback(async () => {
    if (!legId) return;
    const result = await backend().rpc("driver_run_sheet", { p_leg_id: legId });
    if (result.error) throw result.error;
    setSheet(parseRunSheet(result.data)); setError(null);
  }, [legId]);

  useEffect(() => {
    if (!legId) return;
    let active = true;
    const refresh = () => { if (document.visibilityState === "visible") reload().catch((err: unknown) => { if (active) setError(errMessage(err)); }); };
    refresh();
    const interval = window.setInterval(refresh, 20000);
    return () => { active = false; window.clearInterval(interval); };
  }, [legId, reload]);

  if (!loaded) return <div className="card" aria-busy="true"><p className="muted">Loading your trips…</p></div>;
  if (legs.length === 0) return <EmptyState icon={<RouteIcon size={18} />} title="No open trips">Post a return trip first. Accepted deliveries then appear here as an ordered run-sheet.</EmptyState>;

  const current = sheet && sheet.legId === legId ? sheet : null;
  const progress = current ? runSheetProgress(current) : null;
  const nextStop = current?.stops.find((s) => s.state === "next");
  return <div className="stack">
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="card stack">
      <CardHeader icon={<IconChip><RouteIcon size={17} /></IconChip>} title="Today's run" sub="Stops follow your route order. Addresses unlock only after both businesses accept." />
      {legs.length > 1 && <div className="field">
        <label htmlFor="run-leg">Trip</label>
        <select id="run-leg" value={legId ?? ""} onChange={(e) => { setSelected(e.target.value); setSheet(null); }}>
          {legs.map((l) => <option key={l.id} value={l.id}>Departs {new Date(l.depart_at).toLocaleString()}</option>)}
        </select>
      </div>}
      {current && progress && <p className="small" role="status">
        {progress.total === 0 ? "No accepted deliveries yet." : `${progress.done} of ${progress.total} accepted stops done`}
        {current.deliveredCount > 0 ? ` · ${current.deliveredCount} delivered` : ""}
        {nextStop ? ` · Next: ${nextStop.stage === "pickup" ? "pick up" : "drop off"} in ${nextStop.zone}` : ""}
      </p>}
      {legId && <TripTracking legId={legId} />}
    </div>
    {current && current.stops.length === 0 && <EmptyState icon={<RouteIcon size={18} />} title="No stops yet">Proposals and accepted deliveries on this trip show up here.</EmptyState>}
    {current && current.stops.length > 0 && <ol className="stack" style={{ padding: 0, margin: 0 }} aria-label="Stops in route order">
      {current.stops.map((stop) => <StopCard key={`${stop.requestId}-${stop.stage}`} stop={stop} sheet={current} reload={reload} />)}
    </ol>}
    {legId && <CorridorRadarForLeg key={legId} legId={legId} />}
  </div>;
}
