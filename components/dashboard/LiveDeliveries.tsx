"use client";

import { Radio } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import { describeLive, type LiveStatus } from "@/lib/liveStatus";
import { parseTrackingReport } from "@/lib/liveTracking";
import { formatEta } from "@/lib/trackingEta";

const POLL_MS = 15000;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface LiveItem {
  id: string;
  zones: string;
  role: "sender" | "driver";
  plannedDeliveryAt: string | null;
  status: LiveStatus;
}

/** Every active delivery with the driver's state and the time left to drop, refreshed while the page is visible. */
export function LiveDeliveries() {
  const { user } = useAccount();
  const [items, setItems] = useState<LiveItem[]>([]);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    const load = async () => {
      try {
        const rows = await backend().from("delivery_requests")
          .select("id,owner_id,zone_from,zone_to,handoff_pickup_key,estimated_delivery_at").eq("handshake_status", "accepted_by_both").limit(6);
        if (rows.error || !rows.data) return;
        const nowMs = Date.now();
        const next = await Promise.all((rows.data as Array<Record<string, unknown>>).map(async (row): Promise<LiveItem | null> => {
          try {
            const result = await backend().rpc("tracking_for_request", { p_request_id: row.id });
            if (result.error) return null;
            const role = row.owner_id === userId ? "sender" : "driver";
            const status = describeLive(parseTrackingReport(result.data), { role, pickedUp: typeof row.handoff_pickup_key === "string", nowMs });
            if (!status) return null;
            return { id: String(row.id), zones: `${row.zone_from ?? "?"} → ${row.zone_to ?? "?"}`, role, plannedDeliveryAt: typeof row.estimated_delivery_at === "string" ? row.estimated_delivery_at : null, status };
          } catch { return null; }
        }));
        if (live) setItems(next.filter((item): item is LiveItem => item !== null));
      } catch {
        /* the card is a convenience; the loops page has the full detail */
      }
    };
    const tick = () => { if (live && document.visibilityState === "visible") void load(); };
    tick();
    const interval = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { live = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", tick); };
  }, [userId]);

  if (!userId || items.length === 0) return null;
  return <section className="card stack" aria-label="Live deliveries" data-testid="live-deliveries">
    <CardHeader icon={<IconChip tone="violet"><Radio size={17} /></IconChip>} title="Live deliveries" sub="Where your drivers are and how long until the drop-off." />
    <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {items.map(({ id, zones, role, plannedDeliveryAt, status }) => (
        <li key={id} className="note-box small" data-state={status.state}>
          <div className="row-between">
            <strong>{zones}</strong>
            <Badge tone={status.state === "tracking" ? "green" : status.state === "waiting_turn" ? "amber" : "dark"} dot live={status.state === "tracking"}>{role === "sender" ? "Your delivery" : "Your trip"}</Badge>
          </div>
          <div role="status">{status.headline}</div>
          {status.estimate && <div>
            {status.estimate.toPickupMinutes !== null && <>Pickup in <b>{formatEta(status.estimate.toPickupMinutes)}</b> · </>}
            Drop-off in <b>{formatEta(status.estimate.toDropoffMinutes)}</b> <span className="muted">(around {clock(status.estimate.arriveAtMs)})</span>
          </div>}
          {!status.estimate && <div className="muted">{status.detail}</div>}
          {!status.estimate && plannedDeliveryAt && <div className="muted">Planned drop-off around {clock(Date.parse(plannedDeliveryAt))}.</div>}
          <Link href="/dashboard/loops">Open live tracker</Link>
        </li>
      ))}
    </ul>
    <p className="small muted">Estimates use straight-line distance, not live traffic. For privacy, a sender sees the driver live only while their stop is next.</p>
  </section>;
}
