"use client";

import { CheckCircle2, Copy, Link2, Share2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { backend } from "@/lib/backend";
import { trackingUrl } from "@/lib/sharedTracking";
import { errMessage } from "./errors";

interface ShareStatus { active: boolean; expires_at: string | null; last_viewed_at: string | null }

/** Sender panel: create a recipient tracking link (optionally carrying the delivery code in the URL fragment) and revoke it. */
export function ShareTracking({ requestId, codeRequired, delivered }: { requestId: string; codeRequired: boolean; delivered: boolean }) {
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [includeCode, setIncludeCode] = useState(codeRequired);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await backend().rpc("tracking_share_status", { p_request_id: requestId });
    if (result.error) throw result.error;
    setStatus(result.data as ShareStatus);
  }, [requestId]);

  useEffect(() => {
    let active = true;
    // Mount-time status read: state is only set after the awaited request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((err: unknown) => { if (active) setError(errMessage(err)); });
    return () => { active = false; };
  }, [load]);

  async function act(work: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await work(); await load(); }
    catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }

  const create = () => act(async () => {
    const created = await backend().rpc("create_tracking_share", { p_request_id: requestId });
    if (created.error) throw created.error;
    const token = (created.data as { token?: string } | null)?.token;
    if (!token) throw new Error("No tracking link was returned.");
    let code: string | null = null;
    if (codeRequired && includeCode) {
      const issued = await backend().rpc("issue_recipient_code", { p_request_id: requestId });
      if (issued.error) throw issued.error;
      if (typeof issued.data !== "string") throw new Error("No recipient code returned.");
      code = issued.data;
    }
    setCopied(false);
    setLink(trackingUrl(window.location.origin, token, code));
  });

  const revoke = () => act(async () => {
    const result = await backend().rpc("revoke_tracking_share", { p_request_id: requestId });
    if (result.error) throw result.error;
    setLink(null);
  });

  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { setError("Couldn't copy automatically. Select the link and copy it manually."); }
  }

  if (delivered) return null;
  return <section className="stack callout" aria-label="Recipient tracking link">
    <strong><Link2 size={14} style={{ verticalAlign: -2 }} aria-hidden="true" /> Recipient tracking link</strong>
    <p className="small muted">
      Anyone with the link, no sign-in needed, sees this delivery&apos;s status, the destination area, estimates and the van&apos;s position only while your stop is the driver&apos;s next one.
      Never your business name, notes, weight or pickup address. It expires after 72 hours and you can revoke it any time.
    </p>
    {codeRequired && <label className="small"><input type="checkbox" checked={includeCode} disabled={busy} onChange={(e) => setIncludeCode(e.target.checked)} /> Include a new recipient code in the link (replaces any earlier code). It travels after the # so it is never sent to a server.</label>}
    {link && <div className="stack">
      <input readOnly value={link} aria-label="Recipient tracking link" onFocus={(e) => e.currentTarget.select()} />
      <div className="btn-row">
        <Button type="button" size="sm" icon={copied ? <CheckCircle2 size={14} /> : <Copy size={14} />} onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Button>
        {typeof navigator !== "undefined" && "share" in navigator && <Button type="button" size="sm" icon={<Share2 size={14} />} onClick={() => void navigator.share({ title: "Track my delivery", url: link }).catch(() => undefined)}>Share…</Button>}
      </div>
      <p className="small muted">This is the only time the link is shown; only a hash is stored. Creating another link replaces this one.</p>
    </div>}
    <div className="btn-row">
      <Button type="button" size="sm" variant="primary" loading={busy} onClick={() => void create()}>{status?.active ? "Replace link" : "Create tracking link"}</Button>
      {status?.active && <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void revoke()}>Revoke link</Button>}
    </div>
    {status?.active && <p className="small muted">A link is active until {status.expires_at ? new Date(status.expires_at).toLocaleString() : "expiry"}{status.last_viewed_at ? `; last opened ${new Date(status.last_viewed_at).toLocaleString()}` : "; not opened yet"}.</p>}
    {error && <div className="alert" role="alert">{error}</div>}
  </section>;
}
