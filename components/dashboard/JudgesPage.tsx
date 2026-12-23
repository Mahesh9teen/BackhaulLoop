"use client";

import { ArrowRight, CheckCircle2, Clock, Scale, Timer } from "lucide-react";
import Link from "next/link";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { CRITERIA, LIVE_URL, QUICK_PATH, REQUIREMENTS } from "@/lib/judges";

const external = (href: string) => /^https?:/.test(href);
const A = ({ href, children }: { href: string; children: React.ReactNode }) =>
  external(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <Link href={href}>{children}</Link>;

export function JudgesPage() {
  const total = QUICK_PATH.reduce((sum, s) => sum + s.seconds, 0);
  return <div className="stack-lg">
    <PageHead title="For judges" description={`A two-minute tour, what to look for, and where each hackathon requirement is evidenced. The live app is ${LIVE_URL.replace("https://", "")}; no login is needed for anything on the tour.`} />

    <section className="card stack" aria-label="Two-minute tour">
      <CardHeader icon={<IconChip tone="violet"><Timer size={17} /></IconChip>} title="Two-minute tour" sub={`${QUICK_PATH.length} steps, about ${Math.round(total / 60 * 10) / 10} minutes`} />
      <ol className="stack" style={{ margin: 0, paddingLeft: "1.2rem" }}>
        {QUICK_PATH.map((s) => <li key={s.label}>
          <Link href={s.href}><b>{s.label}</b></Link> <Badge tone="dark"><Clock size={11} /> {s.seconds}s</Badge>
          <div className="small muted">{s.look}</div>
        </li>)}
      </ol>
      <div><Link href="/dashboard/simulator?run=1" className="btn primary">Start the tour <ArrowRight size={14} /></Link></div>
    </section>

    <section className="card stack" aria-label="Scoring criteria">
      <CardHeader icon={<IconChip tone="amber"><Scale size={17} /></IconChip>} title="Where each scoring criterion shows up" sub="Each is worth 25%." />
      <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {CRITERIA.map((c) => <li key={c.name} className="note-box small">
          <b>{c.name}</b>
          <div>{c.where}</div>
          <div className="row" style={{ marginTop: 4 }}>{c.links.map((l) => <A key={l.label} href={l.href}>{l.label}</A>)}</div>
        </li>)}
      </ul>
    </section>

    <section className="card stack" aria-label="Requirements">
      <CardHeader icon={<IconChip tone="blue"><CheckCircle2 size={17} /></IconChip>} title="Submission requirements" sub="What exists today, and what is still to be linked." />
      <div className="table-wrap"><table className="table" aria-label="Hackathon requirements and evidence">
        <thead><tr><th>#</th><th>Requirement</th><th>Evidence</th><th>Status</th></tr></thead>
        <tbody>{REQUIREMENTS.map((r) => <tr key={r.n}>
          <td>{r.n}</td><td><b>{r.name}</b></td>
          <td className="small">{r.evidence}{r.href && <> <A href={r.href}>Open</A></>}</td>
          <td><Badge tone={r.status === "done" ? "green" : "amber"}>{r.status === "done" ? "Done" : "Pending"}</Badge></td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <p className="small muted">Everything the app shows about savings and CO₂ is a labelled estimate from fixed assumptions. No customer interviews or pilot results exist yet; the <a href="https://github.com/Mahesh9teen/BackhaulLoop/blob/main/docs/VALIDATION.md" target="_blank" rel="noopener noreferrer">validation protocol</a> says how they will be gathered.</p>
  </div>;
}
