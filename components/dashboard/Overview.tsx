"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownUp,
  ArrowRight,
  Ban,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ListFilter,
  LogIn,
  Play,
  Radar,
  Repeat2,
  RotateCcw,
  SearchX,
  ServerCog,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AreaChart, BarChart } from "@/components/charts/Charts";
import { Donut } from "@/components/charts/Donut";
import { REASON_TEXT } from "@/components/reasons";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button, ButtonLink } from "@/components/ui/Button";
import { downloadCsv } from "@/components/ui/downloadCsv";
import { Dropdown, type MenuEntry } from "@/components/ui/Dropdown";
import { Modal } from "@/components/ui/Modal";
import { Badge, CardHeader, EmptyState, IconChip, PageHead, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { formatUsd } from "@/lib/chartMath";
import { businessById, legs, requests, scenario } from "@/lib/demoData";
import { routeLengthMeters } from "@/lib/geo";
import { cumulative, DEFAULT_FILTER, filterSortLoops, zonesOf, type LoopFilter, type LoopRow, type MetricKey, type SortKey } from "@/lib/loopTable";
import { runCooperativeMatch } from "@/lib/matcher";
import type { Loop } from "@/lib/types";
import { zoneFor } from "@/lib/zones";
import { GettingStarted } from "./GettingStarted";
import { ContactNudge } from "@/components/account/ContactCard";
import { ImpactCard } from "./ImpactCard";
import { LiveDeliveries } from "./LiveDeliveries";

type Health = { state: "loading" } | { state: "up" | "down" | "unconfigured"; detail: string; checkedAt?: string };

const METRICS: Record<MetricKey, { label: string; title: string; color: string; fmt: (n: number) => string; pick: (l: Loop) => number }> = {
  saved: { label: "Saved by senders", title: "Sender savings", color: "var(--chart-1)", fmt: (n) => `$${Math.round(n * 100) / 100}`, pick: (l) => l.pricing.senderSaves },
  km: { label: "Empty km used", title: "Empty km put to work", color: "var(--chart-3)", fmt: (n) => `${Math.round(n * 10) / 10} km`, pick: (l) => l.loadedKm },
  co2: { label: "CO₂ avoided", title: "CO₂ avoided", color: "var(--chart-4)", fmt: (n) => `${Math.round(n * 100) / 100} kg`, pick: (l) => l.co2KgAvoided },
  loops: { label: "Pooled loops", title: "Loops pooled", color: "var(--chart-2)", fmt: (n) => String(Math.round(n)), pick: () => 1 },
};

const SORTS: Array<{ key: SortKey; label: string; defaultDir: "asc" | "desc" }> = [
  { key: "saves", label: "Sender savings", defaultDir: "desc" },
  { key: "loopPrice", label: "Loop price", defaultDir: "desc" },
  { key: "payloadKg", label: "Payload", defaultDir: "desc" },
  { key: "addedKm", label: "Detour", defaultDir: "asc" },
  { key: "safety", label: "Cargo safety", defaultDir: "asc" },
];
const METRIC_TABS: MetricKey[] = ["saved", "km", "co2", "loops"];

function SortTh({ sortKey, children, f, onSort, numeric = true }: { sortKey: SortKey; children: string; f: LoopFilter; onSort: (k: SortKey) => void; numeric?: boolean }) {
  const active = f.sort === sortKey;
  return (
    <th className={numeric ? "num" : undefined} aria-sort={active ? (f.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="th-sort" onClick={() => onSort(sortKey)}>
        {children}
        <motion.span animate={{ rotate: active && f.dir === "asc" ? 180 : 0, opacity: active ? 1 : 0.35 }} style={{ display: "inline-flex" }}>
          <ChevronDown size={13} aria-hidden="true" />
        </motion.span>
      </button>
    </th>
  );
}


export function Overview() {
  const router = useRouter();
  const { toast } = useToast();
  const { user, profile, ledger, ready, configured } = useAccount();
  const result = useMemo(() => runCooperativeMatch(scenario), []);
  const [health, setHealth] = useState<Health>({ state: "loading" });
  const [metric, setMetric] = useState<MetricKey>("saved");
  const [filter, setFilter] = useState<LoopFilter>(DEFAULT_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health", { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json()) as { ok: boolean; backend: string; checkedAt: string };
        if (cancelled) return;
        if (d.backend === "not_configured") setHealth({ state: "unconfigured", detail: "No Amplify backend attached", checkedAt: d.checkedAt });
        else setHealth({ state: d.ok ? "up" : "down", detail: d.ok ? "Database reachable" : `Backend ${d.backend}`, checkedAt: d.checkedAt });
      })
      .catch(() => !cancelled && setHealth({ state: "down", detail: "Health check failed" }));
    return () => {
      cancelled = true;
    };
  }, []);

  const baselineKm = legs.reduce((s, l) => s + routeLengthMeters(l.route) / 1000, 0);
  const departOf = (legId: string) => legs.find((l) => l.id === legId)?.departLabel ?? "";
  const ordered = useMemo(() => [...result.loops].sort((a, b) => departOf(a.legId).localeCompare(departOf(b.legId))), [result.loops]);
  const m = METRICS[metric];
  const areaData = useMemo(() => {
    const cum = cumulative(ordered.map(METRICS[metric].pick));
    return ordered.map((l, i) => ({ label: departOf(l.legId).replace(/^\w+\s/, ""), value: Number(cum[i].toFixed(2)) }));
  }, [ordered, metric]);
  const barData = result.loops.map((l) => ({ label: `${l.zoneFrom.replace("Zone ", "")}→${l.zoneTo.replace("Zone ", "")}`, a: l.pricing.courierQuote, b: l.pricing.loopPrice }));
  const metricTotal = areaData[areaData.length - 1]?.value ?? 0;
  const stillEmpty = Math.max(0, baselineKm - result.totals.emptyKmCut);
  const myTotals = ledger.reduce((s, r) => ({ saved: s.saved + Number(r.saved_usd), earned: s.earned + Number(r.earned_usd), loops: s.loops + r.loops }), { saved: 0, earned: 0, loops: 0 });

  const rows = useMemo<LoopRow[]>(
    () => result.loops.map((l) => ({ id: l.requestId, zoneFrom: l.zoneFrom, zoneTo: l.zoneTo, payloadKg: requests.find((r) => r.id === l.requestId)!.payloadKg, addedKm: l.addedKm, courier: l.pricing.courierQuote, loopPrice: l.pricing.loopPrice, saves: l.pricing.senderSaves, safety: l.cargoDistance })),
    [result.loops],
  );
  const zones = useMemo(() => zonesOf(rows), [rows]);
  const visible = useMemo(() => filterSortLoops(rows, filter), [rows, filter]);
  const maxSaves = Math.ceil(Math.max(...rows.map((r) => r.saves), 1));
  const dirty = filter.query !== "" || filter.zone !== "all" || filter.minSaves > 0;
  const openLoop = openId ? result.loops.find((l) => l.requestId === openId) : undefined;
  const openRow = openId ? rows.find((r) => r.id === openId) : undefined;

  const sortBy = (key: SortKey) =>
    setFilter((f) => (f.sort === key ? { ...f, dir: f.dir === "asc" ? "desc" : "asc" } : { ...f, sort: key, dir: SORTS.find((s) => s.key === key)!.defaultDir }));

  const zoneItems: MenuEntry[] = [
    { id: "all", label: "All zones", checked: filter.zone === "all", onSelect: () => setFilter((f) => ({ ...f, zone: "all" })) },
    ...zones.map<MenuEntry>((z) => ({ id: z, label: z, checked: filter.zone === z, onSelect: () => setFilter((f) => ({ ...f, zone: z })) })),
  ];
  const sortItems: MenuEntry[] = SORTS.map((s) => ({
    id: s.key,
    label: s.label,
    checked: filter.sort === s.key,
    hint: filter.sort === s.key ? (filter.dir === "asc" ? "Low → high" : "High → low") : undefined,
    onSelect: () => setFilter((f) => ({ ...f, sort: s.key, dir: f.sort === s.key ? f.dir : s.defaultDir })),
  }));

  const exportCsv = () => {
    const header = ["Loop", "Payload kg", "Detour km", "Courier USD", "Loop price USD", "Sender saves USD", "Cargo safety distance"];
    downloadCsv("backhaulloop-loops.csv", header, visible.map((r) => [`${r.zoneFrom} -> ${r.zoneTo}`, r.payloadKg, r.addedKm, r.courier, r.loopPrice, r.saves, r.safety.toFixed(3)]));
    toast({ tone: "success", title: "CSV exported", description: `${visible.length} loop${visible.length === 1 ? "" : "s"} saved to backhaulloop-loops.csv` });
  };

  const copySummary = () => {
    if (!openLoop || !openRow) return;
    const text = `${openLoop.zoneFrom} → ${openLoop.zoneTo} · ${openRow.payloadKg} kg · courier ${formatUsd(openLoop.pricing.courierQuote)} vs loop ${formatUsd(openLoop.pricing.loopPrice)} (sender saves ${formatUsd(openLoop.pricing.senderSaves)}, driver earns ${formatUsd(openLoop.pricing.driverEarns)})`;
    navigator.clipboard
      .writeText(text)
      .then(() => toast({ tone: "success", title: "Summary copied", description: text }))
      .catch(() => toast({ tone: "error", title: "Couldn't copy", description: "Your browser blocked clipboard access." }));
  };

  return (
    <div className="overview-page">
      <PageHead
        title="Welcome back"
        description="Your neighbourhood network, at a glance."
        actions={<ButtonLink href="/dashboard/simulator?run=1" variant="primary" icon={<Radar size={16} />}>Run the simulator</ButtonLink>}
      />

      <ContactNudge />
      <LiveDeliveries />
      <GettingStarted />

      <motion.section className="overview-balance card" data-spotlight initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
        <div className="overview-balance-head">
          <div>
            <h2>Network balance</h2>
            <p className="card-sub">Demo network · cumulative impact by departure</p>
          </div>
          <div className="seg overview-metric-tabs" role="group" aria-label="Choose the metric shown in the chart">
            {METRIC_TABS.map((key) => (
              <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>
                {key === "saved" ? "Total savings" : key === "km" ? "Empty km" : key === "co2" ? "CO₂ avoided" : "Pooled loops"}
              </button>
            ))}
          </div>
        </div>

        <div className="overview-balance-chart">
          <div className="overview-balance-total">
            <span>{m.title}</span>
            <b>{m.fmt(metricTotal)}</b>
            <span>across {result.totals.loops} pooled deliveries</span>
          </div>
          <AreaChart data={areaData} format={m.fmt} color={m.color} label={`${m.title} over the run`} height={190} />
        </div>

        <div className="overview-balance-stats">
          <div><span>Sender savings</span><b>{formatUsd(result.totals.dollarsSaved)}</b></div>
          <div><span>Driver earnings</span><b>{formatUsd(result.totals.driverEarnings)}</b></div>
          <div><span>Empty km used</span><b>{result.totals.emptyKmCut.toFixed(1)} km</b></div>
          <div><span>CO₂ avoided</span><b>{result.totals.co2KgAvoided.toFixed(1)} kg</b></div>
        </div>
      </motion.section>

      <div className="overview-bottom-grid">
        <section className="card overview-order-card">
          <CardHeader icon={<IconChip tone="violet"><Repeat2 size={17} /></IconChip>} title="Order activity" sub="Safe matches from the demo network" />
          <div className="overview-order-body">
            <div className="overview-donut">
              <Donut
                data={[
                  { label: "Put to work", value: Number(result.totals.emptyKmCut.toFixed(1)), color: "var(--chart-1)" },
                  { label: "Still empty", value: Number(stillEmpty.toFixed(1)), color: "var(--chart-2)" },
                ]}
                center={`${Math.round((result.totals.emptyKmCut / baselineKm) * 100)}%`}
                sub="empty km used"
                size={140}
                stroke={14}
              />
            </div>
            <div className="overview-order-stats">
              <div><b>{result.totals.loops}</b><span>Pooled loops</span></div>
              <div><b>{result.unmatched.length}</b><span>Blocked by safety</span></div>
              <div><b>{formatUsd(result.totals.dollarsSaved)}</b><span>Saved by senders</span></div>
            </div>
          </div>
        </section>

        <section className="card overview-recent-card">
          <CardHeader
            icon={<IconChip><Truck size={17} /></IconChip>}
            title="Recent pooled loops"
            sub="Private zone-to-zone handoffs"
            action={<ButtonLink href="#pooled-loops" size="sm" variant="ghost" iconRight={<ChevronRight size={14} />}>Details</ButtonLink>}
          />
          <div className="overview-recent-list">
            {visible.slice(0, 4).map((row) => (
              <button
                key={row.id}
                type="button"
                className="overview-loop-row"
                onClick={() => setOpenId(row.id)}
                aria-label={`${row.zoneFrom} to ${row.zoneTo}, saves ${formatUsd(row.saves)}. Open details`}
              >
                <span className="overview-loop-route">
                  <b>{row.zoneFrom} <ArrowRight size={12} /> {row.zoneTo}</b>
                  <span>{row.payloadKg} kg · +{row.addedKm.toFixed(1)} km</span>
                </span>
                <span className="overview-loop-value">
                  <b>{formatUsd(row.saves)}</b>
                  <Badge tone="green">Safe</Badge>
                </span>
              </button>
            ))}
            {visible.length === 0 && <p className="small muted">No loops match your current filters.</p>}
          </div>
        </section>
      </div>

      <div className="dash-grid">
        <div className="card span-5" data-spotlight>
          <CardHeader icon={<IconChip tone="blue"><ServerCog size={17} /></IconChip>} title="System status" sub="Live check of this deployment" action={health.state !== "loading" && <Badge tone={health.state === "up" ? "green" : health.state === "down" ? "red" : "amber"} dot live={health.state === "up"}>{health.state === "up" ? "Operational" : health.state === "down" ? "Degraded" : "Demo mode"}</Badge>} />
          {health.state === "loading" ? (
            <div className="stack" style={{ gap: 12 }}>{[100, 70, 85, 60].map((w, i) => <Skeleton key={i} h={14} w={`${w}%`} />)}</div>
          ) : (
            <div>
              <div className="list-row"><span className="muted">Matching engine</span><Badge tone="green" dot>Ready</Badge></div>
              <div className="list-row"><span className="muted">Amplify backend</span><span className="small">{health.detail}</span></div>
              <div className="list-row"><span className="muted">Translate &amp; S3</span><span className="small">Offline fallback armed</span></div>
              {health.checkedAt && <div className="list-row"><span className="muted">Last checked</span><span className="small mono">{new Date(health.checkedAt).toLocaleTimeString()}</span></div>}
            </div>
          )}
        </div>

        <div className="card span-7" data-spotlight>
          <CardHeader icon={<IconChip tone="violet"><Wallet size={17} /></IconChip>} title="Courier app vs BackhaulLoop" sub="Price per delivery for each pooled loop" />
          <BarChart data={barData} labels={["Courier app", "BackhaulLoop"]} format={(n) => `$${Math.round(n)}`} />
        </div>

        <div className="card span-5" data-spotlight>
          <CardHeader icon={<IconChip tone="amber"><LogIn size={17} /></IconChip>} title={user ? "Your account" : "Your workspace"} sub={user ? user.email : "Sign in to post real routes"} />
          {!configured ? (
            <p className="small muted" style={{ margin: 0 }}>The Amplify backend isn&apos;t attached to this environment, so accounts are disabled. The simulator still works.</p>
          ) : !ready ? (
            <div className="stack" style={{ gap: 12 }}><Skeleton h={14} /><Skeleton h={14} w="60%" /><Skeleton h={14} w="80%" /></div>
          ) : user ? (
            <div className="stack">
              <div>
                <div className="list-row"><span className="muted">Business</span><b>{profile?.business_name ?? "Not set up"}</b></div>
                <div className="list-row"><span className="muted">Loops closed</span><b className="num">{myTotals.loops}</b></div>
                <div className="list-row"><span className="muted">You saved</span><b className="num">{formatUsd(myTotals.saved)}</b></div>
                <div className="list-row"><span className="muted">You earned</span><b className="num">{formatUsd(myTotals.earned)}</b></div>
              </div>
              <ButtonLink href={profile ? "/dashboard/loops" : "/dashboard/fleet"} variant="primary" iconRight={<ArrowRight size={16} />}>{profile ? "Manage my loops" : "Set up Fleet DNA"}</ButtonLink>
            </div>
          ) : (
            <div className="stack">
              <p className="small muted" style={{ margin: 0 }}>Create a free producer account to post return trips, request deliveries and build your savings ledger.</p>
              <ButtonLink href="/account" variant="primary" icon={<LogIn size={16} />}>Sign in or sign up</ButtonLink>
            </div>
          )}
        </div>

        <div className="card flush span-12" id="pooled-loops">
          <div style={{ padding: "20px 20px 14px" }}>
            <CardHeader
              icon={<IconChip><Repeat2 size={17} /></IconChip>}
              title="Pooled loops"
              sub="Network view: zones only, exact addresses stay private. Select a row for the full breakdown."
              action={<Button size="sm" variant="ghost" icon={<Download size={14} />} onClick={exportCsv} disabled={visible.length === 0}>Export CSV</Button>}
            />
            <div className="toolbar">
              <div className="field-search">
                <ListFilter size={15} aria-hidden="true" />
                <input type="search" aria-label="Search loops" placeholder="Search zones, kg or price…" value={filter.query} onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))} />
                {filter.query && (
                  <button type="button" className="clear" onClick={() => setFilter((f) => ({ ...f, query: "" }))} aria-label="Clear search"><X size={14} /></button>
                )}
              </div>
              <Dropdown
                label="Filter by zone"
                items={zoneItems}
                align="start"
                width={190}
                trigger={(p) => (
                  <button type="button" className="chip" {...p} aria-pressed={filter.zone !== "all"}>
                    {filter.zone === "all" ? "All zones" : filter.zone}
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                )}
              />
              <Dropdown
                label="Sort loops"
                items={sortItems}
                align="start"
                width={220}
                trigger={(p) => (
                  <button type="button" className="chip" {...p}>
                    <ArrowDownUp size={13} aria-hidden="true" />
                    {SORTS.find((s) => s.key === filter.sort)!.label}
                  </button>
                )}
              />
              <label className="range-wrap" style={{ margin: 0 }}>
                Min saving
                <input type="range" min={0} max={maxSaves} step={0.5} value={filter.minSaves} onChange={(e) => setFilter((f) => ({ ...f, minSaves: Number(e.target.value) }))} />
                <b>${filter.minSaves.toFixed(2)}</b>
              </label>
              <AnimatePresence>
                {dirty && (
                  <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                    <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} onClick={() => setFilter(DEFAULT_FILTER)}>Reset</Button>
                  </motion.span>
                )}
              </AnimatePresence>
              <span className="result-meta" role="status" aria-live="polite">{visible.length} of {rows.length} loops</span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Loop</th>
                  <SortTh sortKey="payloadKg" f={filter} onSort={sortBy}>Payload</SortTh>
                  <SortTh sortKey="addedKm" f={filter} onSort={sortBy}>Detour</SortTh>
                  <th className="num">Courier</th>
                  <SortTh sortKey="loopPrice" f={filter} onSort={sortBy}>Loop price</SortTh>
                  <SortTh sortKey="saves" f={filter} onSort={sortBy}>Sender saves</SortTh>
                  <SortTh sortKey="safety" f={filter} onSort={sortBy} numeric={false}>Cargo safety</SortTh>
                  <th aria-label="Open details" />
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {visible.map((r) => (
                    <motion.tr
                      key={r.id}
                      layout="position"
                      className="row-link"
                      tabIndex={0}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -16 }}
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      onClick={() => setOpenId(r.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenId(r.id);
                        }
                      }}
                      aria-label={`${r.zoneFrom} to ${r.zoneTo}, saves ${formatUsd(r.saves)}. Open details`}
                    >
                      <td><b>{r.zoneFrom}</b> <ArrowRight size={12} style={{ verticalAlign: -1 }} /> <b>{r.zoneTo}</b></td>
                      <td className="num">{r.payloadKg} kg</td>
                      <td className="num">+{r.addedKm.toFixed(1)} km</td>
                      <td className="num faint">{formatUsd(r.courier)}</td>
                      <td className="num">{formatUsd(r.loopPrice)}</td>
                      <td className="num" style={{ color: "var(--brand)", fontWeight: 600 }}>{formatUsd(r.saves)}</td>
                      <td><Badge tone="green">Safe · {r.safety.toFixed(2)}</Badge></td>
                      <td className="num"><span className="row-go"><ChevronRight size={16} /></span></td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
            {visible.length === 0 && (
              <EmptyState icon={<SearchX size={18} />} title="No loops match" action={<Button size="sm" onClick={() => setFilter(DEFAULT_FILTER)} icon={<RotateCcw size={14} />}>Clear filters</Button>}>
                Try a different zone, search term or a lower minimum saving.
              </EmptyState>
            )}
          </div>
        </div>

        <div className="card span-12" data-spotlight>
          <CardHeader icon={<IconChip tone="red"><ShieldAlert size={17} /></IconChip>} title="Safety guardrails in action" sub="Requests the engine refused on purpose" />
          <div className="grid-2">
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
        </div>
      </div>

      <Modal
        open={!!openLoop}
        onClose={() => setOpenId(null)}
        size="md"
        title={openLoop ? `${openLoop.zoneFrom} → ${openLoop.zoneTo}` : "Loop"}
        description="Network view: zones and money only. Exact addresses unlock after both sides accept."
        footer={
          <>
            <Button variant="ghost" icon={<Copy size={15} />} onClick={copySummary}>Copy summary</Button>
            <Button variant="primary" icon={<Play size={15} />} onClick={() => { const id = openId; setOpenId(null); router.push(`/dashboard/simulator?run=1&loop=${encodeURIComponent(id ?? "")}`); }}>
              Open in simulator
            </Button>
          </>
        }
      >
        {openLoop && openRow && (
          <div className="stack">
            <div className="kv">
              <div><span>Courier app would charge</span><b>{formatUsd(openLoop.pricing.courierQuote)}</b></div>
              <div><span>BackhaulLoop price</span><b>{formatUsd(openLoop.pricing.loopPrice)}</b></div>
              <div><span>Sender saves</span><b style={{ color: "var(--brand)" }}>{formatUsd(openLoop.pricing.senderSaves)}</b></div>
              <div><span>Driver earns</span><b>{formatUsd(openLoop.pricing.driverEarns)}</b></div>
              <div><span>Driver&apos;s marginal cost</span><b>{formatUsd(openLoop.pricing.marginalCost)}</b></div>
              <div><span>Payload</span><b>{openRow.payloadKg} kg</b></div>
            </div>
            <div>
              <div className="row-between small" style={{ marginBottom: 6 }}>
                <span className="muted">Loop price vs courier price</span>
                <b className="num">{Math.round((openLoop.pricing.loopPrice / openLoop.pricing.courierQuote) * 100)}%</b>
              </div>
              <div className="progress"><motion.span initial={{ width: 0 }} animate={{ width: `${(openLoop.pricing.loopPrice / openLoop.pricing.courierQuote) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div>
            </div>
            <div className="checks">
              <Badge tone="green"><ShieldCheck size={12} />Corridor {openLoop.pickupDetourM}/{openLoop.dropoffDetourM} m</Badge>
              <Badge tone="green"><ShieldCheck size={12} />No backtracking</Badge>
              <Badge tone="green"><ShieldCheck size={12} />Cargo-safe {openLoop.cargoDistance.toFixed(2)}</Badge>
              <Badge tone="blue">+{openLoop.addedKm.toFixed(1)} km detour</Badge>
              <Badge tone="violet">{openLoop.co2KgAvoided.toFixed(2)} kg CO₂ avoided</Badge>
            </div>
          </div>
        )}
      </Modal>
      <ImpactCard impact={{ title: "Demo neighbourhood impact", loops: result.totals.loops, savedUsd: result.totals.dollarsSaved, emptyKm: result.totals.emptyKmCut, co2Kg: result.totals.co2KgAvoided, note: "Illustrative demo scenario, not measured results." }} />
    </div>
  );
}
