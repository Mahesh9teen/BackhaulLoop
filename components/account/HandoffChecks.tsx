"use client";

import { useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";
import { Button } from "@/components/ui/Button";
import { errMessage } from "./errors";

export function HandoffChecks({ id, driver, loadingRequired, loadingChecked, codeRequired, evidenceSaved, onChanged }: {
  id: string; driver: boolean; loadingRequired: boolean; loadingChecked: boolean; codeRequired: boolean; evidenceSaved: boolean; onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>, action: "loading" | "issue" | "confirm") {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    try {
      const result = action === "loading" ? await backend().rpc("record_loading_check", { p_request_id: id,
        p_vehicle_checked: data.get("vehicle") === "on", p_secured: data.get("secured") === "on", p_separation_checked: data.get("separation") === "on" })
        : action === "issue" ? await backend().rpc("issue_recipient_code", { p_request_id: id })
          : await backend().rpc("confirm_recipient_code", { p_request_id: id, p_code: String(data.get("code")).trim() });
      if (result.error) throw result.error;
      if (action === "issue") {
        if (typeof result.data !== "string") throw new Error("No recipient code returned.");
        setIssuedCode(result.data);
      }
      if (action === "confirm") {
        const confirmation = result.data as { ok?: boolean; status?: string; error?: string; attempts_left?: number } | null;
        if (confirmation?.ok !== true || confirmation.status !== "delivered") throw new Error(`${confirmation?.error ?? "No completed recipient confirmation returned"}${confirmation?.attempts_left != null ? ` (${confirmation.attempts_left} attempts left)` : ""}`);
      }
      await onChanged();
    } catch (err) { setError(errMessage(err)); }
    finally { setBusy(false); }
  }
  return <div className="stack" style={{ marginTop: 8 }}>
    {loadingRequired && (loadingChecked ? <p className="small">Driver loading check recorded.</p> : driver ? <form className="stack" onSubmit={(e) => void submit(e, "loading")}>
      <p className="small muted">Resolve all pending proposals first. This checklist records your declarations, not an inspection or cold-chain certification.</p>
      <label className="small"><input type="checkbox" name="vehicle" required /> Vehicle and assigned bay are suitable for this cargo</label>
      <label className="small"><input type="checkbox" name="secured" required /> Cargo is secured for transport</label>
      <label className="small"><input type="checkbox" name="separation" required /> Separation and any required temperature controls checked</label>
      <div><Button loading={busy}>Record loading check</Button></div>
    </form> : <p className="small muted">The driver must record the loading checklist before pickup evidence can be confirmed.</p>)}
    {codeRequired && <p className="small muted">Delivery requires a recipient code as well as evidence. Five wrong attempts lock confirmation until the sender reissues. Code possession is not identity verification.</p>}
    {codeRequired && !driver && <form className="stack" onSubmit={(e) => void submit(e, "issue")}>
      <div><Button loading={busy}>Issue / replace recipient code</Button></div>
      {issuedCode && <p className="small" role="status">Share privately with your recipient only: <strong>{issuedCode}</strong>. Replacing it invalidates the previous code. Keep this tab open or issue a replacement if lost.</p>}
    </form>}
    {codeRequired && evidenceSaved && <p className="callout small">Delivery evidence saved. Awaiting recipient code; not delivered and no ledger credit yet.</p>}
    {codeRequired && driver && evidenceSaved && <form className="stack" onSubmit={(e) => void submit(e, "confirm")}>
      <div className="field"><label htmlFor={`recipient-${id}`}>Code provided by recipient</label><input id={`recipient-${id}`} name="code" type="password" autoComplete="off" minLength={12} maxLength={12} pattern="[0-9a-fA-F]{12}" required /></div>
      <div><Button variant="primary" loading={busy}>Confirm recipient and complete delivery</Button></div>
    </form>}
    {error && <div className="alert" role="alert">{error}</div>}
  </div>;
}
