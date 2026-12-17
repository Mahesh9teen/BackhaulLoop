"use client";

import { PackagePlus, Route as RouteIcon } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { CardHeader, IconChip } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { offsetKm } from "@/lib/geo";
import { type MapPt, routeIssue } from "@/lib/canvas";
import { project, unproject } from "@/lib/mapView";
import { CARGO_PRESETS, VEHICLE_PRESETS } from "@/lib/presets";
import type { VehicleType } from "@/lib/types";
import { lineWkt, pointWkt, vectorLiteral } from "@/lib/wkt";
import { CanvasEditor } from "../canvas/CanvasEditor";
import { errMessage } from "./errors";
import { CooperativePicker } from "./Cooperatives";
import { CorridorRadarPreview, type RadarTripInput } from "./CorridorRadar";
import { FeasibilityPreview, type FeasibilityInput } from "./FeasibilityPreview";
import { CargoCopilot } from "./CargoCopilot";
import type { CargoAdvice } from "@/lib/aiCargo";

const SAMPLE_ROUTE: MapPt[] = [offsetKm(1.6, 3.3), offsetKm(4.0, 2.9), offsetKm(6.4, 2.1), offsetKm(8.6, 1.6)].map((p) => project(p));

type Fields = Record<string, string>;
const readFields = (form: HTMLFormElement): Fields => {
  const fields: Fields = {};
  for (const [name, value] of new FormData(form)) if (typeof value === "string") fields[name] = value;
  return fields;
};
const inRange = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
const isoOrNull = (local: string | undefined) => (local ? new Date(local).toISOString() : null);
const optionalNumber = (value: string | undefined) => (value ? Number(value) : null);

function useSubmit(onDone: () => void, successTitle: string, errorTitle: string) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  async function run(fn: () => PromiseLike<{ error: unknown }>, successDescription?: string) {
    setBusy(true);
    setError(null);
    setOk(false);
    try {
      const { error: err } = await fn();
      if (err) throw err;
      setOk(true);
      toast({ tone: "success", title: successTitle, description: successDescription });
      onDone();
    } catch (err) {
      setError(errMessage(err));
      toast({ tone: "error", title: errorTitle, description: errMessage(err) });
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, ok, run };
}

