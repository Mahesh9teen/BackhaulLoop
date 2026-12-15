"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { deliveryPlanTimes } from "@/lib/deliveryPlans";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";

interface Source { id: string; zone_from: string; zone_to: string }
interface Template { id: string; name: string }

export function DeliveryPlans({ onPosted }: { onPosted: () => void }) {
  const { user, refreshKey } = useAccount();
  const { toast } = useToast();
  const [sources, setSources] = useState<Source[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const retry = useRef<{ signature: string; key: string } | null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [r, t] = await Promise.all([
          backend().from("delivery_requests").select("id,zone_from,zone_to").eq("owner_id", user?.id ?? "").order("created_at", { ascending: false }).limit(100),
          backend().from("delivery_templates").select("id,name").order("created_at", { ascending: false }).limit(100),
        ]);
        if (r.error) throw r.error;
        if (t.error) throw t.error;
        if (active) { setSources((r.data ?? []) as Source[]); setTemplates((t.data ?? []) as Template[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
    }
    void load();
    return () => { active = false; };
  }, [user?.id, refreshKey, version]);
  async function submit(e: FormEvent<HTMLFormElement>, save: boolean) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(null);
    try {
      const args = save ? { p_request_id: String(data.get("source")), p_name: String(data.get("name")).trim() } : (() => {
        const [start, end, due] = deliveryPlanTimes(String(data.get("start")), String(data.get("end")), String(data.get("due")), Date.now());
        const id = String(data.get("template"));
        const signature = JSON.stringify([id, start, end, due]);
        if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
        return { p_template_id: id, p_pickup_start: start, p_pickup_end: end, p_due: due, p_post_key: retry.current.key };
      })();
      const result = await backend().rpc(save ? "save_delivery_template" : "post_delivery_template", args);
      if (result.error) throw result.error;
      toast({ tone: "success", title: save ? "Delivery plan saved" : "New delivery posted from plan" });
      if (!save) { retry.current = null; onPosted(); }
      form.reset(); setVersion((v) => v + 1);
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <section className="card stack">
    <h2 className="card-title">Reusable delivery plans</h2>
    <p className="small muted">Private snapshots of your locations, cargo, loading/photo/code requirements and matching network. Each new delivery needs your explicit confirmation and a future window. No unattended recurring jobs. Latest 100 plans/requests.</p>
    {error && <div className="alert" role="alert">{error} <button type="button" className="btn small" onClick={() => setVersion((v) => v + 1)}>Reload delivery plans</button></div>}
    <form className="stack" onSubmit={(e) => void submit(e, true)}>
      <div className="field"><label htmlFor="plan-source">Source delivery</label><select id="plan-source" name="source" defaultValue="" required><option value="" disabled>Choose your delivery</option>{sources.map((r) => <option key={r.id} value={r.id}>{r.id.slice(0, 8)} · {r.zone_from} to {r.zone_to}</option>)}</select></div>
      <div className="field"><label htmlFor="plan-name">Plan name</label><input id="plan-name" name="name" maxLength={80} required /></div>
      <div><Button loading={busy} disabled={!sources.length}>Save delivery plan</Button></div>
    </form>
    <form className="stack" onSubmit={(e) => void submit(e, false)}>
      <div className="field"><label htmlFor="delivery-plan">Saved delivery plan</label><select id="delivery-plan" name="template" defaultValue="" required><option value="" disabled>Choose a plan</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      <div className="grid-2">{[["start", "New pickup opening"], ["end", "New pickup closing"], ["due", "New delivery deadline"]].map(([name, label]) => <div className="field" key={name}><label htmlFor={`plan-${name}`}>{label} (local time)</label><input id={`plan-${name}`} name={name} type="datetime-local" required /></div>)}</div>
      <p className="small muted">If confirmation fails, retry unchanged values in this tab to avoid duplicates. A changed window or a successful new submission creates a new posting key.</p>
      <div><Button variant="primary" loading={busy} disabled={!templates.length}>Confirm and post new delivery</Button></div>
    </form>
  </section>;
}
