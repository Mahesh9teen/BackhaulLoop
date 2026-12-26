"use client";

import { Copy, Printer, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { EmptyState, PageHead, Skeleton } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import { buildReceipt, receiptText, type Receipt, type ReceiptFee, type ReceiptRow } from "@/lib/receipt";

const COLUMNS = "id,zone_from,zone_to,payload_kg,loop_price_usd,handshake_status,accepted_at,picked_up_at,delivered_at,estimated_pickup_at,estimated_delivery_at,handoff_pickup_key,handoff_dropoff_key,owner_id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "not recorded");

type State = { kind: "loading" } | { kind: "missing" } | { kind: "notDelivered" } | { kind: "error"; message: string } | { kind: "ready"; receipt: Receipt };

function ReceiptView() {
  const id = useSearchParams().get("id") ?? "";
  const { user } = useAccount();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      if (!UUID.test(id)) { setState({ kind: "missing" }); return; }
      try {
        const [row, fee, check] = await Promise.all([
          backend().from("delivery_requests").select(COLUMNS).eq("id", id).maybeSingle(),
          backend().from("platform_fees").select("state,sender_fee_usd,driver_fee_usd").eq("request_id", id).maybeSingle(),
          backend().from("loading_checks").select("request_id").eq("request_id", id).maybeSingle(),
        ]);
        if (cancelled) return;
        if (row.error) throw row.error;
        if (!row.data) { setState({ kind: "missing" }); return; }
        const receipt = buildReceipt(row.data as ReceiptRow, user.id, fee.error ? null : (fee.data as ReceiptFee | null), Boolean(check.data));
        setState(receipt ? { kind: "ready", receipt } : { kind: "notDelivered" });
      } catch (err) {
        if (!cancelled) setState({ kind: "error", message: err instanceof Error ? err.message : "Could not load the receipt." });
      }
    })();
    return () => { cancelled = true; };
  }, [id, user]);

  if (state.kind === "loading") return <div className="card stack" aria-busy="true" aria-label="Loading the receipt"><Skeleton h={24} w="40%" /><Skeleton h={14} /><Skeleton h={120} /></div>;
  if (state.kind === "missing") return <EmptyState icon={<ReceiptText size={18} />} title="No receipt found" action={<Link className="btn" href="/dashboard/loops">Back to my loops</Link>}>That loop does not exist, or you are not one of its two businesses.</EmptyState>;
  if (state.kind === "notDelivered") return <EmptyState icon={<ReceiptText size={18} />} title="Not delivered yet" action={<Link className="btn" href="/dashboard/loops">Back to my loops</Link>}>A receipt is issued once the delivery is recorded.</EmptyState>;
  if (state.kind === "error") return <div className="alert" role="alert">{state.message}</div>;

  const r = state.receipt;
  const copy = async () => {
    try { await navigator.clipboard.writeText(receiptText(r)); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  return <div className="stack">
    <div className="btn-row no-print">
      <Button variant="primary" icon={<Printer size={15} />} onClick={() => window.print()}>Print / save as PDF</Button>
      <Button icon={<Copy size={15} />} onClick={() => void copy()}>{copied ? "Copied" : "Copy as text"}</Button>
      <Link className="btn ghost" href="/dashboard/loops">Back to my loops</Link>
    </div>
    <article className="card stack statement-print" aria-label={`Delivery receipt ${r.number}`} data-testid="receipt">
      <header className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
        <div><h2 style={{ margin: 0 }}>Delivery receipt</h2><p className="muted small" style={{ margin: 0 }}>BackhaulLoop · proof of delivery</p></div>
        <div style={{ textAlign: "right" }}><strong>{r.number}</strong><p className="muted small" style={{ margin: 0 }}>You were the {r.role}</p></div>
      </header>
      <dl className="stack small" style={{ margin: 0, gap: 6 }}>
        <div className="row-between"><dt className="muted">Route</dt><dd style={{ margin: 0 }}>{r.route}</dd></div>
        <div className="row-between"><dt className="muted">Load</dt><dd style={{ margin: 0 }}>{r.payloadKg} kg</dd></div>
        {r.stages.map((s) => <div key={s.label} className="row-between"><dt className="muted">{s.label}</dt><dd style={{ margin: 0 }}>{stamp(s.at)}</dd></div>)}
        {r.totalTime && <div className="row-between"><dt className="muted">Total time</dt><dd style={{ margin: 0 }}>{r.totalTime}</dd></div>}
      </dl>
      <section aria-label="Evidence"><strong className="small">Evidence</strong>
        <ul className="small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{r.evidence.map((e) => <li key={e.label}>{e.done ? "✓" : "–"} {e.label}</li>)}</ul>
      </section>
      {r.money.length > 0 && <section aria-label="Amounts"><strong className="small">Amounts</strong>
        <dl className="stack small" style={{ margin: "4px 0 0", gap: 4 }}>
          {r.money.map((m) => <div key={m.label} className="row-between"><dt className="muted">{m.label}</dt><dd style={{ margin: 0 }}>${m.amountUsd.toFixed(2)}</dd></div>)}
          {r.netLabel && r.netUsd !== null && <div className="row-between"><dt><strong>{r.netLabel}</strong></dt><dd style={{ margin: 0 }}><strong>${r.netUsd.toFixed(2)}</strong></dd></div>}
        </dl>
        {r.feeNote && <p className="xs muted" style={{ margin: "4px 0 0" }}>{r.feeNote}</p>}
      </section>}
      <p className="xs muted" style={{ margin: 0 }}>Generated from your BackhaulLoop records. It shows the agreed loop price, not a payment confirmation, and is not a tax invoice.</p>
    </article>
  </div>;
}

export function ReceiptPage() {
  return <>
    <PageHead title="Delivery receipt" description="Proof of a finished delivery: when each stage happened, what evidence was recorded and the agreed amounts. Print it or save it as a PDF." />
    <RequireAuth needsProfile={false}>
      <Suspense fallback={<Skeleton h={160} />}><ReceiptView /></Suspense>
    </RequireAuth>
  </>;
}
