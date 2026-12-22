"use client";

import {
  ArrowRight,
  Ban,
  Camera,
  Check,
  Eye,
  Languages,
  Leaf,
  Lock,
  MapPinned,
  PackageCheck,
  Play,
  Repeat2,
  RotateCcw,
  Search,
  SearchX,
  ShieldCheck,
  Truck,
  Unlock,
  Wallet,
  X,
  ArrowDownUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { businessById, businesses, legs, requests, scenario } from "@/lib/demoData";
import { routeLengthMeters } from "@/lib/geo";
import { filterSortLoops, DEFAULT_FILTER, type LoopFilter, type LoopRow } from "@/lib/loopTable";
import { pathFor, project } from "@/lib/mapView";
import { runCooperativeMatch } from "@/lib/matcher";
import { canSeeExact, type Handshake } from "@/lib/privacy";
import { SUPPORTED_LANGS, isLangCode } from "@/lib/translateCore";
import { zoneFor, ZONES } from "@/lib/zones";
import { SIMULATOR_RUN_KEY } from "@/lib/onboarding";
import { useStoredState } from "@/lib/useStoredState";
import type { Loop, MatchResult } from "@/lib/types";
import { Badge, CardHeader, EmptyState, IconChip } from "@/components/ui/primitives";
import { Button } from "@/components/ui/Button";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { useToast } from "@/components/ui/Toast";
import { Kpi } from "@/components/dashboard/Kpi";
import { motion, AnimatePresence } from "framer-motion";
import { MapCanvas } from "./MapCanvas";
import { REASON_TEXT } from "./reasons";

type ViewMode = "rival" | "sender" | "driver";
type Accepts = { sender: boolean; driver: boolean };
type Translation = { text: string; source: "amazon-translate" | "fallback" };

const usd = (n: number) => `$${n.toFixed(2)}`;
const baselineEmptyKm = legs.reduce((s, l) => s + routeLengthMeters(l.route) / 1000, 0);
const STAGES = ["Scanning detour corridors", "Checking route direction", "Scoring cargo safety", "Splitting the savings"];
const MIN_RUN_MS = 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Simulator() {
  const { toast } = useToast();
  const [, markSimulatorRun] = useStoredState(SIMULATOR_RUN_KEY, "");
  const params = useSearchParams();
  const [result, setResult] = useState<MatchResult | null>(null);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(0);
  const [mode, setMode] = useState<ViewMode>("rival");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [accepts, setAccepts] = useState<Record<string, Accepts>>({});
  const [photos, setPhotos] = useState<Record<string, { pickup?: string; delivery?: string }>>({});
  const [closed, setClosed] = useState<Record<string, true>>({});
  const [translations, setTranslations] = useState<Record<string, Translation>>({});
  const [loopFilter, setLoopFilter] = useState<LoopFilter>(DEFAULT_FILTER);
  const autoRan = useRef(false);

  const loops = useMemo(() => result?.loops ?? [], [result]);
  const selected: Loop | undefined = loops.find((l) => l.requestId === selectedId) ?? loops[0];

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), MIN_RUN_MS / STAGES.length);
    return () => clearInterval(id);
  }, [running]);

  const runMatch = useCallback(async (initialSelect?: string | null) => {
    setRunning(true);
    setStage(0);
    setAccepts({});
    setPhotos({});
    setClosed({});
    setLoopFilter(DEFAULT_FILTER);
    let matched: MatchResult;
    try {
      // The pause is deliberate: it lets the matching stages register visually.
      const [res] = await Promise.all([
        fetch("/api/simulate", { cache: "no-store" }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<{ result: MatchResult }>;
        }),
        sleep(MIN_RUN_MS),
      ]);
      matched = res.result;
    } catch {
      // Same engine, run in the browser, so the demo never dead-ends on a flaky network.
      await sleep(MIN_RUN_MS);
      matched = runCooperativeMatch(scenario);
      toast({ tone: "info", title: "Ran in your browser", description: "The matching API was unreachable, so the same engine ran locally." });
    }
    setResult(matched);
    markSimulatorRun("1");
    setSelectedId(initialSelect && matched.loops.some((l) => l.requestId === initialSelect) ? initialSelect : null);
    setRunning(false);
    toast({
      tone: "success",
      title: `Matched ${matched.totals.loops} loops`,
      description: `${usd(matched.totals.dollarsSaved)} saved by senders · ${matched.totals.emptyKmCut.toFixed(1)} empty km put to work`,
    });
  }, [toast, markSimulatorRun]);

  // Deep links (?run=1&loop=<id>) come from the command palette, the Overview modal and the Overview button.
  const runParam = params.get("run");
  const loopParam = params.get("loop");
  useEffect(() => {
    if (runParam !== "1" || autoRan.current) return;
    autoRan.current = true;
    void runMatch(loopParam);
  }, [runParam, loopParam, runMatch]);

  function reset() {
    setResult(null);
    setSelectedId(null);
    setAccepts({});
    setPhotos({});
    setClosed({});
    setLoopFilter(DEFAULT_FILTER);
    toast({ tone: "info", title: "Simulator reset", description: "The five vans are driving home empty again." });
  }

  const accept = (loop: Loop, role: "sender" | "driver") => {
    const current = accepts[loop.requestId] ?? { sender: false, driver: false };
    const next = { ...current, [role]: true };
    setAccepts((a) => ({ ...a, [loop.requestId]: next }));
    const who = businessById(role === "sender" ? loop.senderId : loop.driverId).name;
    if (next.sender && next.driver) {
      toast({ tone: "success", title: "Handshake complete", description: "Both sides accepted, so exact addresses are now unlocked for the driver." });
    } else {
      toast({ tone: "info", title: `${who} accepted`, description: `Waiting for the ${role === "sender" ? "driver" : "sender"} to accept.` });
    }
  };

  const hsFor = (loop: Loop): Handshake => ({
    senderAccepted: accepts[loop.requestId]?.sender ?? false,
    driverAccepted: accepts[loop.requestId]?.driver ?? false,
    matchedDriverId: loop.driverId,
  });

  const rivalId = selected ? (businesses.find((b) => b.id !== selected.senderId && b.id !== selected.driverId)?.id ?? null) : null;
  const viewerId = !selected ? null : mode === "sender" ? selected.senderId : mode === "driver" ? selected.driverId : rivalId;
  const viewer = viewerId ? businessById(viewerId) : null;

  const selectedRequest = selected ? requests.find((r) => r.id === selected.requestId)! : null;
  const unlocked = selected && selectedRequest ? canSeeExact(viewerId, selectedRequest, hsFor(selected)) : false;
  const bothAccepted = selected ? (accepts[selected.requestId]?.sender && accepts[selected.requestId]?.driver) : false;

  const driverLang = selected ? businessById(selected.driverId).lang : "en";
  const translationKey = selected ? `${selected.requestId}:${driverLang}` : "";
  useEffect(() => {
    if (!selected || !selectedRequest || !bothAccepted || translations[translationKey]) return;
    const target = isLangCode(driverLang) ? driverLang : "en";
    let cancelled = false;
    fetch("/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: selectedRequest.handlingNote, target }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Translation) => !cancelled && setTranslations((t) => ({ ...t, [translationKey]: d })))
      .catch(() => !cancelled && setTranslations((t) => ({ ...t, [translationKey]: { text: selectedRequest.handlingNote, source: "fallback" } })));
    return () => {
      cancelled = true;
    };
  }, [selected, selectedRequest, bothAccepted, driverLang, translationKey, translations]);

  const ledger = useMemo(() => {
    const rows = new Map<string, { saved: number; earned: number }>();
    for (const l of loops) {
      if (!closed[l.requestId]) continue;
      const s = rows.get(l.senderId) ?? { saved: 0, earned: 0 };
      s.saved += l.pricing.senderSaves;
      rows.set(l.senderId, s);
      const d = rows.get(l.driverId) ?? { saved: 0, earned: 0 };
      d.earned += l.pricing.driverEarns;
      rows.set(l.driverId, d);
    }
    return [...rows.entries()];
  }, [loops, closed]);

  const spark = useMemo(
    () => loops.reduce<number[]>((acc, l) => [...acc, (acc.at(-1) ?? 0) + l.pricing.senderSaves], []),
    [loops],
  );

  const pooledLegIds = new Set(loops.map((l) => l.legId));
  const zoneBadgeCount = new Map<string, number>();

  function setPhoto(stage: "pickup" | "delivery", file: File | undefined) {
    if (!selected || !file) return;
    if (!file.type.startsWith("image/")) {
      toast({ tone: "error", title: "That isn't an image", description: "Please choose a JPEG, PNG or WebP crate photo." });
      return;
    }
    const url = URL.createObjectURL(file);
    setPhotos((p) => ({ ...p, [selected.requestId]: { ...p[selected.requestId], [stage]: url } }));
    toast({ tone: "success", title: `${stage === "pickup" ? "Pickup" : "Delivery"} photo added`, description: file.name });
  }

  const t = selected ? translations[translationKey] : undefined;

  const loopRows = useMemo<LoopRow[]>(
    () => loops.map((l) => ({ id: l.requestId, zoneFrom: l.zoneFrom, zoneTo: l.zoneTo, payloadKg: requests.find((r) => r.id === l.requestId)!.payloadKg, addedKm: l.addedKm, courier: l.pricing.courierQuote, loopPrice: l.pricing.loopPrice, saves: l.pricing.senderSaves, safety: l.cargoDistance })),
    [loops],
  );
  const shownLoops = useMemo(() => {
    const ids = filterSortLoops(loopRows, loopFilter).map((r) => r.id);
    return ids.map((id) => loops.find((l) => l.requestId === id)!);
  }, [loopRows, loopFilter, loops]);
  const sortMenu: MenuEntry[] = [
    { id: "saves", label: "Most savings", checked: loopFilter.sort === "saves", onSelect: () => setLoopFilter((f) => ({ ...f, sort: "saves", dir: "desc" })) },
    { id: "addedKm", label: "Shortest detour", checked: loopFilter.sort === "addedKm", onSelect: () => setLoopFilter((f) => ({ ...f, sort: "addedKm", dir: "asc" })) },
    { id: "safety", label: "Safest cargo match", checked: loopFilter.sort === "safety", onSelect: () => setLoopFilter((f) => ({ ...f, sort: "safety", dir: "asc" })) },
    { id: "payloadKg", label: "Heaviest load", checked: loopFilter.sort === "payloadKg", onSelect: () => setLoopFilter((f) => ({ ...f, sort: "payloadKg", dir: "desc" })) },
  ];

  return (
    <section aria-label="Live neighbourhood simulator" className="stack-lg">
      <div className="row-between">
        <div className="row">
          <Badge tone="green" dot live>Zero login</Badge>
          <span className="muted small">{businesses.length} businesses · {legs.length} empty return legs · {requests.length} waiting deliveries</span>
        </div>
        <div className="btn-row">
          <Button variant="primary" onClick={() => void runMatch()} loading={running} icon={<Play size={16} />} data-tour="run">
            {running ? "Matching…" : result ? "Run again" : "Run Cooperative Match"}
          </Button>
          {result && !running && <Button variant="ghost" onClick={reset} icon={<RotateCcw size={16} />}>Reset</Button>}
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Saved by senders" value={result?.totals.dollarsSaved ?? 0} format={usd} icon={<Wallet size={16} />} good spark={spark} />
        <Kpi label="Empty km used" value={result?.totals.emptyKmCut ?? 0} format={(n) => `${n.toFixed(1)} km`} icon={<Truck size={16} />} good />
        <Kpi label="CO₂ avoided" value={result?.totals.co2KgAvoided ?? 0} format={(n) => `${n.toFixed(1)} kg`} icon={<Leaf size={16} />} good />
        <Kpi label="Pooled loops" value={result?.totals.loops ?? 0} format={(n) => String(Math.round(n))} icon={<Repeat2 size={16} />} />
      </div>

      <div className="sim-layout">
        <div className="stack">
          <div className="map-wrap">
            {running && (
              <div className="map-overlay" role="status" aria-live="polite">
                <div className="panel">
                  <span className="spinner" style={{ fontSize: 22, color: "var(--brand)" }} aria-hidden="true" />
                  <ul className="stage-list">
                    {STAGES.map((s, i) => (
                      <li key={s} data-state={i < stage ? "done" : i === stage ? "active" : "todo"}>
                        {i < stage ? <Check size={15} /> : <span className="status-dot" style={{ margin: "0 3px" }} />}
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            <MapCanvas label="Map of five neighbourhood businesses, their empty return routes and waiting deliveries">
              {legs.map((leg) => {
                const pooled = result ? pooledLegIds.has(leg.id) : false;
                return (
                  <path key={leg.id} d={pathFor(leg.route)} className={pooled ? "leg-pooled" : "leg-empty"}>
                    <title>{`${businessById(leg.ownerId).name} return trip ${pooled ? "(pooled)" : "(empty)"}`}</title>
                  </path>
                );
              })}

              {requests.map((r) => {
                const loop = loops.find((l) => l.requestId === r.id);
                const hs: Handshake = loop ? hsFor(loop) : { senderAccepted: false, driverAccepted: false, matchedDriverId: null };
                const visible = result !== null && canSeeExact(viewerId, r, hs);
                const color = businessById(r.ownerId).color;
                if (visible) {
                  const [px, py] = project(r.pickup);
                  const [dx, dy] = project(r.dropoff);
                  return (
                    <g key={r.id}>
                      <line className="ship" x1={px} y1={py} x2={dx} y2={dy} stroke={color} />
                      <rect x={px - 0.11} y={py - 0.11} width={0.22} height={0.22} rx={0.04} fill={color} stroke="var(--map-halo)" strokeWidth={0.04}>
                        <title>{`Pickup: ${r.pickupLabel}`}</title>
                      </rect>
                      <circle cx={dx} cy={dy} r={0.13} fill="var(--map-halo)" stroke={color} strokeWidth={0.06}>
                        <title>{`Drop-off: ${r.dropoffLabel}`}</title>
                      </circle>
                    </g>
                  );
                }
                const zFrom = zoneFor(r.pickup);
                const slot = zoneBadgeCount.get(zFrom) ?? 0;
                zoneBadgeCount.set(zFrom, slot + 1);
                const center = ZONES.find((z) => z.label === zFrom)!.center;
                const [zx, zy] = project(center);
                return (
                  <g key={r.id} className="badge-pill" transform={`translate(${zx} ${zy - 0.45 + slot * 0.38})`}>
                    <rect x={-0.95} y={-0.16} width={1.9} height={0.32} rx={0.1} />
                    <Lock x={-0.82} y={-0.1} width={0.2} height={0.2} strokeWidth={2.4} />
                    <text x={0.08} y={0.06}>{`${zFrom} → ${zoneFor(r.dropoff)}`}</text>
                  </g>
                );
              })}

              {businesses.map((b) => {
                const leg = legs.find((l) => l.ownerId === b.id)!;
                const end = project(leg.route[leg.route.length - 1]);
                return (
                  <g key={b.id}>
                    <circle cx={end[0]} cy={end[1]} r={0.23} fill={b.color} stroke="var(--map-halo)" strokeWidth={0.05} />
                    <text x={end[0]} y={end[1] + 0.08} textAnchor="middle" fontSize={0.22} fontWeight={700} fill="#fff">{b.name[0]}</text>
                    <title>{`${b.name} (home depot)`}</title>
                  </g>
                );
              })}
            </MapCanvas>
            <div className="map-legend" aria-hidden="true">
              <span><i /> Empty return leg</span>
              <span><i className="g" /> Pooled loop</span>
              <span><Lock size={13} /> Zone-level only</span>
              <span><Unlock size={13} /> Exact pins appear once unlocked</span>
            </div>
          </div>
          {!result && (
            <div className="info">
              <MapPinned size={18} />
              <span>
                Five businesses are driving home empty: <b>{baselineEmptyKm.toFixed(1)} km</b> of empty return legs across the neighbourhood. Press <b>Run Cooperative Match</b> to pool them.
              </span>
            </div>
          )}
        </div>

        <div className="stack sticky-col">
          {!result && (
            <div className="card">
              <CardHeader icon={<IconChip><ShieldCheck size={17} /></IconChip>} title="What happens when you run it" sub="Four checks per request, in Postgres order" />
              <ol className="stack small muted" style={{ paddingLeft: "1.1rem", margin: 0, gap: 8 }}>
                <li><b>Corridor:</b> pickup and drop-off must sit inside each driver&apos;s detour limit.</li>
                <li><b>Direction</b> (<code>ST_LineLocatePoint</code>): anything needing backtracking is rejected.</li>
                <li><b>Cargo safety</b> (pgvector): fragile florals never ride with compost.</li>
                <li><b>Privacy:</b> savings are split fairly and rivals only ever see zone labels.</li>
              </ol>
            </div>
          )}

          {result && (
            <>
              <div className="card">
                <CardHeader icon={<IconChip><Repeat2 size={17} /></IconChip>} title={`Pooled loops (${shownLoops.length}${shownLoops.length !== loops.length ? ` of ${loops.length}` : ""})`} sub="Select a loop to inspect its handshake" />
                <div className="toolbar" style={{ marginBottom: 12 }}>
                  <div className="field-search" style={{ flexBasis: 150 }}>
                    <Search size={15} aria-hidden="true" />
                    <input type="search" aria-label="Search pooled loops" placeholder="Zone or kg…" value={loopFilter.query} onChange={(e) => setLoopFilter((f) => ({ ...f, query: e.target.value }))} />
                    {loopFilter.query && <button type="button" className="clear" aria-label="Clear search" onClick={() => setLoopFilter((f) => ({ ...f, query: "" }))}><X size={14} /></button>}
                  </div>
                  <Dropdown
                    label="Sort pooled loops"
                    items={sortMenu}
                    align="end"
                    width={210}
                    trigger={(p) => <button type="button" className="chip" {...p}><ArrowDownUp size={13} aria-hidden="true" />Sort</button>}
                  />
                </div>
                <div className="stack" style={{ gap: 10 }}>
                  <AnimatePresence initial={false} mode="popLayout">
                    {shownLoops.map((l) => {
                      const req = requests.find((r) => r.id === l.requestId)!;
                      return (
                        <motion.button
                          key={l.requestId}
                          layout
                          className="loop"
                          aria-pressed={selected?.requestId === l.requestId}
                          onClick={() => setSelectedId(l.requestId)}
                          initial={{ opacity: 0, scale: 0.97 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          whileHover={{ y: -2 }}
                          whileTap={{ scale: 0.99 }}
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        >
                          <div className="title">
                            <span className="route">{l.zoneFrom} <ArrowRight size={14} /> {l.zoneTo}</span>
                            <span className="faint small" style={{ marginLeft: "auto" }}>+{l.addedKm.toFixed(1)} km</span>
                          </div>
                          <div className="meta">
                            <span>{req.payloadKg} kg</span>
                            <span>courier <b>{usd(l.pricing.courierQuote)}</b></span>
                            <span>loop <b>{usd(l.pricing.loopPrice)}</b></span>
                            <span>saves <b style={{ color: "var(--brand)" }}>{usd(l.pricing.senderSaves)}</b></span>
                          </div>
                          <div className="checks">
                            <Badge tone="green"><Check size={12} />Corridor {l.pickupDetourM}/{l.dropoffDetourM} m</Badge>
                            <Badge tone="green"><Check size={12} />No backtracking</Badge>
                            <Badge tone="green"><Check size={12} />Cargo-safe {l.cargoDistance.toFixed(2)}</Badge>
                            {closed[l.requestId] && <Badge tone="dark"><PackageCheck size={12} />Delivered</Badge>}
                          </div>
                        </motion.button>
                      );
                    })}
                  </AnimatePresence>
                  {shownLoops.length === 0 && (
                    <EmptyState icon={<SearchX size={18} />} title="No loops match" action={<Button size="sm" onClick={() => setLoopFilter(DEFAULT_FILTER)}>Clear search</Button>}>
                      Try a zone like “Zone B” or a weight like “18 kg”.
                    </EmptyState>
                  )}
                </div>
              </div>

              {selected && selectedRequest && (
                <div className="card stack">
                  <CardHeader icon={<IconChip tone="violet">{unlocked ? <Unlock size={17} /> : <Lock size={17} />}</IconChip>} title="Blind privacy handshake" sub="Enforced by Postgres row-level security" />
                  <div className="seg" role="group" aria-label="Who is looking?">
                    <button aria-pressed={mode === "rival"} onClick={() => setMode("rival")}><Eye size={14} />Rival</button>
                    <button aria-pressed={mode === "sender"} onClick={() => setMode("sender")}>Sender</button>
                    <button aria-pressed={mode === "driver"} onClick={() => setMode("driver")}>Driver</button>
                  </div>
                  <div className="row small">
                    <span className="muted">Viewing as <b style={{ color: "var(--text)" }}>{viewer?.name ?? "a visitor"}</b></span>
                    {unlocked ? <Badge tone="green"><Unlock size={12} />Unlocked by RLS</Badge> : <Badge tone="red"><Lock size={12} />Locked: zone labels only</Badge>}
                  </div>

                  {unlocked ? (
                    <div className="callout" style={{ display: "block" }}>
                      <div><b>Pickup</b> · {selectedRequest.pickupLabel}</div>
                      <div><b>Drop-off</b> · {selectedRequest.dropoffLabel}</div>
                    </div>
                  ) : (
                    <div className="note-box">
                      <b>{selected.zoneFrom} → {selected.zoneTo}</b> · {selectedRequest.payloadKg} kg · {usd(selected.pricing.loopPrice)} split
                      <small>Pickup, drop-off and handling note stay hidden until both sides accept.</small>
                    </div>
                  )}

                  <div className="btn-row">
                    <Button size="sm" variant={accepts[selected.requestId]?.sender ? "default" : "primary"} disabled={accepts[selected.requestId]?.sender} icon={accepts[selected.requestId]?.sender ? <Check size={14} /> : undefined}
                      onClick={() => accept(selected, "sender")}>
                      Accept as {businessById(selected.senderId).name}
                    </Button>
                    <Button size="sm" variant={accepts[selected.requestId]?.driver ? "default" : "primary"} disabled={accepts[selected.requestId]?.driver} icon={accepts[selected.requestId]?.driver ? <Check size={14} /> : undefined}
                      onClick={() => accept(selected, "driver")}>
                      Accept as {businessById(selected.driverId).name}
                    </Button>
                  </div>
                </div>
              )}

              {selected && selectedRequest && bothAccepted && (
                <div className="card stack">
                  <CardHeader icon={<IconChip tone="blue"><Languages size={17} /></IconChip>} title="Multilingual handoff" sub={`Driver language: ${isLangCode(driverLang) ? SUPPORTED_LANGS[driverLang] : driverLang}`} />
                  <div className="note-box">
                    {t ? t.text : <span className="skeleton line" style={{ display: "block", width: "70%" }} />}
                    <small>
                      Original: “{selectedRequest.handlingNote}”
                      {t && <> · via {t.source === "amazon-translate" ? "Amazon Translate" : "offline phrasebook (Translate unavailable)"}</>}
                    </small>
                  </div>
                  <div className="grid-2">
                    <div>
                      <label htmlFor="photo-pickup"><Camera size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Pickup crate photo</label>
                      <input id="photo-pickup" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto("pickup", e.target.files?.[0])} />
                    </div>
                    <div>
                      <label htmlFor="photo-delivery"><Camera size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Delivery crate photo</label>
                      <input id="photo-delivery" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto("delivery", e.target.files?.[0])} />
                    </div>
                  </div>
                  <div className="grid-2">
                    {(["pickup", "delivery"] as const).map((s) => {
                      const src = photos[selected.requestId]?.[s];
                      return src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={s} src={src} alt={`${s} crate condition`} className="page-img" />
                      ) : null;
                    })}
                  </div>
                  <Button variant="primary" disabled={closed[selected.requestId] || !photos[selected.requestId]?.pickup || !photos[selected.requestId]?.delivery}
                    icon={<PackageCheck size={16} />} onClick={() => {
                      setClosed((c) => ({ ...c, [selected.requestId]: true }));
                      toast({ tone: "success", title: "Loop closed", description: `Credited ${usd(selected.pricing.senderSaves)} to ${businessById(selected.senderId).name} and ${usd(selected.pricing.driverEarns)} to ${businessById(selected.driverId).name}.` });
                    }}>
                    {closed[selected.requestId] ? "Loop closed" : "Close the loop & credit both ledgers"}
                  </Button>
                  <p className="small faint" style={{ margin: 0 }}>In the signed-in flow the photos upload to Amazon S3 through a presigned URL and are recorded by the database.</p>
                </div>
              )}

              <div className="card">
                <CardHeader icon={<IconChip tone="amber"><Wallet size={17} /></IconChip>} title="Monthly Savings Ledger" sub="Credited when a loop is closed" />
                {ledger.length === 0 ? (
                  <EmptyState icon={<Wallet size={18} />} title="No credits yet">Close a loop to credit both businesses.</EmptyState>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>Business</th><th className="num">Saved</th><th className="num">Earned</th></tr></thead>
                      <tbody>
                        {ledger.map(([id, v]) => (
                          <tr key={id}><td>{businessById(id).name}</td><td className="num">{usd(v.saved)}</td><td className="num">{usd(v.earned)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {result.unmatched.length > 0 && (
                <div className="card stack">
                  <CardHeader icon={<IconChip tone="red"><Ban size={17} /></IconChip>} title="Blocked, and why that is the point" sub="Safety rules refused these requests" />
                  {result.unmatched.map((u) => {
                    const req = requests.find((r) => r.id === u.requestId)!;
                    const reason = u.primary ? REASON_TEXT[u.primary.reason] : { title: "No compatible van", why: "No return trip passes near this request." };
                    return (
                      <div key={u.requestId} className="blocked">
                        <Ban size={16} style={{ color: "var(--danger)", marginTop: 2 }} />
                        <div>
                          <strong>{businessById(req.ownerId).name} · {zoneFor(req.pickup)} → {zoneFor(req.dropoff)}</strong>
                          <span className="why">{reason.title}: {u.primary?.detail ?? reason.why}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
