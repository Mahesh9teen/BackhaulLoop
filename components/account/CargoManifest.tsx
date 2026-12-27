"use client";

import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { errMessage } from "./errors";

interface Leg { id: string; depart_at: string; booking_locked: boolean }
interface Compartment { id: string; label: string; kind: string; capacity_kg: number; capacity_m3: number }
interface Manifest {
  booking_locked: boolean;
  compartments: Compartment[];
  stops: Array<{ request_id: string; stage: string; eta: string; done_at: string; zone: string; issue: string | null }>;
  loads: Array<{ request_id: string; zone_from: string; zone_to: string; payload_kg: number; volume_m3: number | null; compartment_id: string | null; status: string }>;
}
export function CargoManifest() {
  const { refreshKey } = useAccount();
  const [legs, setLegs] = useState<Leg[]>([]);
  const [selected, setSelected] = useState("");
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const result = await backend().from("return_legs").select("id,depart_at,booking_locked").order("created_at", { ascending: false }).limit(100);
      if (active) {
        if (result.error) setError(errMessage(result.error));
        else setLegs((result.data ?? []) as Leg[]);
      }
    }
    void load().catch((err) => { if (active) setError(errMessage(err)); });
    return () => { active = false; };
  }, [refreshKey]);
  async function show(id: string) {
    const result = await backend().rpc("cargo_manifest", { p_leg_id: id });
    if (result.error) throw result.error;
    if (!result.data) throw new Error("The backend did not return a manifest.");
    setManifest(result.data as Manifest);
  }
  async function submit(e: FormEvent<HTMLFormElement>, add: boolean) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(null);
    try {
      if (add) {
        const result = await backend().rpc("add_cargo_compartment", { p_leg_id: selected, p_label: String(data.get("label")).trim(),
          p_kind: String(data.get("kind")), p_capacity_kg: Number(data.get("kg")), p_capacity_m3: Number(data.get("m3")) });
        if (result.error) throw result.error;
      }
      await show(selected);
      if (add) form.reset();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <section className="card stack">
    <h2 className="card-title">Compartment setup and pooled manifest</h2>
    <p className="small muted">Configure physically separate bays before the first reservation, then save a route template to reuse them. Every bay needs known kg/m³ limits. Chilled bays also require a chilled-capable vehicle. These are operator declarations, not safety certification.</p>
    <form className="stack" onSubmit={(e) => void submit(e, false)}>
      <div className="field"><label htmlFor="manifest-leg">Your return trip</label><select id="manifest-leg" value={selected} onChange={(e) => { setSelected(e.target.value); setManifest(null); setError(null); }} required><option value="" disabled>Choose a trip</option>{legs.map((l) => <option key={l.id} value={l.id}>Departs {new Date(l.depart_at).toLocaleString()} · {l.booking_locked ? "started" : "not started"} · #{l.id.slice(0, 4)}</option>)}</select></div>
      <div><Button loading={busy} disabled={!selected}>Refresh pooled manifest</Button></div>
    </form>
    {error && <div className="alert" role="alert">{error}</div>}
    <form className="stack" onSubmit={(e) => void submit(e, true)}>
      <div className="grid-2">
        <div className="field"><label htmlFor="bay-label">Bay label</label><input id="bay-label" name="label" maxLength={80} required /></div>
        <div className="field"><label htmlFor="bay-kind">Bay type</label><select id="bay-kind" name="kind"><option value="ambient">Ambient</option><option value="chilled">Chilled</option></select></div>
        <div className="field"><label htmlFor="bay-kg">Bay capacity (kg)</label><input id="bay-kg" name="kg" type="number" min={0.1} max={2000} step={0.1} required /></div>
        <div className="field"><label htmlFor="bay-m3">Bay capacity (m³)</label><input id="bay-m3" name="m3" type="number" min={0.001} max={100} step={0.001} required /></div>
      </div>
      <div><Button loading={busy} disabled={!selected || manifest?.booking_locked || !!manifest?.loads.length}>Add separate compartment</Button></div>
    </form>
    {manifest && <div className="stack">
      <p className="small muted">Current planned route, including every pooled stop, handling, off-route travel and pickup waiting. Maximum 20 deliveries. No live traffic or navigation guarantee; new bookings stop after the first pickup.</p>
      {manifest.compartments.map((c) => <div key={c.id} className="note-box small">{c.label} · {c.kind} · {c.capacity_kg} kg / {c.capacity_m3} m³</div>)}
      {manifest.loads.map((r) => <div key={r.request_id} className="note-box small">{r.request_id.slice(0, 8)} · {r.zone_from} to {r.zone_to} · {r.payload_kg} kg / {r.volume_m3 ?? "unknown"} m³ · {manifest.compartments.find((c) => c.id === r.compartment_id)?.label ?? "Unconfigured bay"} · {r.status}</div>)}
      {manifest.stops.map((s) => <div key={`${s.request_id}-${s.stage}`} className="note-box small">{s.stage} · {s.request_id.slice(0, 8)} · {s.zone} · arrival {new Date(s.eta).toLocaleString()} · handling ends {new Date(s.done_at).toLocaleString()}{s.issue && <span className="badge red">{s.issue.replaceAll("_", " ")}</span>}</div>)}
      {!manifest.loads.length && <p className="small muted">No active reserved loads on this trip.</p>}
    </div>}
  </section>;
}
