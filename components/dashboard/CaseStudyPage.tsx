"use client";

import { Store } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { buildCaseStudy, storyLines, WORKDAYS_PER_WEEK } from "@/lib/caseStudy";
import { businesses, scenario } from "@/lib/demoData";
import { runCooperativeMatch } from "@/lib/matcher";

const usd = (n: number) => `$${n.toFixed(2)}`;

const UNKNOWNS = [
  "Whether real shops have this many empty return trips, or whether the same run repeats every weekday.",
  "Whether neighbours would actually accept each other's loads, and what they would pay.",
  "Real courier prices in a given town, and real traffic, loading and waiting times.",
  "Measured emissions: the CO₂ figure uses one fixed factor, not a measurement.",
];

export function CaseStudyPage() {
  const result = useMemo(() => runCooperativeMatch(scenario), []);
  const [id, setId] = useState("hearth-sourdough");
  const study = useMemo(() => buildCaseStudy(result, scenario, id), [result, id]);
  if (!study) return null;
  const { asSender: s, asDriver: d } = study;
  const before = { pays: s.loops > 0 ? s.courierUsd : 0, earns: 0 };
  const after = { pays: s.paidUsd, earns: d.earnedUsd };

  return <div className="stack-lg">
    <PageHead title="Case study" description="One demo business, one day on the road, with every number read from the same matching engine the simulator uses." />
    <div className="alert" role="note"><b>Illustrative scenario.</b> These are seeded demo businesses, not customers, and the prices use fixed assumptions. Nothing here is a measured result.</div>

    <div className="field" style={{ maxWidth: 360 }}>
      <label htmlFor="cs-business">Business</label>
      <select id="cs-business" value={id} onChange={(e) => setId(e.target.value)}>
        {businesses.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.tagline}</option>)}
      </select>
    </div>

    <section className="card stack" aria-label="The story">
      <CardHeader icon={<IconChip tone="violet"><Store size={17} /></IconChip>} title={study.business.name} sub={study.business.tagline} />
      <div className="grid-2 help-grid">
        <div className="note-box small" data-testid="before">
          <Badge tone="red">Before</Badge>
          <div>Return trip: {d.returnKm.toFixed(1)} km, driven empty.</div>
          <div>Sends {s.loops > 0 ? `${s.loops} ${s.loops === 1 ? "delivery" : "deliveries"} by courier at ${usd(before.pays)}` : "nothing that finds a loop"}.</div>
          <div>Earns {usd(before.earns)} from the trip home.</div>
        </div>
        <div className="note-box small" data-testid="after">
          <Badge tone="green">With BackhaulLoop</Badge>
          <div>Return trip carries {d.loops} {d.loops === 1 ? "delivery" : "deliveries"}, +{d.extraKm.toFixed(1)} km of driving.</div>
          <div>Sends its own for {usd(after.pays)}{s.loops > 0 ? `, saving ${usd(s.savedUsd)}` : ""}.</div>
          <div>Earns {usd(after.earns)} above its extra driving cost.</div>
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>{storyLines(study).map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}</div>
      <p className="small muted" style={{ margin: 0 }}>CO₂ on the loops it took part in: {study.co2Kg.toFixed(2)} kg avoided (fixed demo factor). Weekly figure assumes the same run on {WORKDAYS_PER_WEEK} workdays.</p>
      <div className="btn-row"><Link href="/dashboard/simulator?run=1" className="btn primary">Watch it happen in the simulator</Link><Link href="/dashboard/roi" className="btn">Model your own numbers</Link></div>
    </section>

    <section className="card stack" aria-label="What this does not prove">
      <CardHeader title="What this does not prove" sub="Said plainly, so the numbers above are not over-read." />
      <ul className="help-list">{UNKNOWNS.map((u) => <li key={u}>{u}</li>)}</ul>
      <p className="small muted" style={{ margin: 0 }}>The <Link href="/dashboard/validation">validation workspace</Link> and the protocol in the repository describe the interviews and pilot that would test these.</p>
    </section>
  </div>;
}
