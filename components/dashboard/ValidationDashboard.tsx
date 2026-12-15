"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ClipboardCheck } from "lucide-react";
import { backend } from "@/lib/backend";
import { assessEvidence, type EvidenceInput } from "@/lib/validationEvidence";
import { errMessage } from "@/components/account/errors";
import { useAccount } from "@/components/shell/AccountProvider";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, PageHead } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { ValidationHistory } from "./ValidationHistory";
import { PilotComparisons } from "./PilotComparisons";

interface Experiment {
  id: string;
  hypothesis: string;
  metric: string;
  kind: string;
  min_sample: number;
  target_rate: number;
  observations: number;
  successes: number;
  evidence_level: number;
  evidence_note: string;
  decision: string;
}
const LEVELS = ["Assumption", "Reported past behaviour", "Verified record", "Observed trial", "Paid repeat use"];
const evidenceInput = (row: Experiment): EvidenceInput => ({
  successes: Number(row.successes), observations: Number(row.observations), minSample: Number(row.min_sample),
  targetRate: Number(row.target_rate), evidenceLevel: Number(row.evidence_level),
});

function ExperimentCard({ row, onSaved }: { row: Experiment; onSaved: () => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assessment = assessEvidence(evidenceInput(row));
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const observations = Number(data.get("observations"));
      const successes = Number(data.get("successes"));
      const evidence_level = Number(data.get("evidence_level"));
      assessEvidence({ ...evidenceInput(row), observations, successes, evidenceLevel: evidence_level });
      const evidence_note = String(data.get("evidence_note")).trim();
      if (observations > 0 && !evidence_note) throw new Error("Provide an anonymised source reference for recorded observations.");
      const result = await backend().from("validation_experiments").update({
        observations, successes, evidence_level, evidence_note, decision: String(data.get("decision")),
      }).eq("id", row.id).select("id").single();
      if (result.error) throw result.error;
      toast({ tone: "success", title: "Evidence saved" });
      onSaved();
    } catch (err) {
      setError(errMessage(err));
    } finally { setBusy(false); }
  }
  return <article className="card stack">
    <div className="row" style={{ justifyContent: "space-between" }}><h3 className="card-title">{row.hypothesis}</h3><Badge tone={assessment.verdict === "gate met" ? "green" : "amber"}>{assessment.verdict}</Badge></div>
    <p className="small">{row.kind} · {row.metric} · frozen gate: {Number(row.target_rate)}% with at least {row.min_sample} observations and verified-record evidence or stronger.</p>
    <div className="note-box small">{row.successes} / {row.observations} · {assessment.rate === null ? "No rate yet" : `${(assessment.rate * 100).toFixed(1)}% observed`}
      {assessment.interval && ` · 95% Wilson interval ${(assessment.interval[0] * 100).toFixed(1)}–${(assessment.interval[1] * 100).toFixed(1)}%`}
    </div>
    <form className="stack" onSubmit={save}>
      <div className="grid-2">
        <div className="field"><label htmlFor={`observations-${row.id}`}>Eligible observations</label><input id={`observations-${row.id}`} name="observations" type="number" min={0} max={1_000_000} step={1} defaultValue={row.observations} required /></div>
        <div className="field"><label htmlFor={`successes-${row.id}`}>Successful observations</label><input id={`successes-${row.id}`} name="successes" type="number" min={0} max={1_000_000} step={1} defaultValue={row.successes} required /></div>
        <div className="field"><label htmlFor={`level-${row.id}`}>Evidence strength</label><select id={`level-${row.id}`} name="evidence_level" defaultValue={row.evidence_level}>{LEVELS.map((label, index) => <option key={label} value={index}>{label}</option>)}</select></div>
        <div className="field"><label htmlFor={`decision-${row.id}`}>Research decision (manual)</label><select id={`decision-${row.id}`} name="decision" defaultValue={row.decision}>{["pending", "continue", "revise", "stop"].map((decision) => <option key={decision}>{decision}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor={`source-${row.id}`}>Anonymised source reference / contradictions</label><textarea id={`source-${row.id}`} name="evidence_note" maxLength={1000} defaultValue={row.evidence_note} placeholder="Reference private research records by code; do not enter identities, addresses or contact details." /></div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div><Button loading={busy} variant="primary">Save evidence</Button></div>
    </form>
    <ValidationHistory experimentId={row.id} snapshotKey={JSON.stringify([row.observations, row.successes, row.evidence_level, row.evidence_note, row.decision])} />
  </article>;
}

function ResearchWorkspace() {
  const { user } = useAccount();
  const [rows, setRows] = useState<Experiment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const { toast } = useToast();
  useEffect(() => {
    let active = true;
    async function load() {
      if (!user) return;
      try {
        const result = await backend().from("validation_experiments")
          .select("id,hypothesis,metric,kind,min_sample,target_rate,observations,successes,evidence_level,evidence_note,decision")
          .order("created_at", { ascending: false }).limit(100);
        if (result.error) throw result.error;
        if (active) { setRows((result.data ?? []) as Experiment[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
      finally { if (active) setLoaded(true); }
    }
    void load();
    return () => { active = false; };
  }, [user, version]);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      const min_sample = Number(data.get("min_sample"));
      const target_rate = Number(data.get("target_rate"));
      assessEvidence({ successes: 0, observations: 0, evidenceLevel: 0, minSample: min_sample, targetRate: target_rate });
      const result = await backend().from("validation_experiments").insert({
        hypothesis: String(data.get("hypothesis")).trim(), metric: String(data.get("metric")).trim(),
        kind: String(data.get("kind")), min_sample, target_rate,
      }).select("id").single();
      if (result.error) throw result.error;
      form.reset();
      toast({ tone: "success", title: "Experiment created", description: "Its hypothesis and gate are now frozen. Record evidence below." });
      refresh();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <div className="callout small">Private to your signed-in account; not a shared team workspace. Record aggregate interview/pilot metrics only. A gate met is not proof of market fit; repeated observations from the same business are correlated. Never enter personal data.</div>
    <form className="card stack" onSubmit={create}>
      <h2 className="card-title">Pre-register an experiment</h2>
      <div className="field"><label htmlFor="hypothesis">Falsifiable hypothesis / segment</label><input id="hypothesis" name="hypothesis" maxLength={300} placeholder="For example: bakery senders have recurring weekly delivery problems" required /></div>
      <div className="field"><label htmlFor="metric">Success definition and observation window</label><input id="metric" name="metric" maxLength={160} placeholder="For example: businesses with a verified weekly problem / interviewed, over 2 weeks" required /></div>
      <div className="grid-2">
        <div className="field"><label htmlFor="kind">Research stage</label><select id="kind" name="kind"><option value="interviews">Customer interviews</option><option value="pilot">Delivery pilot</option><option value="repeat">Paid repeat use</option></select></div>
        <div className="field"><label htmlFor="min-sample">Minimum eligible sample</label><input id="min-sample" name="min_sample" type="number" min={1} max={1_000_000} step={1} defaultValue={20} required /></div>
        <div className="field"><label htmlFor="target-rate">Target success rate (%)</label><input id="target-rate" name="target_rate" type="number" min={0} max={100} step={0.01} defaultValue={50} required /></div>
      </div>
      <p className="muted small">Hypothesis, metric, stage and thresholds cannot be edited after creation. Create a new experiment to change the protocol, preserving the old evidence.</p>
      <div><Button loading={busy} variant="primary">Create experiment</Button></div>
    </form>
    {error && <div className="alert" role="alert">Research workspace: {error}. The backend needs the validation migration. <button className="btn small" type="button" onClick={refresh}>Retry loading</button></div>}
    {!loaded && <p role="status">Loading your evidence...</p>}
    {loaded && !error && rows.length === 0 && <EmptyState icon={<ClipboardCheck size={18} />} title="No evidence recorded">Create your first experiment. No customer results are prefilled.</EmptyState>}
    <p className="small muted">Latest 100 experiments. Displayed rates reflect saved observations, not unsaved form edits. Wilson intervals assume approximately independent observations.</p>
    {rows.map((row) => <ExperimentCard key={row.id} row={row} onSaved={refresh} />)}
  </div>;
}

export function ValidationDashboard() {
  return <div className="stack"><PageHead title="Problem validation" description="Track interviews, pilot evidence and repeat use without confusing assumptions with results." /><RequireAuth needsProfile={false}><div className="stack"><PilotComparisons /><ResearchWorkspace /></div></RequireAuth></div>;
}
