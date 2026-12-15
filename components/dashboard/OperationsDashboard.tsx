"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { backend } from "@/lib/backend";
import { operationState, type OperationRow } from "@/lib/operations";
import { errMessage } from "@/components/account/errors";
import { useAccount } from "@/components/shell/AccountProvider";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, PageHead, Skeleton } from "@/components/ui/primitives";

interface DeliveryOperation extends OperationRow {
  id: string;
  zone_from: string;
  zone_to: string;
  owner_id: string;
  payload_kg: number;
}

function OperationsFeed() {
  const { user, refreshKey } = useAccount();
  const [rows, setRows] = useState<DeliveryOperation[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    let active = true;
    let inFlight = false;
    async function load() {
      if (!user || inFlight) return;
      inFlight = true;
      try {
        const result = await backend().from("delivery_requests")
          .select("id,zone_from,zone_to,owner_id,payload_kg,handshake_status,handoff_pickup_key,delivery_due_at,delivered_at")
          .order("created_at", { ascending: false }).limit(200);
        if (result.error) throw result.error;
        if (active) {
          setRows((result.data ?? []) as DeliveryOperation[]);
          setUpdatedAt(Date.now());
          setError(null);
        }
      } catch (err) {
        if (active) setError(errMessage(err));
      } finally {
        inFlight = false;
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user, refreshKey, version]);
  const classified = rows.map((row) => ({ ...row, state: operationState(row, updatedAt ?? 0) }));
  const overdue = classified.filter((r) => r.state === "overdue").length;
  const inTransit = classified.filter((r) => r.state === "in transit").length;
  const completed = classified.filter((r) => r.handshake_status === "delivered").length;
  const visible = classified.filter((r) => filter === "all" ||
    (filter === "attention" ? r.state === "overdue" :
      filter === "completed" ? r.handshake_status === "delivered" : r.handshake_status !== "delivered"));
  return (
    <div className="stack">
      <div className="callout small">Database status, refreshed every 30 seconds; not GPS tracking. Only your requests and mutually accepted driving assignments are shown. Set a deadline when posting a delivery to detect overdue work. Latest 200 visible deliveries.</div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="small muted">{updatedAt ? `Last successful refresh: ${new Date(updatedAt).toLocaleTimeString()}` : "Waiting for first refresh"}</span>
        <Button size="sm" onClick={() => setVersion((v) => v + 1)}>Refresh operations</Button>
      </div>
      {error && <div className="alert" role="alert">Could not refresh operations: {error}. {updatedAt ? "The last snapshot below may be stale." : "The backend must include the operations migration."}</div>}
      {!updatedAt && !error && <Skeleton h={180} />}
      {updatedAt && <>
        <div className="grid-2">
          {[["Overdue", overdue], ["In transit", inTransit], ["Completed", completed], ["Visible deliveries", rows.length]].map(([label, count]) => <div key={label} className="card"><span className="muted small">{label}</span><h2>{count}</h2></div>)}
        </div>
        <div className="row" role="group" aria-label="Filter operations">
          {[["all", "All"], ["active", "Active"], ["attention", "Needs attention"], ["completed", "Completed"]].map(([key, label]) => <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        {visible.length === 0 && <EmptyState icon={<Activity size={18} />} title="No deliveries in this view">Post a delivery or change the filter. Other businesses&apos; private records are not visible.</EmptyState>}
        {visible.map((row) => <article key={row.id} className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3 className="card-title">{row.zone_from} → {row.zone_to} · {Number(row.payload_kg)} kg</h3>
            <Badge tone={row.state === "overdue" ? "red" : row.handshake_status === "delivered" ? "green" : "blue"}>{row.state}</Badge>
          </div>
          <p className="small muted">{row.owner_id === user?.id ? "Your delivery" : "You are driving"} · {row.delivery_due_at ? `Due ${new Date(row.delivery_due_at).toLocaleString()}` : "No agreed deadline recorded"}</p>
          <ol className="row small" aria-label="Delivery milestones" style={{ flexWrap: "wrap", paddingLeft: 20 }}>
            <li>Posted</li>
            {(row.handshake_status !== "pending") && <li>Proposed</li>}
            {["accepted_by_both", "delivered"].includes(row.handshake_status) && <li>Both accepted</li>}
            {row.handoff_pickup_key && <li>Pickup recorded</li>}
            {row.handshake_status === "delivered" && <li>Delivered {row.delivered_at && new Date(row.delivered_at).toLocaleString()}</li>}
          </ol>
          <div><Link className="btn small" href="/dashboard/loops">Open handoff workspace</Link></div>
        </article>)}
      </>}
    </div>
  );
}

export function OperationsDashboard() {
  return <div className="stack"><PageHead title="Delivery operations" description="Follow active handoffs, spot overdue deliveries and review completed work." /><RequireAuth><OperationsFeed /></RequireAuth></div>;
}
