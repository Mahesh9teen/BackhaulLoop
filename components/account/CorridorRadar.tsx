"use client";

import { Radar } from "lucide-react";
import { backend } from "@/lib/backend";
import { parseRadar, previewKey, type RadarReport } from "@/lib/feasibility";
import { useDebouncedQuery } from "@/lib/useDebouncedQuery";

export interface RadarTripInput {
  route: string;
  maxDetourMeters: number;
  capacityKg: number;
  cargoProfile: string;
  departAt: string;
  averageSpeedKph: number;
  capacityM3: number | null;
  cooperativeId: string | null;
}

const usd = (n: number) => `$${n.toFixed(0)}`;

function RadarCard({ report, pending, error, subject }: { report?: RadarReport; pending: boolean; error?: string; subject: string }) {
  return <section className="callout stack" aria-label="Corridor opportunity radar" aria-busy={pending}>
    <strong><Radar size={15} style={{ verticalAlign: -2 }} aria-hidden="true" /> Corridor opportunity radar</strong>
    {error && <p className="small muted" role="status">Radar unavailable: {error}</p>}
    {!error && !report && <p className="small muted" role="status">{pending ? "Scanning waiting deliveries…" : `Draw ${subject} to see waiting deliveries along it.`}</p>}
    {report && (report.count === 0
      ? <p className="small" role="status">No waiting delivery fits {subject} right now. New requests that fit are proposed to you the moment they are posted.</p>
      : <>
        <p className="small" role="status">
          {report.count} waiting deliver{report.count === 1 ? "y fits" : "ies fit"} {subject}, worth roughly <strong>{usd(report.potentialEarningsUsd)}</strong> to you if all were booked.
        </p>
        <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>
          {report.opportunities.slice(0, 5).map((o, i) => <li key={i}>{o.zoneFrom} → {o.zoneTo} · {o.payloadKg} kg · about {usd(o.driverEarns)}</li>)}
        </ul>
      </>)}
    <p className="small muted">Zone labels, weights and rounded modelled earnings only; previews are rate limited. Senders approve before any address unlocks; estimates, not guaranteed bookings.</p>
  </section>;
}

/** Live radar for a trip that has not been posted yet. */
export function CorridorRadarPreview({ trip }: { trip: RadarTripInput | null }) {
  const key = trip ? previewKey([trip.route, trip.maxDetourMeters, trip.capacityKg, trip.cargoProfile, trip.departAt, trip.averageSpeedKph, trip.capacityM3, trip.cooperativeId]) : null;
  const { data, error, pending } = useDebouncedQuery(key, async () => {
    if (!trip) throw new Error("No trip to scan.");
    const result = await backend().rpc("corridor_radar_preview", {
      p_route: trip.route, p_max_detour_meters: trip.maxDetourMeters, p_capacity_kg: trip.capacityKg, p_cargo_profile: trip.cargoProfile,
      p_depart_at: trip.departAt, p_average_speed_kph: trip.averageSpeedKph, p_capacity_m3: trip.capacityM3, p_cooperative_id: trip.cooperativeId,
    });
    if (result.error) throw result.error;
    return parseRadar(result.data);
  });
  return <RadarCard report={data} pending={pending} error={error} subject="this route" />;
}

/** Radar for a trip that is already posted and open. */
export function CorridorRadarForLeg({ legId }: { legId: string }) {
  const { data, error, pending } = useDebouncedQuery(previewKey([legId]), async () => {
    const result = await backend().rpc("corridor_radar_for_leg", { p_leg_id: legId });
    if (result.error) throw result.error;
    return parseRadar(result.data);
  }, 0);
  return <RadarCard report={data} pending={pending} error={error} subject="this trip" />;
}
