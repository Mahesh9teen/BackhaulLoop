"use client";

import { Truck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { CardHeader, IconChip } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { VEHICLE_PRESETS } from "@/lib/presets";
import { SUPPORTED_LANGS } from "@/lib/translateCore";
import type { VehicleType } from "@/lib/types";
import { errMessage } from "./errors";

export interface Profile {
  user_id: string;
  business_name: string;
  vehicle_type: VehicleType;
  preferred_lang: string;
}

export function ProfileForm({ userId, profile, suggestedName, onSaved }: { userId: string; profile: Profile | null; suggestedName?: string; onSaved: () => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const row = {
      business_name: String(f.get("business_name")).trim(),
      vehicle_type: String(f.get("vehicle_type")),
      preferred_lang: String(f.get("preferred_lang")),
    };
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const { error: err } = profile
        ? await backend().from("producer_profiles").update(row).eq("user_id", userId)
        : await backend().from("producer_profiles").insert(row);
      if (err) throw err;
      setSaved(true);
      toast({ tone: "success", title: "Fleet DNA saved", description: `${row.business_name} · ${VEHICLE_PRESETS[row.vehicle_type as VehicleType]?.label ?? row.vehicle_type}` });
      onSaved();
    } catch (err) {
      setError(errMessage(err));
      toast({ tone: "error", title: "Couldn't save your profile", description: errMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} style={{ maxWidth: 640 }}>
      <CardHeader icon={<IconChip><Truck size={17} /></IconChip>} title="Fleet DNA" sub="Your vehicle decides which cargo it can safely carry on a return leg." />
      {error && <div className="alert" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
      <div className="field">
        <label htmlFor="business_name">Business name</label>
        <input id="business_name" name="business_name" defaultValue={profile?.business_name ?? suggestedName} minLength={2} maxLength={80} required />
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="vehicle_type">Vehicle</label>
          <select id="vehicle_type" name="vehicle_type" defaultValue={profile?.vehicle_type ?? "ambient_van"}>
            {Object.entries(VEHICLE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="preferred_lang">Driver language</label>
          <select id="preferred_lang" name="preferred_lang" defaultValue={profile?.preferred_lang ?? "en"}>
            {Object.entries(SUPPORTED_LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>
      <div className="btn-row">
        <Button variant="primary" loading={busy}>{busy ? "Saving…" : "Save profile"}</Button>
        {saved && <span className="badge green" role="status">Saved</span>}
      </div>
    </form>
  );
}
