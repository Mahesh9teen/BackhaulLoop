"use client";

import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { PILOT_ALTERNATIVES, summarizePilot, type PilotObservation } from "@/lib/pilotComparison";
import { downloadCsv } from "@/components/ui/downloadCsv";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "@/components/account/errors";

interface Delivery { id: string; zone_from: string; zone_to: string }

export function PilotComparisons() {
  const { user } = useAccount();
  const [rows, setRows] = useState<PilotObservation[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  useEffect(() => {
    let active = true;
    async function load() {
      if (!user) return;
      try {
        const [observations, requests] = await Promise.all([
          backend().from("pilot_observations").select("id,request_id,alternative,baseline_basis,baseline_cost_usd,loop_cost_usd,on_time,repeat_customer,source_ref").order("created_at", { ascending: false }).limit(200),
          backend().from("delivery_requests").select("id,zone_from,zone_to").eq("owner_id", user.id).eq("handshake_status", "delivered").order("delivered_at", { ascending: false }).limit(200),
        ]);
        if (observations.error) throw observations.error;
        if (requests.error) throw requests.error;
        const normalized = ((observations.data ?? []) as PilotObservation[]).map((row) => ({ ...row, baseline_cost_usd: Number(row.baseline_cost_usd), loop_cost_usd: Number(row.loop_cost_usd) }));
        summarizePilot(normalized);
        if (active) { setRows(normalized); setDeliveries((requests.data ?? []) as Delivery[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
      finally { if (active) setLoaded(true); }
    }
    void load();
    return () => { active = false; };
  }, [user, version]);
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setError(null);
    try {
      const result = await backend().rpc("record_pilot_observation", {
        p_request_id: String(data.get("request")), p_alternative: String(data.get("alternative")), p_baseline_basis: String(data.get("basis")),
        p_baseline_cost_usd: Number(data.get("baseline")), p_loop_cost_usd: Number(data.get("actual")),
        p_repeat_customer: data.get("repeat") === "on", p_source_ref: String(data.get("source")).trim(),
      });
      if (result.error) throw result.error;
      form.reset(); setVersion((v) => v + 1);
      toast({ tone: "success", title: "Pilot comparison recorded", description: "The saved record is immutable; keep its underlying evidence privately." });
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  const summary = summarizePilot(rows);
  const available = deliveries.filter((delivery) => !rows.some((row) => row.request_id === delivery.id));
  const rate = (value: number | null) => value === null ? "Unknown" : `${(100 * value).toFixed(1)}%`;
  function exportRows() {
    try {
      downloadCsv("backhaulloop-pilot.csv",
        ["Request ID", "Alternative", "Baseline evidence", "Baseline USD", "Actual loop USD", "On time", "Paid repeat delivery"],
        rows.map((row) => [row.request_id, PILOT_ALTERNATIVES[row.alternative], row.baseline_basis, row.baseline_cost_usd, row.loop_cost_usd, row.on_time === null ? "unknown" : String(row.on_time), String(row.repeat_customer)]));
      toast({ tone: "success", title: "Pilot export prepared" });
    } catch (err) { setError(errMessage(err)); }
  }
  return <section className="card stack">
    <h2 className="card-title">Real-pilot alternative comparisons</h2>
    <p className="small muted">Record actual paid loop costs for your delivered requests, not modelled ledger prices. Compare equivalent distance, payload, handling and service windows. Keep invoices/quotes privately and enter only anonymised references. One immutable observation per delivery; no prefilled customer evidence. Latest 200 observations/deliveries.</p>
    {error && <div className="alert" role="alert">{error}. Any displayed data is the last loaded snapshot. <button type="button" className="btn small" onClick={() => setVersion((v) => v + 1)}>Reload comparisons</button></div>}
    {!loaded && <p role="status">Loading pilot comparisons...</p>}
    <div className="note-box small">
      {rows.length} recorded deliveries · {summary.invoiceCount} invoice comparisons · invoice cost difference ${summary.invoiceDelta.toFixed(2)} ({rate(summary.invoiceSavingRate)})
      <br />Quoted baseline difference ${summary.quoteDelta.toFixed(2)} — not realised savings.
      <br />On time: {rate(summary.onTimeRate)} across {summary.deadlineCount} deliveries with recorded deadlines · paid repeat delivery share: {rate(summary.repeatRate)}.
    </div>
    <p className="small muted">Invoice comparisons are manually supplied, not independently verified or causal proof. Reliability excludes missing deadlines; repeat share counts deliveries, not unique-customer retention. Negative differences remain visible.</p>
    <form className="stack" onSubmit={(e) => void record(e)}>
      <div className="field"><label htmlFor="pilot-request">Your delivered request</label><select id="pilot-request" name="request" defaultValue="" required><option value="" disabled>Choose completed work without a comparison</option>{available.map((delivery) => <option key={delivery.id} value={delivery.id}>{delivery.zone_from} → {delivery.zone_to} · {delivery.id.slice(0, 8)}</option>)}</select></div>
      <div className="grid-2">
        <div className="field"><label htmlFor="pilot-alternative">Compared alternative</label><select id="pilot-alternative" name="alternative">{Object.entries(PILOT_ALTERNATIVES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="field"><label htmlFor="pilot-basis">Comparable baseline evidence</label><select id="pilot-basis" name="basis"><option value="quote">Quote — hypothetical cost difference</option><option value="invoice">Invoice — comparable actual alternative delivery</option></select></div>
        {[["baseline", "Comparable alternative cost (USD)"], ["actual", "Actual paid loop cost (USD)"]].map(([name, label]) => <div className="field" key={name}><label htmlFor={`pilot-${name}`}>{label}</label><input id={`pilot-${name}`} name={name} type="number" min={0} max={100000} step={0.01} required /></div>)}
      </div>
      <div className="field"><label htmlFor="pilot-source">Anonymised evidence references / comparability notes</label><input id="pilot-source" name="source" maxLength={300} required placeholder="PILOT-01 / INVOICE-02; equivalent route, payload and handling" /></div>
      <label className="small"><input type="checkbox" name="repeat" /> This delivery was a paid repeat use, supported by my private records</label>
      <div className="btn-row"><Button variant="primary" loading={busy} disabled={!loaded || !!error || available.length === 0}>Record immutable comparison</Button><Button type="button" disabled={!loaded || !!error || rows.length === 0} onClick={exportRows}>Export loaded pilot CSV</Button></div>
    </form>
    <div className="table-wrap"><table className="table"><thead><tr><th>Request</th><th>Alternative</th><th>Evidence</th><th>Baseline / paid loop</th><th>On time</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.request_id.slice(0, 8)}</td><td>{PILOT_ALTERNATIVES[row.alternative]}</td><td>{row.baseline_basis}</td><td>${row.baseline_cost_usd.toFixed(2)} / ${row.loop_cost_usd.toFixed(2)}</td><td>{row.on_time === null ? "Unknown" : row.on_time ? "Yes" : "No"}</td></tr>)}</tbody></table></div>
  </section>;
}
