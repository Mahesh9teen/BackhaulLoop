"use client";

import { Cloud, Scale } from "lucide-react";
import Link from "next/link";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { ARCHITECTURE_FLOW, AWS_SERVICES, DECISIONS } from "@/lib/projectInfo";
import { STATE_LABEL, type ServiceId } from "@/lib/status";
import { StatusBadge, useServiceStatus } from "./StatusPanel";

function ArchitectureDiagram() {
  const box = (x: number, y: number, w: number, label: string, sub: string, tone = "var(--surface-2)") => (
    <g key={label}>
      <rect x={x} y={y} width={w} height={54} rx={10} fill={tone} stroke="var(--border-strong, var(--border))" />
      <text x={x + w / 2} y={y + 24} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--text)">{label}</text>
      <text x={x + w / 2} y={y + 42} textAnchor="middle" fontSize="11" fill="var(--text-2, var(--muted))">{sub}</text>
    </g>
  );
  const arrow = (d: string) => <path d={d} stroke="var(--muted)" strokeWidth={1.5} fill="none" markerEnd="url(#arr)" />;
  return <figure style={{ margin: 0 }}>
    <svg viewBox="0 0 640 300" role="img" aria-label="Architecture: browser to Amplify hosting and backend; API routes to S3, Translate and Bedrock; EventBridge to Lambda to the backend" style={{ width: "100%", display: "block" }}>
      <defs><marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" fill="var(--muted)" /></marker></defs>
      {box(10, 20, 130, "Browser", "Next.js UI, PWA")}
      {box(190, 20, 170, "Amplify hosting", "Next.js + API routes", "var(--brand-soft)")}
      {box(410, 20, 220, "Amplify backend", "PostgreSQL 17 · PostGIS · pgvector · RLS", "var(--brand-soft)")}
      {arrow("M140 47H186")}{arrow("M360 47H406")}
      {box(150, 130, 120, "Amazon S3", "private photos")}
      {box(290, 130, 120, "Amazon Translate", "handling notes")}
      {box(430, 130, 120, "Amazon Bedrock", "optional advice")}
      {arrow("M240 74V126")}{arrow("M320 74V126")}{arrow("M350 74L480 126")}
      {box(10, 220, 150, "EventBridge", "02:00 UTC nightly")}
      {box(220, 220, 150, "AWS Lambda", "own IAM role")}
      {arrow("M160 247H216")}{arrow("M370 247H600V78")}
      <text x={400} y={238} fontSize="11" fill="var(--text-2, var(--muted))">same SQL matching rules</text>
    </svg>
    <figcaption className="small muted">{ARCHITECTURE_FLOW.join(" ")}</figcaption>
  </figure>;
}

export function UnderTheHoodPage() {
  const { load } = useServiceStatus();
  const state = (id?: ServiceId) => (load.phase === "ready" && id ? load.report.services.find((s) => s.id === id)?.state ?? null : null);
  return <div className="stack-lg">
    <PageHead title="Under the hood" description="The AWS services behind BackhaulLoop, what each one does, what it costs, and which are working right now." />

    <section className="card stack" aria-label="Architecture">
      <CardHeader icon={<IconChip tone="violet"><Cloud size={17} /></IconChip>} title="Architecture" sub="Everything the browser touches, and everything that runs without it." />
      <ArchitectureDiagram />
    </section>

    <section className="card stack" aria-label="AWS services">
      <CardHeader icon={<IconChip tone="blue"><Cloud size={17} /></IconChip>} title="AWS services" sub="Live status comes from the same checks as the Reliability page." />
      <div className="table-wrap"><table className="table" aria-label="AWS services used">
        <thead><tr><th>Service</th><th>What it does and why</th><th>Cost</th><th>Now</th></tr></thead>
        <tbody>{AWS_SERVICES.map((s) => {
          const live = state(s.statusId);
          return <tr key={s.id}>
            <td><b>{s.name}</b></td>
            <td>{s.role}<div className="small muted">{s.why}</div></td>
            <td className="small">{s.cost}</td>
            <td>{!s.live ? <Badge tone="dark">Built, not deployed</Badge> : live ? <StatusBadge state={live} /> : <Badge tone="dark">{s.statusId && load.phase === "loading" ? "Checking…" : "In use"}</Badge>}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="small muted" style={{ margin: 0 }}>{`“${STATE_LABEL.fallback}” means the service did not answer and a built-in fallback is covering it. `}Cost figures come from published free-tier limits and are expectations, not an invoice: check AWS Billing for the real bill. Total expected: about $0 a month for a demo; Amplify Pro is $20 a month if traffic outgrows Basic.</p>
    </section>

    <section className="card stack" aria-label="Design decisions">
      <CardHeader icon={<IconChip tone="amber"><Scale size={17} /></IconChip>} title="Design decisions" sub="The choices that shaped the build." />
      <ul className="help-list">{DECISIONS.map((d) => <li key={d.title}><b>{d.title}.</b> {d.body}</li>)}</ul>
      <p className="small muted" style={{ margin: 0 }}>See <Link href="/dashboard/status">Reliability</Link> for live checks and the <a href="https://github.com/Mahesh9teen/BackhaulLoop/blob/main/docs/ARCHITECTURE.md">architecture notes</a> for the data model and matching rules.</p>
    </section>
  </div>;
}
