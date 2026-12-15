"use client";

import { useEffect, useState } from "react";
import { backend } from "@/lib/backend";
import { errMessage } from "@/components/account/errors";

interface Revision {
  revision: number;
  action: string;
  recorded_at: string;
  snapshot: { observations: number; successes: number; evidence_level: number; evidence_note: string; decision: string };
}
export function ValidationHistory({ experimentId, snapshotKey }: { experimentId: string; snapshotKey: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Revision[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      try {
        const result = await backend().from("validation_history").select("revision,action,recorded_at,snapshot")
          .eq("experiment_id", experimentId).order("revision", { ascending: false }).limit(50);
        if (result.error) throw result.error;
        if (active) { setRows((result.data ?? []) as Revision[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
    }
    void load();
    return () => { active = false; };
  }, [experimentId, snapshotKey, open, version]);
  return <details onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>Evidence revision history · latest 50</summary>
    <p className="small muted">Database-recorded snapshots cannot be edited or deleted by this account. A baseline represents the state when history was enabled, not earlier changes or proof of evidence authenticity.</p>
    {error && <div className="alert" role="alert">{error} <button className="btn small" type="button" onClick={() => setVersion((v) => v + 1)}>Retry history</button></div>}
    <div className="stack">{rows.map((row) => <div className="note-box small" key={row.revision}>
      <strong>Revision {row.revision} · {row.action} · {new Date(row.recorded_at).toLocaleString()}</strong>
      <p>{row.snapshot.successes} / {row.snapshot.observations} · evidence level {row.snapshot.evidence_level} · decision {row.snapshot.decision}</p>
      <p>{row.snapshot.evidence_note || "No source note recorded"}</p>
    </div>)}</div>
  </details>;
}
