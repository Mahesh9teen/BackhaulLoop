"use client";

import { useEffect, useState } from "react";
import { backend } from "@/lib/backend";
import { buildStages, describePlanDelta, formatDuration, parseMilestones, timeTaken, type Milestones } from "@/lib/milestones";

const COLUMNS = "handshake_status,accepted_at,picked_up_at,delivered_at,estimated_pickup_at,estimated_delivery_at";
const stamp = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Both parties see when each stage happened and how long it took, and a running clock while the delivery is in transit. */
export function DeliveryTimeline({ id }: { id: string }) {
  const [milestones, setMilestones] = useState<Milestones | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const result = await backend().from("delivery_requests").select(COLUMNS).eq("id", id).maybeSingle();
        if (result.error || !result.data) return;
        if (live) setMilestones(parseMilestones(result.data));
      } catch {
        /* the timeline is a convenience; the rest of the page keeps working */
      }
    };
    void load();
    const interval = window.setInterval(() => { setNow(Date.now()); void load(); }, 30000);
    return () => { live = false; window.clearInterval(interval); };
  }, [id]);

  if (!milestones || !milestones.acceptedAt) return null;
  const stages = buildStages(milestones);
  const taken = timeTaken(milestones);
  const inTransit = milestones.pickedUpAt && !milestones.deliveredAt;
  const waitingForPickup = !milestones.pickedUpAt && !milestones.deliveredAt;
  const running = inTransit ? Math.max(0, Math.floor((now - Date.parse(milestones.pickedUpAt!)) / 1000))
    : waitingForPickup ? Math.max(0, Math.floor((now - Date.parse(milestones.acceptedAt)) / 1000)) : null;
  const delta = describePlanDelta(taken.versusPlanSeconds);

  return <section className="stack callout" aria-label="Delivery timeline" data-testid="delivery-timeline">
    <strong>Timeline</strong>
    <ol className="timeline">
      {stages.map((stage) => <li key={stage.id} data-done={stage.at !== null}>
        <b>{stage.label}</b>
        <span className="small muted">
          {stage.at ? ` · ${stamp(stage.at)}` : " · not yet"}
          {stage.tookSeconds !== null ? ` · took ${formatDuration(stage.tookSeconds)}` : ""}
          {!stage.at && stage.plannedAt ? ` · planned ${stamp(stage.plannedAt)}` : ""}
        </span>
      </li>)}
    </ol>
    {running !== null && <p className="small" role="status" style={{ margin: 0 }}>{inTransit ? "In transit for" : "Waiting for pickup for"} {formatDuration(running)}.</p>}
    {taken.transitSeconds !== null && <p className="small" style={{ margin: 0 }}>
      <strong>Time taken:</strong> {formatDuration(taken.transitSeconds)} from pickup to delivery{taken.totalSeconds !== null ? `, ${formatDuration(taken.totalSeconds)} from confirmation` : ""}.{delta ? ` ${delta}.` : ""}
    </p>}
  </section>;
}
