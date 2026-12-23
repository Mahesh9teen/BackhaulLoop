"use client";

import { Layers } from "lucide-react";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { StatusPanel } from "./StatusPanel";

const CHECKS: ReadonlyArray<{ title: string; body: string }> = [
  { title: "What is checked live", body: "The database answers a real query. Amazon Translate answers a two-character test (at most once every ten minutes). These can fail, and the page will say so." },
  { title: "What is a configuration check", body: "Photo storage and the AI model are reported from this deployment's settings. A set-up bucket is not proof the next upload will succeed; that is checked at upload time." },
  { title: "What this page cannot see", body: "The nightly job's run history lives in CloudWatch, not here. The page states the schedule and does not pretend to know the last result." },
  { title: "What happens when something fails", body: "Database down: the zero-login simulator, studio, planner and ROI calculator keep working. Translate down: drivers get the built-in phrasebook. No AI model: cargo advice uses built-in rules." },
];

export function ReliabilityPage() {
  return <div className="stack-lg">
    <PageHead title="Reliability" description="Which AWS services this deployment uses, whether they are answering right now, and what the app does when one is not." />
    <StatusPanel />
    <section className="card stack" aria-label="How to read this page">
      <CardHeader icon={<IconChip tone="violet"><Layers size={17} /></IconChip>} title="How to read this page" sub="No result here is invented or cached for long." />
      <ul className="help-list">{CHECKS.map((c) => <li key={c.title}><b>{c.title}.</b> {c.body}</li>)}</ul>
      <p className="small muted" style={{ margin: 0 }}><Badge tone="dark">Tip</Badge> Run it again after any deploy: <code>GET /api/status</code> returns the same data as JSON.</p>
    </section>
  </div>;
}
