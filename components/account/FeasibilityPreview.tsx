"use client";

import { Gauge } from "lucide-react";
import { backend } from "@/lib/backend";
import { parseFeasibility, previewKey, type FeasibilityReport } from "@/lib/feasibility";
import { describeReason } from "@/lib/matchReasons";
import { useDebouncedQuery } from "@/lib/useDebouncedQuery";

export interface FeasibilityInput {
  pickup: string;
  dropoff: string;
  payloadKg: number;
  cargoProfile: string;
  volumeM3: number | null;
  requiredCompartment: string;
  pickupWindowStart: string | null;
  pickupWindowEnd: string | null;
  deliveryDueAt: string | null;
  handlingMinutes: number;
  cooperativeId: string | null;
}

const usd = (n: number) => `$${n.toFixed(0)}`;

function Result({ report }: { report: FeasibilityReport }) {
  if (report.safeMatches > 0 && report.best) {
    return <>
      <p className="small" role="status">
        <strong>{report.safeMatches} safe trip{report.safeMatches === 1 ? "" : "s"}</strong> could carry this right now. Best modelled loop: about <strong>{usd(report.best.loopPrice)}</strong>
        {" "}(courier about {usd(report.best.courierQuote)}, save about {usd(report.best.senderSaves)}).
      </p>
    </>;
  }
  return <>
    <p className="small" role="status">No open trip can carry this as drawn ({report.checked} checked in your network). It will wait, and match as soon as a fitting trip is posted.</p>
    {report.rejections.length > 0 && <ul className="small muted" style={{ margin: 0, paddingLeft: "1.1rem" }}>
      {report.rejections.map((r) => <li key={r.reason}>{describeReason(r.reason)}: {r.count}</li>)}
    </ul>}
  </>;
}

/** Before posting: runs the exact booking evaluator on a throwaway copy of the draft; nothing is saved or shown to others. */
export function FeasibilityPreview({ input }: { input: FeasibilityInput | null }) {
  const key = input ? previewKey(Object.values(input)) : null;
  const { data, error, pending } = useDebouncedQuery(key, async () => {
    if (!input) throw new Error("Nothing to preview.");
    const result = await backend().rpc("preview_request_feasibility", {
      p_pickup: input.pickup, p_dropoff: input.dropoff, p_payload_kg: input.payloadKg, p_cargo_profile: input.cargoProfile,
      p_volume_m3: input.volumeM3, p_required_compartment: input.requiredCompartment, p_pickup_window_start: input.pickupWindowStart,
      p_pickup_window_end: input.pickupWindowEnd, p_delivery_due_at: input.deliveryDueAt, p_handling_minutes: input.handlingMinutes,
      p_cooperative_id: input.cooperativeId,
    });
    if (result.error) throw result.error;
    return parseFeasibility(result.data);
  });
  return <section className="callout stack" aria-label="Live feasibility preview" aria-busy={pending}>
    <strong><Gauge size={15} style={{ verticalAlign: -2 }} aria-hidden="true" /> Live feasibility preview</strong>
    {error && <p className="small muted" role="status">Preview unavailable: {error}</p>}
    {!error && !data && <p className="small muted" role="status">{pending ? "Checking open trips…" : "Drop both pins to see whether a trip could carry this."}</p>}
    {data && <Result report={data} />}
    <p className="small muted">Modelled with the same rules as booking, using a draft that is never saved. Figures are rounded and other businesses&apos; routes, timings and identities are never shown; previews are rate limited.</p>
  </section>;
}
