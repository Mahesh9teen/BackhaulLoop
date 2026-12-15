"use client";

import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { errMessage } from "@/components/account/errors";

interface ExceptionRow { id: string; category: string; note: string; resolution: string | null; resolved_at: string | null; created_at: string }
export function DeliveryExceptions({ requestId }: { requestId: string }) {
  const [rows, setRows] = useState<ExceptionRow[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      try {
        const result = await backend().from("delivery_exceptions").select("id,category,note,resolution,resolved_at,created_at")
          .eq("request_id", requestId).order("created_at", { ascending: false }).limit(50);
        if (result.error) throw result.error;
        if (active) { setRows((result.data ?? []) as ExceptionRow[]); setError(null); }
      } catch (err) { if (active) setError(errMessage(err)); }
    }
    void load();
    return () => { active = false; };
  }, [requestId, version, open]);
  async function submit(e: FormEvent<HTMLFormElement>, id?: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(null);
    try {
      const result = id ? await backend().rpc("resolve_delivery_exception", { p_exception_id: id, p_resolution: String(data.get("resolution")).trim() })
        : await backend().rpc("log_delivery_exception", { p_request_id: requestId, p_category: String(data.get("category")), p_note: String(data.get("note")).trim() });
      if (result.error) throw result.error;
      form.reset(); setVersion((v) => v + 1);
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <details className="stack" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>Delivery exceptions · latest 50</summary>
    <p className="small muted">Shared with the two authorised parties. Do not include personal data. Recording or resolving an issue does not settle a claim, trigger a refund or change delivery status.</p>
    {error && <div className="alert" role="alert">{error} <button type="button" className="btn small" onClick={() => setVersion((v) => v + 1)}>Retry exceptions</button></div>}
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <div className="field"><label htmlFor={`exception-kind-${requestId}`}>Exception category</label><select id={`exception-kind-${requestId}`} name="category"><option value="delay">Delay</option><option value="damage">Damage</option><option value="other">Other</option></select></div>
      <div className="field"><label htmlFor={`exception-note-${requestId}`}>Exception note</label><textarea id={`exception-note-${requestId}`} name="note" maxLength={500} required /></div>
      <div><Button loading={busy} size="sm">Record exception</Button></div>
    </form>
    {rows.map((row) => <div className="note-box stack" key={row.id}>
      <strong>{row.category} · {row.resolved_at ? "resolved" : "open"}</strong><span>{row.note}</span>
      {row.resolution ? <span>Resolution: {row.resolution}</span> : <form className="stack" onSubmit={(e) => void submit(e, row.id)}>
        <div className="field"><label htmlFor={`resolution-${row.id}`}>Resolution note</label><textarea id={`resolution-${row.id}`} name="resolution" maxLength={500} required /></div>
        <div><Button size="sm" loading={busy}>Resolve exception</Button></div>
      </form>}
    </div>)}
  </details>;
}