export function PostLeg({ vehicle, onPosted }: { vehicle: VehicleType; onPosted: () => void }) {
  const [points, setPoints] = useState<MapPt[]>([]);
  const { busy, error, ok, run } = useSubmit(onPosted, "Return trip posted", "Couldn't post your return trip");
  const preset = VEHICLE_PRESETS[vehicle];
  const issue = routeIssue(points);

  const [defaultDepart] = useState(() => {
    const date = new Date(Date.now() + 3_600_000);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [fields, setFields] = useState<Fields>(() => ({ detour: "800", capacity: String(preset.capacityKg), depart: defaultDepart, speed: "30" }));

  const radarTrip = useMemo<RadarTripInput | null>(() => {
    const detour = Number(fields.detour), capacity = Number(fields.capacity), speed = Number(fields.speed), volume = optionalNumber(fields.volume);
    if (issue || !fields.depart || !inRange(detour, 50, 3000) || !inRange(capacity, 0.1, 2000) || !inRange(speed, 5, 100) || (volume !== null && !inRange(volume, 0.001, 100))) return null;
    return {
      route: lineWkt(points.map(([x, y]) => unproject(x, y))), maxDetourMeters: detour, capacityKg: capacity, cargoProfile: vectorLiteral(preset.profile),
      departAt: new Date(fields.depart).toISOString(), averageSpeedKph: speed, capacityM3: volume, cooperativeId: fields.cooperative || null,
    };
  }, [fields, points, issue, preset]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (issue) return;
    void run(() =>
      backend().from("return_legs").insert({
        route: lineWkt(points.map(([x, y]) => unproject(x, y))),
        max_detour_meters: Number(f.get("detour")),
        capacity_kg: Number(f.get("capacity")),
        capacity_m3: f.get("volume") ? Number(f.get("volume")) : null,
        cargo_profile: vectorLiteral(preset.profile),
        depart_at: new Date(String(f.get("depart"))).toISOString(),
        average_speed_kph: Number(f.get("speed")),
        cooperative_id: f.get("cooperative") || null,
        instant_match: f.get("instant") === "on",
      }),
      f.get("instant") === "on" ? "Waiting deliveries that opted into instant matching and fit this route are proposed to you now." : undefined,
    );
  }

  return (
    <form className="card stack" onSubmit={submit} onChange={(e) => setFields(readFields(e.currentTarget))}>
      <CardHeader icon={<IconChip><RouteIcon size={17} /></IconChip>} title="Post your empty return trip" sub="Draw the road home with the pen. Drag points to adjust, grab the line to add one, Ctrl + scroll to zoom." />
      <CanvasEditor mode="route" label="Return route canvas" sampleRoute={SAMPLE_ROUTE} onChange={(d) => setPoints(d.route)} />
      <div className="grid-2">
        <div className="field">
          <label htmlFor="detour">Max detour (metres)</label>
          <input id="detour" name="detour" type="number" min={50} max={3000} step={50} defaultValue={800} required />
        </div>
        <div className="field">
          <label htmlFor="capacity">Spare capacity (kg)</label>
          <input id="capacity" name="capacity" type="number" min={1} max={2000} defaultValue={preset.capacityKg} required />
        </div>
      </div>
      <div className="field">
        <label htmlFor="depart">Departure</label>
        <input id="depart" name="depart" type="datetime-local" defaultValue={defaultDepart} required />
      </div>
      <div className="field"><label htmlFor="leg-volume">Spare volume (m³, optional)</label><input id="leg-volume" name="volume" type="number" min={0.001} max={100} step={0.001} /><span className="small muted">If set, every load must have known volume. Configure separate bays below before reservations.</span></div>
      <div className="field"><label htmlFor="speed">Estimated average speed (km/h)</label><input id="speed" name="speed" type="number" min={5} max={100} step={0.01} defaultValue={30} required /><span className="small muted">Used for the whole pooled route, including handling and waiting; not live traffic.</span></div>
      <CooperativePicker id="leg-cooperative" />
      <label className="small"><input name="instant" type="checkbox" /> Offer this trip to waiting deliveries immediately. Leave unchecked if you still need to set up separate bays: bays cannot be added once a delivery is attached. Nothing is final until both businesses accept.</label>
      <CorridorRadarPreview trip={radarTrip} />
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="btn-row">
        <Button variant="primary" loading={busy} disabled={!!issue}>{busy ? "Posting…" : "Post return leg"}</Button>
        {ok && <span className="badge green" role="status">Posted</span>}
        {issue && points.length === 0 && <span className="muted small">{issue}</span>}
      </div>
    </form>
  );
}

export function PostRequest({ onPosted }: { onPosted: () => void }) {
  const [pickup, setPickup] = useState<MapPt | null>(null);
  const [dropoff, setDropoff] = useState<MapPt | null>(null);
  const [cargo, setCargo] = useState("bread");
  const [note, setNote] = useState(CARGO_PRESETS.bread.note);
  // Traits the user confirmed from the cargo copilot replace the preset profile until reverted.
  const [custom, setCustom] = useState<CargoAdvice | null>(null);
  const profile = custom ? custom.profile : CARGO_PRESETS[cargo].profile;
  const [fields, setFields] = useState<Fields>({ payload: "15", handling: "10", compartment: "any" });
  const { busy, error, ok, run } = useSubmit(onPosted, "Delivery posted", "Couldn't post your delivery");

  const feasibility = useMemo<FeasibilityInput | null>(() => {
    const payload = Number(fields.payload), handling = Number(fields.handling), volume = optionalNumber(fields.volume);
    const start = fields["pickup-start"], end = fields["pickup-end"];
    if (!pickup || !dropoff || !inRange(payload, 0.5, 2000) || !inRange(handling, 0, 120) || (volume !== null && !inRange(volume, 0.001, 100))) return null;
    if (Boolean(start) !== Boolean(end) || (start && end && new Date(start) > new Date(end))) return null;
    if (fields.due && end && new Date(end) > new Date(fields.due)) return null;
    return {
      pickup: pointWkt(unproject(...pickup)), dropoff: pointWkt(unproject(...dropoff)), payloadKg: payload, cargoProfile: vectorLiteral(profile),
      volumeM3: volume, requiredCompartment: fields.compartment || "any", pickupWindowStart: isoOrNull(start), pickupWindowEnd: isoOrNull(end),
      deliveryDueAt: isoOrNull(fields.due), handlingMinutes: handling, cooperativeId: fields.cooperative || null,
    };
  }, [fields, pickup, dropoff, profile]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pickup || !dropoff) return;
    const f = new FormData(e.currentTarget);
    void run(() =>
      backend().from("delivery_requests").insert({
        pickup: pointWkt(unproject(...pickup)),
        dropoff: pointWkt(unproject(...dropoff)),
        payload_kg: Number(f.get("payload")),
        volume_m3: f.get("volume") ? Number(f.get("volume")) : null,
        required_compartment: String(f.get("compartment")),
        require_verified_photos: f.get("verified") === "on",
        require_loading_check: f.get("loading") === "on",
        require_recipient_code: f.get("recipient") === "on",
        instant_match: f.get("instant") === "on",
        handling_note: note.trim(),
        cargo_profile: vectorLiteral(profile),
        ...(f.get("due") ? { delivery_due_at: new Date(String(f.get("due"))).toISOString() } : {}),
        pickup_window_start: f.get("pickup-start") ? new Date(String(f.get("pickup-start"))).toISOString() : null,
        pickup_window_end: f.get("pickup-end") ? new Date(String(f.get("pickup-end"))).toISOString() : null,
        handling_minutes: Number(f.get("handling")),
        cooperative_id: f.get("cooperative") || null,
      }),
      f.get("instant") === "on" ? "If a safe trip exists you will be notified; nothing is final until both businesses accept." : undefined,
    );
  }

  return (
    <form className="card stack" onSubmit={submit} onChange={(e) => setFields(readFields(e.currentTarget))}>
      <CardHeader icon={<IconChip tone="amber"><PackagePlus size={17} /></IconChip>} title="Post a delivery" sub="Drop pin A for the pickup, then B for the drop-off. Drag pins to adjust. Rivals only ever see zone labels." />
      <CanvasEditor mode="pins" label="Pickup and drop-off canvas" onChange={(d) => { setPickup(d.pickup); setDropoff(d.dropoff); }} />
      <div className="grid-2">
        <div className="field">
          <label htmlFor="cargo">Cargo</label>
          <select id="cargo" value={cargo} onChange={(e) => { setCargo(e.target.value); setNote(CARGO_PRESETS[e.target.value].note); setCustom(null); }}>
            {Object.entries(CARGO_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="payload">Payload (kg)</label>
          <input id="payload" name="payload" type="number" min={0.5} max={2000} step={0.5} defaultValue={15} required />
        </div>
      </div>
      <CargoCopilot applied={custom} onApply={(advice) => { setCustom(advice); setNote(advice.handlingNote); }} onRevert={() => { setCustom(null); setNote(CARGO_PRESETS[cargo].note); }} />
      <div className="grid-2">
        <div className="field"><label htmlFor="request-volume">Cargo volume (m³, optional)</label><input id="request-volume" name="volume" type="number" min={0.001} max={100} step={0.001} /><span className="small muted">Required for matching volume-limited trips or configured bays; unknown volume is not zero.</span></div>
        <div className="field"><label htmlFor="request-compartment">Required separate bay</label><select id="request-compartment" name="compartment"><option value="any">Any compatible bay / legacy unconfigured trip</option><option value="ambient">Separate ambient bay</option><option value="chilled">Separate chilled bay</option></select></div>
      </div>
      <div className="stack">
        <label className="small"><input name="verified" type="checkbox" defaultChecked /> Require server-verified uploaded photo objects (always required with recipient code)</label>
        <label className="small"><input name="loading" type="checkbox" defaultChecked /> Require driver loading checklist before pickup</label>
        <label className="small"><input name="recipient" type="checkbox" defaultChecked /> Require recipient code before delivery completion / ledger credit</label>
        <span className="small muted">Selected by default for new deliveries; existing requests keep their original workflow. Share codes privately with the recipient. Photos/checklists/codes are evidence, not safety or identity certification.</span>
        <label className="small"><input name="instant" type="checkbox" defaultChecked /> Match instantly: propose the best safe trip the moment one exists (when I post, or when a driver posts a fitting trip). Nothing is final and no address unlocks until both businesses accept.</label>
      </div>
      <div className="field">
        <label htmlFor="due">Agreed delivery deadline (optional, local time)</label>
        <input id="due" name="due" type="datetime-local" />
        <span className="muted small">Matching, booking and acceptance reject an estimated missed deadline. Confirm real scheduling with your driver; these are estimates, not guaranteed arrivals.</span>
      </div>
      <div className="grid-2">
        <div className="field"><label htmlFor="pickup-start">Pickup window opens (optional, local time)</label><input id="pickup-start" name="pickup-start" type="datetime-local" /></div>
        <div className="field"><label htmlFor="pickup-end">Pickup window closes (optional, local time)</label><input id="pickup-end" name="pickup-end" type="datetime-local" /></div>
      </div>
      <div className="field"><label htmlFor="handling">Handling time at each stop (minutes)</label><input id="handling" name="handling" type="number" min={0} max={120} defaultValue={10} required /><span className="small muted">Supply both pickup bounds or neither. Early arrival waits for opening; pickup completion and drop-off handling count towards the delivery deadline.</span></div>
      <CooperativePicker id="request-cooperative" />
      <FeasibilityPreview input={feasibility} />
      <div className="field">
        <label htmlFor="note">Handling note (translated for the driver)</label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} required />
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="btn-row">
        <Button variant="primary" loading={busy} disabled={!pickup || !dropoff}>{busy ? "Posting…" : "Post delivery request"}</Button>
        {ok && <span className="badge green" role="status">Posted</span>}
      </div>
    </form>
  );
}
