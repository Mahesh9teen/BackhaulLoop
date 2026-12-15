import {
  ArrowRight,
  Camera,
  Check,
  Database,
  Globe2,
  KeyRound,
  Languages,
  Layers3,
  Lock,
  PiggyBank,
  Radar,
  Repeat2,
  Route,
  ShieldCheck,
  Sparkles,
  Truck,
  Wallet,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { HeroVisual } from "@/components/landing/HeroVisual";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { Logo } from "@/components/shell/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { Badge, IconChip } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/Reveal";

const PRODUCERS = ["Urban farms", "Sourdough micro-bakeries", "Florists", "Coffee roasters", "Creameries", "Independent cafés"];

const VECTOR_BARS: Array<[string, number]> = [["Chilled", 100], ["Upright", 90], ["Allergen-free", 90], ["Odour barrier", 80]];

export default function Home() {
  return (
    <div className="ambient" style={{ overflow: "clip" }}>
      <div className="grid-bg" />
      <LandingHeader />

      <main>
        {/* Hero */}
        <section className="hero">
          <div className="container hero-grid">
            <div>
              <Link href="/dashboard/simulator" className="announce anim-up">
                <span className="tag">LIVE</span>
                Try the zero-login simulator <ArrowRight size={14} />
              </Link>
              <h1 className="anim-up delay-1">
                <span className="text-grad">Every empty return trip</span>{" "}
                is a delivery <span className="text-brand">waiting to happen.</span>
              </h1>
              <p className="lead anim-up delay-2">
                BackhaulLoop matches an empty van&apos;s drive home with a neighbouring business&apos;s waiting delivery along the exact same road, with automated cargo safety and blind competitor privacy.
              </p>
              <div className="hero-cta anim-up delay-3">
                <ButtonLink href="/dashboard/simulator" variant="primary" size="lg" icon={<Radar size={18} />}>Run the live simulator</ButtonLink>
                <ButtonLink href="/dashboard" size="lg" iconRight={<ArrowRight size={16} />}>Open dashboard</ButtonLink>
              </div>
              <div className="hero-proof anim-up delay-4">
                <span><Check size={16} /> No login for the demo</span>
                <span><Check size={16} /> Rivals never see addresses</span>
                <span><Check size={16} /> $0/mo on Amplify Basic</span>
              </div>
            </div>
            <HeroVisual />
          </div>
        </section>

        {/* Built for */}
        <section className="trust">
          <div className="container">
            <p>Built for neighbourhood producers</p>
            <div className="trust-row">
              {PRODUCERS.map((p) => (
                <span key={p} className="trust-chip"><Truck size={15} />{p}</span>
              ))}
            </div>
          </div>
        </section>

        {/* Problem */}
        <section className="l-section">
          <div className="container">
            <Reveal className="l-head">
              <span className="eyebrow"><Sparkles size={14} /> The problem</span>
              <h2>Could the road home carry more value?</h2>
              <p>We are testing whether nearby producers can share spare van capacity without compromising handling needs or address privacy. Customer demand and real-world savings are not yet validated.</p>
            </Reveal>
            <div className="problem-grid">
              <Reveal delay={0}>
                <div className="card glass hover" data-spotlight>
                  <div className="big-stat text-brand"><Truck size={40} aria-hidden="true" /></div>
                  <h3>Empty return capacity</h3>
                  <p className="muted small" style={{ margin: 0 }}>Our hypothesis: some producers have unused capacity on trips they already drive. A local pilot will measure how often routes and schedules align.</p>
                </div>
              </Reveal>
              <Reveal delay={0.08}>
                <div className="card glass hover" data-spotlight>
                  <div className="big-stat" style={{ color: "var(--danger)" }}><Wallet size={40} aria-hidden="true" /></div>
                  <h3>Delivery trade-offs</h3>
                  <p className="muted small" style={{ margin: 0 }}>Cost, handling requirements and address access may influence delivery choices. The simulator uses illustrative pricing, not measured customer savings.</p>
                </div>
              </Reveal>
              <Reveal delay={0.16}>
                <div className="card glass hover" data-spotlight>
                  <div className="big-stat text-grad">0</div>
                  <h3>addresses shared early</h3>
                  <p className="muted small" style={{ margin: 0 }}>with BackhaulLoop, exact locations stay private until both sides accept.</p>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Product bento */}
        <section className="l-section" id="product">
          <div className="container">
            <Reveal className="l-head">
              <span className="eyebrow"><Layers3 size={14} /> The product</span>
              <h2>One database. Geometry, safety and privacy.</h2>
              <p>PostGIS, pgvector and row-level security run inside a single PostgreSQL 17, so matching is one transaction, not three services.</p>
            </Reveal>

            <div className="bento">
              <Reveal spotlight className="card glass hover tile wide">
                <IconChip><Route size={18} /></IconChip>
                <h3>Directional corridor matching</h3>
                <p>Both pickup and drop-off must sit within the driver&apos;s detour limit, and the drop-off has to come after the pickup along the road, so a van never turns around.</p>
                <div className="tile-visual">
                  <div className="row">
                    <Badge tone="green"><Check size={12} />Within 800 m corridor</Badge>
                    <Badge tone="green"><Check size={12} />Forward only</Badge>
                    <Badge tone="red">Backtracking rejected</Badge>
                  </div>
                </div>
              </Reveal>

              <Reveal spotlight className="card glass hover tile" delay={0.08}>
                <IconChip tone="amber"><Lock size={18} /></IconChip>
                <h3>Blind competitor privacy</h3>
                <p>Rivals see zones. Exact addresses unlock only after both sides accept.</p>
                <div className="tile-visual mini-lock">
                  <div className="row-lock"><span>Zone B → Zone E</span><Lock size={14} /></div>
                  <div className="row-lock"><span className="blur">12 Oak Street, Eastside</span><Badge tone="amber">Locked</Badge></div>
                </div>
              </Reveal>

              <Reveal spotlight className="card glass hover tile" delay={0.04}>
                <IconChip tone="violet"><ShieldCheck size={18} /></IconChip>
                <h3>Cargo-safety vectors</h3>
                <p>Fragile florals never ride beside compost. pgvector ranks the safe pairings.</p>
                <div className="tile-visual vec-bars">
                  {VECTOR_BARS.map(([name, pct]) => (
                    <div key={name}><span>{name}</span><span className="bar"><i style={{ width: `${pct}%` }} /></span></div>
                  ))}
                </div>
              </Reveal>

              <Reveal spotlight className="card glass hover tile" delay={0.12}>
                <IconChip tone="blue"><Languages size={18} /></IconChip>
                <h3>Multilingual handoff</h3>
                <p>Handling notes reach the driver in their language via Amazon Translate.</p>
                <div className="tile-visual">
                  <div className="note-box small" style={{ marginBottom: 6 }}>Mantener refrigerado a 4 °C. No apilar.<small>Español · Amazon Translate</small></div>
                </div>
              </Reveal>

              <Reveal spotlight className="card glass hover tile" delay={0.2}>
                <IconChip tone="amber"><PiggyBank size={18} /></IconChip>
                <h3>Savings ledger</h3>
                <p>Every closed loop credits both businesses, with crate photos on S3 as proof.</p>
                <div className="tile-visual row">
                  <Badge tone="green"><Wallet size={12} />Saved</Badge>
                  <Badge tone="blue"><Camera size={12} />Proof photo</Badge>
                  <Badge tone="violet"><Database size={12} />Postgres-written</Badge>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="l-section" id="how">
          <div className="container">
            <Reveal className="l-head">
              <span className="eyebrow"><Repeat2 size={14} /> How it works</span>
              <h2>From empty van to paid loop in three steps.</h2>
            </Reveal>
            <div className="steps">
              {[
                ["1", "Post the road home", "Trace your empty return route with a detour limit, or drop pickup and drop-off pins for something that needs to move.", Route],
                ["2", "Match safely", "The engine keeps only forward-moving, in-corridor, cargo-safe pairs and splits the savings fairly between sender and driver.", ShieldCheck],
                ["3", "Handshake & hand off", "Both sides accept, addresses unlock, notes are translated, crate photos go to S3, and both ledgers are credited.", Camera],
              ].map(([n, title, body, Icon], i) => {
                const I = Icon as typeof Route;
                return (
                  <Reveal key={n as string} delay={i * 0.08}>
                    <div className="card glass step hover">
                      <span className="n">{n as string}</span>
                      <I size={20} style={{ color: "var(--brand)" }} />
                      <h3>{title as string}</h3>
                      <p>{body as string}</p>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* Architecture */}
        <section className="l-section" id="architecture">
          <div className="container">
            <Reveal className="l-head">
              <span className="eyebrow"><Globe2 size={14} /> Architecture</span>
              <h2>Built on the new AWS Amplify.</h2>
              <p>Hosting, Better Auth, a data API and PostgreSQL 17 in one account, with S3 and Translate around it.</p>
            </Reveal>
            <Reveal>
              <div className="card glass">
                <div className="arch">
                  <span className="node"><Globe2 size={16} />Next.js on Amplify</span><ArrowRight size={16} className="arrow" />
                  <span className="node"><KeyRound size={16} />Better Auth</span><ArrowRight size={16} className="arrow" />
                  <span className="node"><Layers3 size={16} />PostgREST data API</span><ArrowRight size={16} className="arrow" />
                  <span className="node"><Database size={16} />PostgreSQL 17</span>
                </div>
                <div className="arch-db">
                  <Badge tone="green">PostGIS</Badge>
                  <Badge tone="violet">pgvector</Badge>
                  <Badge tone="amber">Row-level security</Badge>
                  <Badge tone="blue"><Warehouse size={12} />Amazon S3</Badge>
                  <Badge tone="blue"><Languages size={12} />Amazon Translate</Badge>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Pricing */}
        <section className="l-section" id="pricing">
          <div className="container">
            <Reveal className="l-head">
              <span className="eyebrow"><Wallet size={14} /> Cost to run</span>
              <h2>Runs on the free tier. Scales when you do.</h2>
            </Reveal>
            <div className="price-grid">
              <Reveal>
                <div className="card glass" style={{ height: "100%", borderColor: "color-mix(in srgb, var(--brand) 45%, transparent)" }}>
                  <Badge tone="green">Current setup</Badge>
                  <div className="price-big text-brand" style={{ marginTop: 14 }}>$0<span className="muted" style={{ fontSize: "1rem", fontWeight: 500 }}> / month</span></div>
                  <p className="muted small">Amplify Basic plan, within its monthly allowances.</p>
                  <ul className="cost-list">
                    <li><span>Hosting + PostgreSQL + Better Auth</span><b>Included</b></li>
                    <li><span>Amazon S3 crate photos</span><b>Free tier</b></li>
                    <li><span>Amazon Translate</span><b>Free tier</b></li>
                    <li><span>Third-party LLM or map APIs</span><b>None</b></li>
                  </ul>
                </div>
              </Reveal>
              <Reveal delay={0.08}>
                <div className="card glass" style={{ height: "100%" }}>
                  <Badge tone="violet">When you grow</Badge>
                  <div className="price-big" style={{ marginTop: 14 }}>$20<span className="muted" style={{ fontSize: "1rem", fontWeight: 500 }}> / month</span></div>
                  <p className="muted small">Amplify Pro for larger allowances and more capacity.</p>
                  <ul className="cost-list">
                    <li><span>Backend capacity</span><b>Up to 4 BCUs</b></li>
                    <li><span>Point-in-time recovery</span><b>7 days</b></li>
                    <li><span>Firewall custom rules</span><b>Included</b></li>
                    <li><span>Always-awake backend</span><b>No 7-day pause</b></li>
                  </ul>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="l-section">
          <div className="container">
            <Reveal>
              <div className="cta-panel">
                <h2><span className="text-grad">Put your empty miles to work.</span></h2>
                <p>Run the simulator in seconds, no account needed, then post your own return trip.</p>
                <div className="row" style={{ justifyContent: "center" }}>
                  <ButtonLink href="/dashboard/simulator" variant="primary" size="lg" icon={<Radar size={18} />}>Launch the simulator</ButtonLink>
                  <ButtonLink href="/account" size="lg">Create an account</ButtonLink>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="l-footer">
        <div className="container">
          <div className="row" style={{ gap: 14 }}>
            <Logo />
            <span>Built for the AWS &ldquo;Amplify Your Ideas&rdquo; hackathon.</span>
          </div>
          <div className="links">
            <Link href="/dashboard">Dashboard</Link>
            <Link href="/dashboard/simulator">Simulator</Link>
            <Link href="/account">Sign in</Link>
          </div>
          <div className="small">Simulator prices and CO₂ figures use illustrative demo assumptions.</div>
        </div>
      </footer>
    </div>
  );
}
