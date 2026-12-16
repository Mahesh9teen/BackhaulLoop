"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Eye, Lock, PackageSearch, Repeat2, Search, SearchX, Unlock, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { backend } from "@/lib/backend";
import { CardHeader, EmptyState, IconChip, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";
import { CancelLoopButton } from "./CancelLoopButton";
import { HandoffChecks } from "./HandoffChecks";
import { DeliveryTracking } from "./DeliveryTracking";
import { assertPhotoMetadata } from "@/lib/handoffEvidence";

interface RequestRow {
  id: string;
  zone_from: string;
  zone_to: string;
  payload_kg: number;
  handling_note: string;
  handshake_status: "pending" | "proposed" | "accepted_by_both" | "delivered" | "cancelled";
  cancellation_reason: string | null;
  matched_leg_id: string | null;
  owner_id: string;
  sender_accepted: boolean;
  driver_accepted: boolean;
  loop_price_usd: number | null;
  handoff_pickup_key: string | null;
  handoff_dropoff_key: string | null;
  require_verified_photos: boolean;
  require_loading_check: boolean;
  require_recipient_code: boolean;
  loading_checked: boolean;
  estimated_pickup_at: string | null;
  estimated_delivery_at: string | null;
}
interface Candidate {
  leg_id: string;
  cargo_distance: number;
  added_km: number;
  courier_quote: number;
  loop_price: number;
  sender_saves: number;
  pickup_detour_m: number;
  dropoff_detour_m: number;
  remaining_capacity_kg: number;
  estimated_pickup_at: string;
  estimated_delivery_at: string;
}
interface MatchDiagnostics { checked: number; matches: Candidate[]; rejections: Array<{ reason: string; count: number }> }
const MATCH_REASONS: Record<string, string> = {
  expired_departure: "Departure already passed", pickup_detour: "Pickup outside detour limit",
  dropoff_detour: "Drop-off outside detour limit", backtracking: "Pickup/drop-off would backtrack",
  capacity: "Insufficient spare capacity", vehicle_cargo: "Vehicle lacks required cargo capabilities",
  pooled_cargo: "Cargo conflicts with an existing load", economics: "No positive modelled price split",
  pickup_window: "Estimated pickup misses its window", delivery_deadline: "Estimated delivery misses its deadline",
  pooled_schedule: "Would break another reserved delivery's timing", volume_unknown: "Known cargo volume required",
  volume_capacity: "Insufficient van volume", compartment: "No suitable bay with enough kg/m³ capacity",
  route_started: "Trip already started", stop_limit: "Trip reached its 20-delivery planning limit",
};
interface Incoming {
  request_id: string;
  zone_from: string;
  zone_to: string;
  payload_kg: number;
  loop_price_usd: number;
  added_km: number;
  driver_accepted: boolean;
  handshake_status: string;
}
interface BoardRow { id: string; zone_from: string; zone_to: string; payload_kg: number; handshake_status: string; mine: boolean }

const STATUS_BADGE: Record<string, string> = { pending: "amber", proposed: "amber", accepted_by_both: "green", delivered: "dark", cancelled: "red" };
const STATUS_FILTERS: Array<{ key: "all" | RequestRow["handshake_status"]; label: string }> = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "proposed", label: "Proposed" },
  { key: "accepted_by_both", label: "Accepted" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

export function MyLoops({ userId, lang, refreshKey }: { userId: string; lang: string; refreshKey: number }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | RequestRow["handshake_status"]>("all");
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [candidates, setCandidates] = useState<Record<string, Candidate[]>>({});
  const [diagnostics, setDiagnostics] = useState<Record<string, MatchDiagnostics>>({});
  const [translated, setTranslated] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingHandoffs, setPendingHandoffs] = useState<Record<string, { stage: "pickup" | "delivery"; key: string }>>({});

  const load = useCallback(async () => {
    try {
      const [r, i, b, checks] = await Promise.all([
        backend().from("delivery_requests").select("id,zone_from,zone_to,payload_kg,handling_note,handshake_status,matched_leg_id,owner_id,sender_accepted,driver_accepted,loop_price_usd,handoff_pickup_key,handoff_dropoff_key,require_verified_photos,require_loading_check,require_recipient_code,cancellation_reason,estimated_pickup_at,estimated_delivery_at").order("created_at", { ascending: false }),
        backend().rpc("my_incoming_proposals"),
        backend().rpc("request_board"),
        backend().from("loading_checks").select("request_id"),
      ]);
      if (r.error) throw r.error;
      if (i.error) throw i.error;
      if (b.error) throw b.error;
      if (checks.error) throw checks.error;
      const checked = new Set((checks.data ?? []).map((item: { request_id: string }) => item.request_id));
      setRows(((r.data ?? []) as RequestRow[]).map((item) => ({ ...item, loading_checked: checked.has(item.id) })));
      setIncoming((i.data ?? []) as Incoming[]);
      setBoard((b.data ?? []) as BoardRow[]);
      setError(null);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    // Mount/refresh load: state is only set after the awaited requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  const fail = (title: string, err: unknown) => {
    const message = errMessage(err);
    setError(message);
    toast({ tone: "error", title, description: message });
  };

  async function act(key: string, fn: () => PromiseLike<{ error: unknown }>, done?: string) {
    setBusy(key);
    setError(null);
    try {
      const { error: err } = await fn();
      if (err) throw err;
      if (done) toast({ tone: "success", title: done });
      await load();
    } catch (err) {
      fail("That didn't go through", err);
    } finally {
      setBusy(null);
    }
  }

  async function findMatches(id: string) {
    setBusy(`find-${id}`);
    setError(null);
    try {
      const { data, error: err } = await backend().rpc("match_diagnostics_for_request", { p_request_id: id });
      if (err) throw err;
      if (!data) throw new Error("The backend did not return match diagnostics.");
      const report = data as MatchDiagnostics;
      const found = report.matches;
      setCandidates((c) => ({ ...c, [id]: found }));
      setDiagnostics((current) => ({ ...current, [id]: report }));
      toast({ tone: found.length ? "success" : "info", title: found.length ? `${found.length} safe corridor${found.length === 1 ? "" : "s"} found` : "No safe corridor right now", description: found.length ? "Propose one to start the blind handshake." : "Forward-only, cargo-safe legs will show up here." });
    } catch (err) {
      fail("Couldn't search for matches", err);
    } finally {
      setBusy(null);
    }
  }

  async function translate(r: RequestRow) {
    setBusy(`tr-${r.id}`);
    try {
      const token = (await backend().auth.getSession()).data?.session?.access_token;
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text: r.handling_note, target: lang }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Translate failed");
      setTranslated((t) => ({ ...t, [r.id]: data.text ?? r.handling_note }));
      toast({ tone: "success", title: "Handling note translated" });
    } catch (err) {
      fail("Couldn't translate the note", err);
    } finally {
      setBusy(null);
    }
  }

  async function saveHandoff(id: string, stage: "pickup" | "delivery", key: string) {
    const session = await backend().auth.getSession();
    const token = session.data?.session?.access_token;
    if (!token) throw new Error("Your session expired. Sign in again.");
    const response = await fetch("/api/handoff", { method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ requestId: id, stage, key }) });
    const result = await response.json() as { status?: string; error?: string };
    if (!response.ok || !result.status) throw new Error(result.error ?? "No handoff confirmation returned.");
    setPendingHandoffs((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    const delivered = result.status === "delivered";
    toast({ tone: "success", title: delivered ? "Delivered" : stage === "delivery" ? "Delivery evidence saved" : "Pickup photo verified",
      description: delivered ? "Both ledgers were credited exactly once." : stage === "delivery" ? "Awaiting recipient code. No ledger credit yet." : "Uploaded object metadata verified in Amazon S3." });
    await load();
  }

  async function retryHandoff(id: string) {
    const pending = pendingHandoffs[id];
    if (!pending) return;
    setBusy(`photo-${id}`);
    setError(null);
    try {
      await saveHandoff(id, pending.stage, pending.key);
    } catch (err) {
      fail("Couldn't confirm the handoff", err);
    } finally { setBusy(null); }
  }

  async function uploadPhoto(r: RequestRow, stage: "pickup" | "delivery", file: File | undefined) {
    if (!file) return;
    setBusy(`photo-${r.id}`);
    setError(null);
    try {
      assertPhotoMetadata({ ContentLength: file.size, ContentType: file.type, ETag: "pre-upload" });
      const session = await backend().auth.getSession();
      const token = session.data?.session?.access_token;
      if (!token) throw new Error("Your session expired. Sign in again.");
      const presign = await fetch("/api/handoff", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId: r.id, stage, contentType: file.type, sizeBytes: file.size }),
      });
      const p = (await presign.json()) as { key?: string; uploadUrl?: string; error?: string };
      if (!presign.ok || !p.uploadUrl || !p.key) throw new Error(p.error ?? "Could not prepare the upload");
      const put = await fetch(p.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file });
      if (!put.ok) throw new Error("The photo upload to Amazon S3 failed");
      const photoKey = p.key;
      setPendingHandoffs((current) => ({ ...current, [r.id]: { stage, key: photoKey } }));
      await saveHandoff(r.id, stage, photoKey);
    } catch (err) {
      fail("Photo upload failed", err);
    } finally {
      setBusy(null);
    }
  }

  function handoffControls(r: RequestRow) {
    const pending = pendingHandoffs[r.id] && (
      <div className="callout small">
        Photo uploaded; database confirmation may not have reached this tab. Retry with the same photo key without another upload. Keep this tab open until confirmed.
        <div className="btn-row"><button type="button" className="btn small primary" disabled={!!busy} onClick={() => retryHandoff(r.id)}>Retry handoff confirmation</button></div>
      </div>
    );
    if (r.handshake_status !== "accepted_by_both") return pending;
    return <div className="stack">
      <DeliveryTracking id={r.id} driver={r.owner_id !== userId} />
      <HandoffChecks id={r.id} driver={r.owner_id !== userId} loadingRequired={r.require_loading_check} loadingChecked={r.loading_checked}
        codeRequired={r.require_recipient_code} evidenceSaved={!!r.handoff_dropoff_key} onChanged={load} />
      {pending || (!r.handoff_dropoff_key && <PhotoPicker r={r} stage={r.handoff_pickup_key ? "delivery" : "pickup"}
        busy={!!busy || (!r.handoff_pickup_key && r.require_loading_check && !r.loading_checked)} onPick={uploadPhoto} />)}
    </div>;
  }

  const mineAll = useMemo(() => rows.filter((r) => r.owner_id === userId), [rows, userId]);
  const mine = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mineAll.filter(
      (r) =>
        (status === "all" || r.handshake_status === status) &&
        (!q || `${r.zone_from} ${r.zone_to} ${r.handling_note} ${r.payload_kg} kg`.toLowerCase().includes(q)),
    );
  }, [mineAll, query, status]);
  const countFor = (key: (typeof STATUS_FILTERS)[number]["key"]) => (key === "all" ? mineAll.length : mineAll.filter((r) => r.handshake_status === key).length);
  const driving = rows.filter((r) => r.owner_id !== userId);

  if (!loaded) {
    return (
      <div className="stack" aria-busy="true" aria-label="Loading your loops">
        {[0, 1].map((i) => (
          <div key={i} className="card stack">
            <div className="row" style={{ flexWrap: "nowrap" }}><Skeleton h={34} w={34} /><div className="stack" style={{ gap: 8, flex: 1 }}><Skeleton h={16} w="40%" /><Skeleton h={12} w="62%" /></div></div>
            <Skeleton h={78} />
            <Skeleton h={78} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="stack">
      {error && <div className="alert" role="alert">{error}</div>}

      <div className="card stack">
        <CardHeader icon={<IconChip><PackageSearch size={17} /></IconChip>} title="My delivery requests" sub="Find safe corridors, propose a loop, accept, then log crate photos" />
        {mineAll.length > 0 && (
          <div className="toolbar">
            <div className="field-search">
              <Search size={15} aria-hidden="true" />
              <input type="search" aria-label="Search my requests" placeholder="Search zone, note or weight…" value={query} onChange={(e) => setQuery(e.target.value)} />
              {query && <button type="button" className="clear" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}
            </div>
            <div className="row" style={{ gap: 6 }} role="group" aria-label="Filter by status">
              {STATUS_FILTERS.map((s) => (
                <button key={s.key} type="button" className="chip" aria-pressed={status === s.key} onClick={() => setStatus(s.key)}>
                  {s.label} <span className="count">{countFor(s.key)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {mineAll.length === 0 && <EmptyState icon={<PackageSearch size={18} />} title="Nothing posted yet">Post a delivery from the Deliveries page and it will appear here.</EmptyState>}
        {mineAll.length > 0 && mine.length === 0 && (
          <EmptyState icon={<SearchX size={18} />} title="No requests match">
            Try another status or clear the search.
          </EmptyState>
        )}
        <AnimatePresence initial={false}>
        {mine.map((r) => (
          <motion.div key={r.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: "spring", stiffness: 420, damping: 34 }} className="loop" style={{ cursor: "default" }}>
            <div className="title">{r.zone_from} → {r.zone_to} · {r.payload_kg} kg <span className={`badge ${STATUS_BADGE[r.handshake_status]}`}>{r.handshake_status.replaceAll("_", " ")}</span></div>
            <div className="meta"><span>{r.handling_note}</span>{r.loop_price_usd != null && <span>loop price ${r.loop_price_usd}</span>}</div>
            {r.estimated_pickup_at && r.estimated_delivery_at && <p className="small muted">Booked estimate: pickup {new Date(r.estimated_pickup_at).toLocaleString()} · delivery {new Date(r.estimated_delivery_at).toLocaleString()}. Not a live arrival prediction.</p>}
            <div className="btn-row">
              {r.handshake_status === "pending" && (
                <button className="btn small" disabled={busy === `find-${r.id}`} onClick={() => findMatches(r.id)}>Find safe matches</button>
              )}
              {r.handshake_status === "proposed" && !r.sender_accepted && (
                <button className="btn small primary" disabled={!!busy} onClick={() => act(`acc-${r.id}`, () => backend().rpc("accept_loop", { p_request_id: r.id }), "You accepted the loop")}>Accept Loop</button>
              )}
              {r.handshake_status === "proposed" && r.sender_accepted && <span className="muted small">Waiting for the driver to accept…</span>}
              {!["delivered", "cancelled"].includes(r.handshake_status) && !r.handoff_pickup_key && <CancelLoopButton requestId={r.id} disabled={!!busy || !!pendingHandoffs[r.id]} onCancelled={() => { setCandidates((current) => ({ ...current, [r.id]: [] })); void load(); }} />}
            </div>
            {r.cancellation_reason && <p className="small">Cancelled: {r.cancellation_reason}</p>}
            {r.handshake_status === "pending" && diagnostics[r.id] && <div className="note-box small">
              Checked {diagnostics[r.id].checked} open legs in your matching network; showing up to 10 safe matches. Rejection reasons can overlap.
              {diagnostics[r.id].rejections.map((rejection) => <div key={rejection.reason}>{MATCH_REASONS[rejection.reason] ?? rejection.reason}: {rejection.count}</div>)}
              {diagnostics[r.id].checked === 0 && <div>No open legs in this network from another eligible business. Expired/closed legs and other private networks are not alternatives you can book.</div>}
            </div>}
            {(r.handshake_status === "pending" ? candidates[r.id] ?? [] : []).map((c) => (
              <div key={c.leg_id} className="callout small" style={{ marginTop: "0.5rem" }}>
                Safe corridor found · +{c.added_km} km · cargo match {c.cargo_distance.toFixed(2)} · you pay ${c.loop_price} (courier ${c.courier_quote}, save ${c.sender_saves})
                <p>Checks passed: forward direction, vehicle/pool cargo compatibility, {c.remaining_capacity_kg} kg spare capacity, pickup detour {c.pickup_detour_m} m / drop-off {c.dropoff_detour_m} m and requested time bounds.</p>
                <p>Estimated pickup {new Date(c.estimated_pickup_at).toLocaleString()} · delivery {new Date(c.estimated_delivery_at).toLocaleString()}. Prices and timing are modelled; booking and acceptance recheck eligibility.</p>
                <div style={{ marginTop: 6 }}>
                  <button className="btn small primary" disabled={!!busy} onClick={() => act(`prop-${r.id}`, () => backend().rpc("propose_loop", { p_request_id: r.id, p_leg_id: c.leg_id }), "Proposal sent. Addresses stay hidden until both accept")}>Propose this loop</button>
                </div>
              </div>
            ))}
            {r.handshake_status === "pending" && candidates[r.id]?.length === 0 && <p className="muted small">No safe, forward-only corridor right now.</p>}
            {handoffControls(r)}
          </motion.div>
        ))}
        </AnimatePresence>
      </div>

      <div className="card stack">
        <CardHeader icon={<IconChip tone="violet"><Repeat2 size={17} /></IconChip>} title="Loops I'm driving" sub="Proposals on your empty return legs" />
        {incoming.length === 0 && driving.length === 0 && <EmptyState icon={<Repeat2 size={18} />} title="No proposals yet">Proposals on your return legs show up here, with zones and earnings only.</EmptyState>}
        {incoming.map((p) => (
          <div key={p.request_id} className="loop" style={{ cursor: "default" }}>
            <div className="title">{p.zone_from} → {p.zone_to} · {p.payload_kg} kg</div>
            <div className="meta"><span>you earn ${p.loop_price_usd}</span><span>+{p.added_km} km</span><span className="badge amber">addresses locked until both accept</span></div>
            {!p.driver_accepted && <button className="btn small primary" disabled={!!busy} onClick={() => act(`dacc-${p.request_id}`, () => backend().rpc("accept_loop", { p_request_id: p.request_id }), "You accepted the loop.")}>Accept Loop</button>}
            {p.handshake_status === "proposed" && <CancelLoopButton requestId={p.request_id} disabled={!!busy} onCancelled={() => void load()} />}
          </div>
        ))}
        {driving.map((r) => (
          <div key={r.id} className="callout small">
            <strong><Unlock size={14} style={{ verticalAlign: -2 }} /> Unlocked by RLS:</strong> handling note “{translated[r.id] ?? r.handling_note}”
            <div className="btn-row" style={{ marginTop: 6 }}>
              <button className="btn small ghost" disabled={busy === `tr-${r.id}`} onClick={() => translate(r)}>Translate to my language</button>
            </div>
            {handoffControls(r)}
            {r.handshake_status === "accepted_by_both" && !r.handoff_pickup_key && <CancelLoopButton requestId={r.id} disabled={!!busy || !!pendingHandoffs[r.id]} onCancelled={() => void load()} />}
          </div>
        ))}
      </div>

      <div className="card stack">
        <CardHeader icon={<IconChip tone="blue"><Eye size={17} /></IconChip>} title="Neighbourhood board" sub="What a rival sees: zone labels only" />
        {board.length === 0 && <EmptyState icon={<Eye size={18} />} title="No open requests">The neighbourhood board is empty right now.</EmptyState>}
        {board.map((b) => (
          <div key={b.id} className="note-box small"><Lock size={13} style={{ verticalAlign: -2 }} /> {b.zone_from} → {b.zone_to} · {b.payload_kg} kg {b.mine && <span className="badge dark">yours</span>}</div>
        ))}
      </div>
    </div>
  );
}

function PhotoPicker({ r, stage, busy, onPick }: { r: RequestRow; stage: "pickup" | "delivery"; busy: boolean; onPick: (r: RequestRow, s: "pickup" | "delivery", f: File | undefined) => void }) {
  return (
    <div className="field" style={{ marginTop: "0.6rem" }}>
      <label htmlFor={`photo-${r.id}`}>{stage === "pickup" ? "Pickup" : "Delivery"} crate photo → Amazon S3</label>
      <input id={`photo-${r.id}`} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy} onChange={(e) => onPick(r, stage, e.target.files?.[0])} />
    </div>
  );
}
