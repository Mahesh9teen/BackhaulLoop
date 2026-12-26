"use client";

import { BarChart3, CalendarDays, CheckCheck, Globe2, Route as RouteIcon, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BarChart } from "@/components/charts/Charts";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { useAccount } from "@/components/shell/AccountProvider";
import { Badge, CardHeader, EmptyState, IconChip, PageHead, Skeleton } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import {
  busiestDay, followThroughPct, hasActivity, parseAnalytics, parseCorridors, secondsLabel, statusLabel, weekdayBars, type Analytics, type Corridor,
} from "@/lib/analytics";
import { browserTimeZone } from "@/lib/schedules";
import { formatUsd } from "@/lib/chartMath";
import { Kpi } from "./Kpi";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; analytics: Analytics; network: Corridor[] };

function CorridorList({ items, empty }: { items: readonly Corridor[]; empty: string }) {
  if (items.length === 0) return <p className="small muted" style={{ margin: 0 }}>{empty}</p>;
  return <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 6 }}>
    {items.map((c) => <li key={`${c.from}>${c.to}`} className="row-between small">
      <span>{c.from} → {c.to}</span><span className="muted">{c.loops} {c.loops === 1 ? "loop" : "loops"} · {c.kg} kg</span>
    </li>)}
  </ul>;
}

