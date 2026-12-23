"use client";

import { Activity, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { CHECK_LABEL, parseStatusReport, STATE_LABEL, type ServiceId, type ServiceState, type StatusReport } from "@/lib/status";

type Load = { phase: "loading" } | { phase: "ready"; report: StatusReport } | { phase: "error"; message: string };

const TONE: Record<ServiceState, "green" | "amber" | "red" | "dark"> = { operational: "green", fallback: "amber", down: "red", not_configured: "dark" };
const OVERALL = {
  operational: { tone: "green", text: "All systems working" },
  degraded: { tone: "amber", text: "Some services are down; the app is partly limited" },
  down: { tone: "red", text: "The backend is down; only the simulator is available" },
} as const;

/** Fetches /api/status once, then again on request. A failed lookup is reported as unknown, never as healthy. */
export function useServiceStatus() {
  const [load, setLoad] = useState<Load>({ phase: "loading" });
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/status", { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 429 ? "Too many checks; try again in a minute." : "The status check is unavailable.");
      setLoad({ phase: "ready", report: parseStatusReport(await response.json()) });
    } catch (err) {
      setLoad({ phase: "error", message: err instanceof Error ? err.message : "The status check is unavailable." });
    }
  }, []);
  // Mount-time load: state is only set after the awaited request resolves.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refresh(); }, [refresh]);
  return { load, refresh };
}

export function StatusBadge({ state }: { state: ServiceState }) {
  return <Badge tone={TONE[state]} dot live={state === "operational"}>{STATE_LABEL[state]}</Badge>;
}

/** One row per service; `only` limits it to the services a page is about. */
export function StatusPanel({ only, compact = false }: { only?: readonly ServiceId[]; compact?: boolean }) {
  const { load, refresh } = useServiceStatus();
  const [busy, setBusy] = useState(false);
  const recheck = async () => { setBusy(true); await refresh(); setBusy(false); };
  const services = load.phase === "ready" ? load.report.services.filter((s) => !only || only.includes(s.id)) : [];

  return <section className="card stack" aria-label="Live service status" aria-busy={load.phase === "loading"} data-testid="status-panel">
    <CardHeader icon={<IconChip tone="blue"><Activity size={17} /></IconChip>} title="Live service status"
      sub={load.phase === "ready" ? `Checked ${new Date(load.report.checkedAt).toLocaleTimeString()}` : "Checking…"}
      action={<Button size="sm" onClick={() => void recheck()} loading={busy} icon={<RefreshCw size={14} />}>Check again</Button>} />
    {load.phase === "ready" && <p role="status" style={{ margin: 0 }}><Badge tone={OVERALL[load.report.overall].tone}>{OVERALL[load.report.overall].text}</Badge></p>}
    {load.phase === "error" && <div className="alert" role="alert">Status unknown. {load.message}</div>}
    {load.phase === "loading" && <p className="small muted" role="status">Asking the services…</p>}
    <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {services.map((s) => <li key={s.id} className="note-box small" data-service={s.id} data-state={s.state}>
        <div className="row-between"><strong>{s.label}</strong><StatusBadge state={s.state} /></div>
        {!compact && <div>{s.detail}</div>}
        <div className="muted">{CHECK_LABEL[s.check]}{s.latencyMs !== null ? ` · ${s.latencyMs} ms` : ""}</div>
      </li>)}
    </ul>
  </section>;
}
