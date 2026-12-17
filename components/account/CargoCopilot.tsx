"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/primitives";
import { CARGO_TRAITS, MAX_CARGO_TEXT, type CargoAdvice } from "@/lib/aiCargo";
import { authedJson } from "@/lib/session";
import { errMessage } from "./errors";

interface Reply { advice: CargoAdvice; aiEnabled: boolean; note?: string }
const TONE = { low: "amber", medium: "blue", high: "green" } as const;

/** Suggests cargo traits and a handling note from a description. Advisory: nothing changes until the user applies it. */
export function CargoCopilot({ applied, onApply, onRevert }: { applied: CargoAdvice | null; onApply: (advice: CargoAdvice) => void; onRevert: () => void }) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function suggest() {
    setBusy(true); setError(null);
    try {
      setReply(await authedJson<Reply>("/api/ai-cargo", { method: "POST", body: JSON.stringify({ mode: "describe", text }) }));
    } catch (err) {
      setError(errMessage(err));
    } finally { setBusy(false); }
  }

  const advice = reply?.advice;
  return <section className="callout stack" aria-label="Cargo copilot">
    <strong><Sparkles size={15} style={{ verticalAlign: -2 }} aria-hidden="true" /> Cargo copilot</strong>
    <div className="field">
      <label htmlFor="cargo-description">Describe your goods (optional)</label>
      <textarea id="cargo-description" value={text} maxLength={MAX_CARGO_TEXT} rows={2} placeholder="e.g. 3 crates of warm sourdough loaves and a tray of nut-free cookies"
        onChange={(e) => setText(e.target.value)} />
      <span className="small muted">Sends only this description to Amazon Bedrock in this app&apos;s AWS account (or uses offline rules when AI is off). Suggestions are advisory; matching still enforces the hard safety rules.</span>
    </div>
    <div className="btn-row">
      <Button type="button" size="sm" loading={busy} disabled={text.trim().length < 3} onClick={() => void suggest()}>Suggest traits</Button>
      {applied && <Button type="button" size="sm" variant="ghost" onClick={onRevert}>Use the preset instead</Button>}
    </div>
    {error && <div className="alert" role="alert">{error}</div>}
    {reply && advice && <div className="stack" role="status">
      <p className="small" style={{ margin: 0 }}>
        <strong>{advice.label}</strong>{" "}<Badge tone={TONE[advice.confidence]}>{advice.confidence} confidence</Badge>{" "}
        <Badge tone="dark">{advice.source === "model" ? "AI suggestion" : "offline rules"}</Badge>
        {advice.closestPreset && <span className="muted"> · closest preset: {advice.closestPreset}</span>}
      </p>
      {reply.note && <p className="small muted" style={{ margin: 0 }}>{reply.note}</p>}
      <ul className="small" style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4 }}>
        {CARGO_TRAITS.map((trait, i) => <li key={trait.key} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) 2fr", alignItems: "center", gap: 8 }}>
          <span>{trait.label}</span><meter min={0} max={1} value={advice.profile[i]} aria-label={`${trait.label}: ${advice.profile[i]}`} style={{ width: "100%" }} />
        </li>)}
      </ul>
      {advice.raisedByGuardrails.length > 0 && <p className="small" style={{ margin: 0 }}>Raised for safety because the description clearly calls for it: {advice.raisedByGuardrails.join(", ")}.</p>}
      {advice.concerns.length > 0 && <ul className="small muted" style={{ margin: 0, paddingLeft: "1.1rem" }}>{advice.concerns.map((c) => <li key={c}>{c}</li>)}</ul>}
      <p className="small" style={{ margin: 0 }}>Handling note: {advice.handlingNote}</p>
      <div><Button type="button" size="sm" variant="primary" onClick={() => onApply(advice)}>Use these traits and note</Button></div>
    </div>}
    {applied && <p className="small" role="status" style={{ margin: 0 }}>Using the {applied.source === "model" ? "AI-suggested" : "rule-based"} traits above for this delivery. Check them before posting.</p>}
  </section>;
}
