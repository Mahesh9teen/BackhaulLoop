"use client";

import { ScanSearch } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/primitives";
import { LEVEL_TEXT, verdictLevel, verdictNotes, type PhotoVerdict } from "@/lib/aiPhoto";
import { authedJson } from "@/lib/session";
import { errMessage } from "./errors";

interface Reply { verdict: PhotoVerdict; cached: boolean; saved?: boolean; modelId?: string; checkedAt?: string }
const TONE = { ok: "green", review: "amber", concern: "red" } as const;

/** Advisory AI look at one recorded handoff photo. Opt-in per photo; the result is stored once and visible to both businesses. */
export function PhotoAiCheck({ requestId, stage }: { requestId: string; stage: "pickup" | "delivery" }) {
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true); setError(null);
    try {
      setReply(await authedJson<Reply>("/api/ai-cargo", { method: "POST", body: JSON.stringify({ mode: "photo", requestId, stage }) }));
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }

  const level = reply ? verdictLevel(reply.verdict) : null;
  return <section className="stack" aria-label={`AI ${stage} photo check`}>
    {!reply && <>
      <div><Button type="button" size="sm" icon={<ScanSearch size={14} />} loading={busy} onClick={() => void run()}>Check this photo with AI</Button></div>
      <p className="small muted">Sends this photo to Amazon Bedrock in this app&apos;s AWS account to look for visible problems. The answer is advisory, is shown to both businesses, and never affects payment, delivery or the ledger.</p>
    </>}
    {error && <div className="alert" role="alert">{error}</div>}
    {reply && level && <div className="callout stack" role="status">
      <p style={{ margin: 0 }}><Badge tone={TONE[level]}>{LEVEL_TEXT[level]}</Badge>{" "}<span className="small muted">{reply.cached ? "saved result" : "new result"}{reply.modelId ? ` · ${reply.modelId}` : ""}</span></p>
      <p className="small" style={{ margin: 0 }}>{reply.verdict.summary}</p>
      {verdictNotes(reply.verdict).length > 0 && <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>{verdictNotes(reply.verdict).map((n) => <li key={n}>{n}</li>)}</ul>}
      {reply.verdict.concerns.length > 0 && <ul className="small muted" style={{ margin: 0, paddingLeft: "1.1rem" }}>{reply.verdict.concerns.map((c) => <li key={c}>{c}</li>)}</ul>}
      <p className="small muted" style={{ margin: 0 }}>An AI reading of one photo, not an inspection or certification of condition or temperature.{reply.saved === false ? " This result could not be saved and will be recomputed next time." : ""}</p>
    </div>}
  </section>;
}