function AnalyticsBody() {
  const { ledger } = useAccount();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [mine, net] = await Promise.all([backend().rpc("my_analytics", { p_tz: browserTimeZone() }), backend().rpc("network_corridors")]);
        if (mine.error) throw mine.error;
        const analytics = parseAnalytics(mine.data);
        if (!analytics) throw new Error("The analytics response was not understood.");
        if (!cancelled) setLoad({ state: "ready", analytics, network: net.error ? [] : parseCorridors(net.data) });
      } catch (err) {
        if (!cancelled) setLoad({ state: "error", message: err instanceof Error ? err.message : "Could not load analytics." });
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const months = useMemo(() => [...ledger].reverse().slice(-6).map((r) => ({ label: r.month.slice(0, 7), a: Number(r.saved_usd), b: Number(r.earned_usd) })), [ledger]);

  if (load.state === "loading") return <div className="stack" aria-busy="true" aria-label="Loading analytics"><Skeleton h={90} /><Skeleton h={220} /></div>;
  if (load.state === "error") return <div className="alert" role="alert">{load.message}</div>;
  const { analytics: a, network } = load;
  if (!hasActivity(a)) return <EmptyState icon={<BarChart3 size={18} />} title="No loops yet">Analytics appear once you have posted, matched or delivered a loop.</EmptyState>;

  const bars = weekdayBars(a.weekdays);
  const best = busiestDay(a.weekdays);
  const follow = followThroughPct(a);
  const totalMoney = ledger.reduce((s, r) => s + Number(r.saved_usd) + Number(r.earned_usd), 0);

  return <div className="stack">
    <div className="kpi-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
      <Kpi label="Loops delivered" value={a.delivered} format={(n) => String(Math.round(n))} icon={<CheckCheck size={16} />} good delta={`${a.asSender} sent · ${a.asDriver} driven`} />
      <Kpi label="Kilograms moved" value={a.kgMoved} format={(n) => `${Math.round(n * 10) / 10} kg`} icon={<RouteIcon size={16} />} />
      <Kpi label="Saved and earned" value={totalMoney} format={formatUsd} icon={<BarChart3 size={16} />} delta="modelled from agreed prices" />
      <Kpi label="Follow-through" value={follow ?? 0} format={(n) => (follow === null ? "n/a" : `${Math.round(n)}%`)} icon={<Timer size={16} />} delta={`${a.cancelledByMe} cancelled by you`} />
    </div>

    <div className="card stack">
      <CardHeader icon={<IconChip tone="amber"><BarChart3 size={17} /></IconChip>} title="Money by month" sub="Saved as a sender and earned as a driver, last six months" />
      {months.length > 0 ? <BarChart data={months} labels={["Saved as sender", "Earned as driver"]} format={(n) => `$${n}`} height={220} /> : <p className="small muted" style={{ margin: 0 }}>Monthly figures appear after your first closed loop.</p>}
    </div>

    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card stack">
        <CardHeader icon={<IconChip tone="violet"><RouteIcon size={17} /></IconChip>} title="Your busiest corridors" sub="Zone pairs you delivered on most" />
        <CorridorList items={a.corridors} empty="No delivered loops yet." />
      </div>
      <div className="card stack">
        <CardHeader icon={<IconChip tone="blue"><CalendarDays size={17} /></IconChip>} title="Which days you deliver" sub={best ? `${best} is your busiest day` : "Deliveries by weekday"} />
        <div className="row" style={{ gap: 6, alignItems: "flex-end", height: 110 }} role="img" aria-label={`Deliveries by weekday: ${bars.map((b) => `${b.label} ${b.count}`).join(", ")}`}>
          {bars.map((b) => <div key={b.label} style={{ flex: 1, textAlign: "center" }}>
            <div style={{ height: 80, display: "flex", alignItems: "flex-end" }}><div style={{ width: "100%", height: `${Math.max(b.pct, b.count > 0 ? 6 : 2)}%`, background: "var(--chart-1)", borderRadius: 4, opacity: b.count > 0 ? 1 : 0.25 }} /></div>
            <span className="xs faint">{b.label}</span>
          </div>)}
        </div>
      </div>
    </div>

    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card stack">
        <CardHeader icon={<IconChip><Timer size={17} /></IconChip>} title="How long stages take" sub={a.timedLoops > 0 ? `Averages over ${a.timedLoops} timed ${a.timedLoops === 1 ? "loop" : "loops"}` : "Needs a few finished loops"} />
        <dl className="stack small" style={{ margin: 0, gap: 6 }}>
          <div className="row-between"><dt className="muted">From confirmed to pickup</dt><dd style={{ margin: 0 }}>{secondsLabel(a.avgWaitSeconds)}</dd></div>
          <div className="row-between"><dt className="muted">From pickup to delivery</dt><dd style={{ margin: 0 }}>{secondsLabel(a.avgTransitSeconds)}</dd></div>
          <div className="row-between"><dt className="muted">Delivered on plan (within 5 min)</dt><dd style={{ margin: 0 }}>{a.onPlanPct === null ? "not enough data" : `${a.onPlanPct}%`}</dd></div>
        </dl>
      </div>
      <div className="card stack">
        <CardHeader icon={<IconChip tone="red"><CheckCheck size={17} /></IconChip>} title="Outcomes" sub="Every loop you took part in" />
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {Object.entries(a.byStatus).map(([status, n]) => <Badge key={status} tone={status === "delivered" ? "green" : status === "cancelled" ? "red" : "amber"}>{statusLabel(status)}: {n}</Badge>)}
        </div>
        {a.cancelledByThem > 0 && <p className="xs muted" style={{ margin: 0 }}>{a.cancelledByThem} {a.cancelledByThem === 1 ? "was" : "were"} cancelled by the other business.</p>}
      </div>
    </div>

    <div className="card stack">
      <CardHeader icon={<IconChip tone="blue"><Globe2 size={17} /></IconChip>} title="Busiest corridors in the network" sub="Shown only when at least 3 loops and 3 different businesses took part, so no business can be identified" />
      <CorridorList items={network} empty="Not enough network activity yet to show any corridor without identifying someone." />
    </div>
  </div>;
}

export function AnalyticsPage() {
  const { user } = useAccount();
  return <>
    <PageHead title="Analytics" description="Your own delivery performance and the neighbourhood's busiest corridors, computed from real loops, never from other businesses' details." />
    <RequireAuth needsProfile={false}>{user && <AnalyticsBody />}</RequireAuth>
  </>;
}
