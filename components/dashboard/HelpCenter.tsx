"use client";

import { BookOpen, CircleHelp, Compass, Keyboard, MessageSquarePlus, Search, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHelpBody } from "@/components/shell/PageHelp";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, EmptyState, IconChip, PageHead } from "@/components/ui/primitives";
import { openFeedback, startTour } from "@/lib/appEvents";
import { FAQ, GETTING_STARTED, GLOSSARY, GUIDELINES, PAGE_HELP, searchHelp, SHORTCUTS, type HelpHit } from "@/lib/help";

function Hit({ hit }: { hit: HelpHit }) {
  if (hit.kind === "page") {
    return (
      <details className="help-item">
        <summary>{hit.item.title} <Badge tone="violet">Guide</Badge></summary>
        <PageHelpBody help={hit.item} />
        <Link className="small" href={hit.item.path}>Go to {hit.item.title}</Link>
      </details>
    );
  }
  if (hit.kind === "faq") {
    return <details className="help-item"><summary>{hit.item.question} <Badge tone="blue">FAQ</Badge></summary><p className="small muted">{hit.item.answer}</p></details>;
  }
  return <div className="help-item"><b>{hit.item.term}</b> <Badge tone="dark">Glossary</Badge><p className="small muted" style={{ margin: "4px 0 0" }}>{hit.item.meaning}</p></div>;
}

export function HelpCenter() {
  const [query, setQuery] = useState("");
  const hits = useMemo(() => searchHelp(query), [query]);
  const searching = query.trim().length > 0;

  return (
    <div className="stack-lg">
      <PageHead
        title="Help center"
        description="Guides for every page, the rules of the road, answers to common questions and a glossary. Press ? anywhere to open help for the page you are on."
        actions={
          <>
            <Button icon={<Compass size={15} />} onClick={startTour}>Take the tour</Button>
            <Button icon={<MessageSquarePlus size={15} />} onClick={openFeedback}>Send feedback</Button>
          </>
        }
      />

      <div className="field-search" style={{ maxWidth: 520 }}>
        <Search size={16} aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search help: matches, privacy, photos…" aria-label="Search help" />
        {searching && <button type="button" className="clear" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}
      </div>

      {searching ? (
        <section className="card stack" aria-label="Search results" aria-live="polite">
          <CardHeader icon={<IconChip><Search size={17} /></IconChip>} title={`${hits.length} result${hits.length === 1 ? "" : "s"}`} sub={`for “${query.trim()}”`} />
          {hits.length === 0
            ? <EmptyState icon={<CircleHelp size={18} />} title="Nothing found">Try a simpler word such as “address”, “photo” or “cancel”, or browse the sections below.</EmptyState>
            : hits.map((hit, i) => <Hit key={`${hit.kind}-${i}`} hit={hit} />)}
        </section>
      ) : (
        <>
          <section className="stack" id="getting-started" aria-labelledby="gs-h">
            <h2 id="gs-h" className="help-section"><Compass size={18} aria-hidden="true" /> Getting started</h2>
            <div className="grid-3 help-grid">
              {GETTING_STARTED.map((g) => (
                <div className="card stack" key={g.role}>
                  <CardHeader title={g.role} sub={g.blurb} />
                  <ol className="help-list">{g.steps.map((s) => <li key={s.label}><Link href={s.href}>{s.label}</Link></li>)}</ol>
                </div>
              ))}
            </div>
          </section>

          <section className="stack" id="guides" aria-labelledby="g-h">
            <h2 id="g-h" className="help-section"><BookOpen size={18} aria-hidden="true" /> Guides by page</h2>
            <div className="card stack">
              {PAGE_HELP.map((p) => <Hit key={p.path} hit={{ kind: "page", item: p }} />)}
            </div>
          </section>

          <section className="stack" id="guidelines" aria-labelledby="gl-h">
            <h2 id="gl-h" className="help-section"><ShieldCheck size={18} aria-hidden="true" /> Community guidelines</h2>
            <div className="grid-2 help-grid">
              {GUIDELINES.map((g) => (
                <div className="card stack" key={g.id}>
                  <CardHeader title={g.title} />
                  <ul className="help-list">{g.rules.map((r) => <li key={r}>{r}</li>)}</ul>
                </div>
              ))}
            </div>
          </section>

          <section className="stack" id="faq" aria-labelledby="faq-h">
            <h2 id="faq-h" className="help-section"><CircleHelp size={18} aria-hidden="true" /> Frequently asked questions</h2>
            <div className="card stack">{FAQ.map((f) => <Hit key={f.id} hit={{ kind: "faq", item: f }} />)}</div>
          </section>

          <section className="stack" id="glossary" aria-labelledby="gloss-h">
            <h2 id="gloss-h" className="help-section"><BookOpen size={18} aria-hidden="true" /> Glossary</h2>
            <div className="card stack">{GLOSSARY.map((t) => <Hit key={t.term} hit={{ kind: "term", item: t }} />)}</div>
          </section>

          <section className="stack" id="shortcuts" aria-labelledby="sc-h">
            <h2 id="sc-h" className="help-section"><Keyboard size={18} aria-hidden="true" /> Keyboard shortcuts</h2>
            <div className="card">
              <ul className="help-list" style={{ listStyle: "none", paddingLeft: 0 }}>
                {SHORTCUTS.map((s) => <li key={s.keys}><kbd className="kbd">{s.keys}</kbd> {s.action}</li>)}
              </ul>
            </div>
          </section>

          <p className="small muted">
            Still stuck? Open an issue on the <a href="https://github.com/Mahesh9teen/BackhaulLoop/issues">GitHub repository</a>. BackhaulLoop is a prototype: it connects businesses but is not a carrier, does not move money and does not provide insurance.
          </p>
        </>
      )}
    </div>
  );
}
