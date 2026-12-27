"use client";

import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";

interface Template { id: string; name: string; capacity_kg: number; max_detour_meters: number; cooperative_id: string | null }
interface Leg { id: string; created_at: string; status: string }

export function SavedRoutes({ onPosted }: { onPosted: () => void }) {
  const { refreshKey } = useAccount();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [legs, setLegs] = useState<Leg[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [t, l] = await Promise.all([
          backend().from("route_templates").select("id,name,capacity_kg,max_detour_meters,cooperative_id").order("created_at", { ascending: false }).limit(100),
          backend().from("return_legs").select("id,created_at,status").order("created_at", { ascending: false }).limit(100),
        ]);
        if (t.error) throw t.error;
        if (l.error) throw l.error;
        if (active) { setTemplates((t.data ?? []) as Template[]); setLegs((l.data ?? []) as Leg[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
    }
    void load();
    return () => { active = false; };
  }, [refreshKey, version]);
  async function submit(e: FormEvent<HTMLFormElement>, action: "save" | "post") {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(null);
    try {
      const result = action === "save"
        ? await backend().rpc("save_route_template", { p_leg_id: String(data.get("leg")), p_name: String(data.get("name")).trim() })
        : await backend().rpc("post_route_template", { p_template_id: String(data.get("template")), p_depart_at: new Date(String(data.get("depart"))).toISOString() });
      if (result.error) throw result.error;
      toast({ tone: "success", title: action === "save" ? "Route template saved" : "Return trip posted from template" });
      form.reset(); setVersion((v) => v + 1);
      if (action === "post") onPosted();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <section className="card stack">
    <h2 className="card-title">Saved route templates</h2>
    <p className="small muted">Save one of your posted routes, then reuse its geometry, capacity, detour and cargo settings with a fresh departure. These are snapshots: save a new template if your vehicle or requirements change. Latest 100 templates/trips.</p>
    <p className="small muted">New templates also preserve estimated speed and the public/private matching network. Reposting a private template requires current membership; it never falls back to public.</p>
    <p className="small muted">New snapshots also preserve volume capacity and configured compartments. Set up bays before saving; older templates remain unconfigured.</p>
    {error && <div className="alert" role="alert">{error} <button className="btn small" type="button" onClick={() => setVersion((v) => v + 1)}>Reload templates</button></div>}
    <form className="stack" onSubmit={(e) => void submit(e, "save")}>
      <div className="field"><label htmlFor="template-leg">Source return trip</label><select id="template-leg" name="leg" defaultValue="" required><option value="" disabled>Choose your posted trip</option>{legs.map((leg) => <option key={leg.id} value={leg.id}>Posted {new Date(leg.created_at).toLocaleString()} · {leg.status} · #{leg.id.slice(0, 4)}</option>)}</select></div>
      <div className="field"><label htmlFor="template-name">Template name</label><input id="template-name" name="name" maxLength={80} required /></div>
      <div><Button loading={busy} disabled={legs.length === 0}>Save route template</Button></div>
    </form>
    <form className="stack" onSubmit={(e) => void submit(e, "post")}>
      <div className="field"><label htmlFor="saved-template">Saved template</label><select id="saved-template" name="template" defaultValue="" required><option value="" disabled>Choose a template</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.capacity_kg} kg · {t.max_detour_meters} m detour · {t.cooperative_id ? "private network" : "public"}</option>)}</select></div>
      <div className="field"><label htmlFor="template-depart">New departure (local time)</label><input id="template-depart" name="depart" type="datetime-local" required /></div>
      <div><Button variant="primary" loading={busy} disabled={templates.length === 0}>Post saved route</Button></div>
    </form>
  </section>;
}
