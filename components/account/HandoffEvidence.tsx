"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { assertPhotoMetadata } from "@/lib/handoffEvidence";
import { authedJson } from "@/lib/session";
import { PhotoAiCheck } from "./PhotoAiCheck";
import { errMessage } from "./errors";

type Stage = "pickup" | "delivery";

/**
 * Presigned upload to S3, then server-side verification and recording. If only the confirmation fails, the uploaded
 * key is kept in this component so it can be retried without uploading the photo again.
 */
export function HandoffUploader({ requestId, stage, disabled, onRecorded, onPendingChange }: {
  requestId: string; stage: Stage; disabled?: boolean; onRecorded: () => Promise<void> | void; onPendingChange?: (pending: boolean) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setPending = (key: string | null) => { setPendingKey(key); onPendingChange?.(key !== null); };

  async function confirm(key: string) {
    const result = await authedJson<{ status?: string }>("/api/handoff", { method: "PUT", body: JSON.stringify({ requestId, stage, key }) });
    if (!result.status) throw new Error("No handoff confirmation returned.");
    setPending(null);
    const delivered = result.status === "delivered";
    toast({
      tone: "success", title: delivered ? "Delivered" : stage === "delivery" ? "Delivery evidence saved" : "Pickup photo verified",
      description: delivered ? "Both ledgers were credited exactly once." : stage === "delivery" ? "Awaiting recipient code. No ledger credit yet." : "Uploaded object metadata verified in Amazon S3.",
    });
    await onRecorded();
  }

  async function run(work: () => Promise<void>, failure: string) {
    setBusy(true); setError(null);
    try { await work(); }
    catch (err) { setError(errMessage(err)); toast({ tone: "error", title: failure, description: errMessage(err) }); }
    finally { setBusy(false); }
  }

  const upload = (file: File | undefined) => file && run(async () => {
    assertPhotoMetadata({ ContentLength: file.size, ContentType: file.type, ETag: "pre-upload" });
    const presign = await authedJson<{ key?: string; uploadUrl?: string }>("/api/handoff", {
      method: "POST", body: JSON.stringify({ requestId, stage, contentType: file.type, sizeBytes: file.size }),
    });
    if (!presign.uploadUrl || !presign.key) throw new Error("Could not prepare the upload");
    const put = await fetch(presign.uploadUrl, { method: "PUT", headers: { "content-type": file.type }, body: file });
    if (!put.ok) throw new Error("The photo upload to Amazon S3 failed");
    setPending(presign.key);
    await confirm(presign.key);
  }, "Photo upload failed");

  return <div className="stack" style={{ marginTop: "0.6rem" }}>
    {pendingKey ? <div className="callout small">
      Photo uploaded; database confirmation may not have reached this tab. Retry with the same photo key without another upload. Keep this tab open until confirmed.
      <div className="btn-row"><Button type="button" size="sm" variant="primary" loading={busy} onClick={() => void run(() => confirm(pendingKey), "Couldn't confirm the handoff")}>Retry handoff confirmation</Button></div>
    </div> : <div className="field">
      <label htmlFor={`photo-${requestId}-${stage}`}>{stage === "pickup" ? "Pickup" : "Delivery"} crate photo → Amazon S3</label>
      <input id={`photo-${requestId}-${stage}`} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={disabled || busy}
        onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
    </div>}
    {error && <div className="alert" role="alert">{error}</div>}
  </div>;
}

/** Opens a recorded proof photo inline through a 60-second link issued only to the accepted parties. */
export function HandoffPhotoViewer({ requestId, stage }: { requestId: string; stage: Stage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy(true); setError(null);
    try {
      const result = await authedJson<{ url?: string }>(`/api/handoff?requestId=${encodeURIComponent(requestId)}&stage=${stage}`);
      if (!result.url) throw new Error("No photo link returned.");
      setUrl(result.url);
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }

  const label = stage === "pickup" ? "pickup" : "delivery";
  return <div className="stack">
    {url
      ? <figure style={{ margin: 0 }}>
        {/* A short-lived presigned S3 URL: next/image would proxy it and break the signature. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={`Recorded ${label} crate photo`} style={{ display: "block", maxWidth: "100%", maxHeight: 360, borderRadius: 12, border: "1px solid var(--border)" }} onError={() => { setUrl(null); setError("The photo link expired. Open it again."); }} />
        <figcaption className="small muted">Recorded {label} photo. It is evidence of what was uploaded, not certified proof of condition.</figcaption>
      </figure>
      : <div><Button type="button" size="sm" loading={busy} onClick={() => void open()}>View {label} photo</Button></div>}
    <PhotoAiCheck requestId={requestId} stage={stage} />
    {error && <div className="alert" role="alert">{error}</div>}
  </div>;
}
