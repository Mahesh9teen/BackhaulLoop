"use client";

import { useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "./errors";

export function CancelLoopButton({ requestId, disabled, onCancelled }: { requestId: string; disabled?: boolean; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  async function cancel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get("reason")).trim();
    setBusy(true);
    setError(null);
    try {
      const result = await backend().rpc("cancel_loop", { p_request_id: requestId, p_reason: reason });
      if (result.error) throw result.error;
      setOpen(false);
      toast({ tone: "success", title: "Loop cancelled", description: "Reserved capacity is available again. No cancellation fee or refund is processed." });
      onCancelled();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <>
    <Button size="sm" disabled={disabled} onClick={() => { setError(null); setOpen(true); }}>Cancel loop</Button>
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title="Cancel this loop?" description="Cancellation is final and allowed only before pickup. This releases the reserved space; post a new request to book again.">
      <form className="stack" onSubmit={cancel}>
        <div className="field"><label htmlFor={`cancel-${requestId}`}>Cancellation reason</label><textarea id={`cancel-${requestId}`} name="reason" maxLength={300} required /></div>
        {error && <div className="alert" role="alert">{error}</div>}
        <div className="btn-row"><Button loading={busy} variant="primary">Confirm cancellation</Button><Button type="button" disabled={busy} onClick={() => setOpen(false)}>Keep loop</Button></div>
      </form>
    </Modal>
  </>;
}
