"use client";

import { Download, LogOut, MonitorSmartphone, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { downloadFile } from "@/components/ui/downloadCsv";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { confirmsErase, describeSession, ERASE_PHRASE, eraseErrorMessage, exportFilename, type ErasureResult } from "@/lib/accountData";
import { backend } from "@/lib/backend";
import { authedJson } from "@/lib/session";
import { useI18n } from "@/lib/useI18n";
import { errMessage } from "./errors";

/** Downloads everything the account holds as one JSON file. The database builds it from the caller's own rows only. */
export function DataExportCard() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async () => {
    setBusy(true); setMessage(null);
    try {
      const { data, error } = await backend().rpc("export_my_data");
      if (error || !data) throw error ?? new Error("Nothing to export.");
      downloadFile(exportFilename(new Date()), JSON.stringify(data, null, 2), "application/json");
      setMessage({ ok: true, text: "Your file is downloading." });
    } catch (err) {
      setMessage({ ok: false, text: `We could not build your export. ${errMessage(err)}` });
    } finally {
      setBusy(false);
    }
  };

  return <section className="card stack" aria-label="Download your data">
    <CardHeader icon={<IconChip tone="blue"><Download size={17} /></IconChip>} title="Download your data"
      sub="Your profile, contact details, trips, deliveries, ledger, statements and notifications as one JSON file." />
    <p className="small muted" style={{ margin: 0 }}>Other businesses&apos; names, numbers, notes and photos are never in it, and neither are push-notification secrets.</p>
    <div><Button onClick={run} loading={busy}><Download size={15} /> {t("Download my data")}</Button></div>
    {message && <div className={message.ok ? "note-box small" : "alert"} role={message.ok ? "status" : "alert"}>{message.text}</div>}
  </section>;
}

interface SessionRow { id: string; token: string; userAgent?: string; ipAddress?: string; createdAt: string; updatedAt: string }

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unknown" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/** Where the account is signed in, with the means to end any session. Ending the current one signs this browser out. */
export function SessionsCard() {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data, error: err } = await backend().auth.listSessions();
      if (err) throw err;
      setSessions([...(data?.sessions ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      setError(null);
    } catch (err) {
      setError(`We could not load your sessions. ${errMessage(err)}`);
      setSessions([]);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, run: () => Promise<{ error: unknown }>) => {
    setBusy(key);
    try {
      const { error: err } = await run();
      if (err) throw err;
      await load();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const others = Math.max((sessions?.length ?? 0) - 1, 0);

  return <section className="card stack" aria-label="Where you are signed in">
    <CardHeader icon={<IconChip tone="violet"><MonitorSmartphone size={17} /></IconChip>} title="Where you are signed in"
      sub="If you do not recognise a device, end that session." />
    {sessions === null && <p className="small muted" role="status" style={{ margin: 0 }}>Loading your sessions...</p>}
    {sessions && sessions.length > 0 && <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 8 }}>
      {sessions.map((s, i) => <li key={s.id} className="row-between small">
        <span>
          <strong>{t(describeSession(s.userAgent))}</strong> {i === 0 && <Badge tone="blue">{t("Most recent")}</Badge>}
          <br /><span className="muted">Signed in {when(s.createdAt)} · active {when(s.updatedAt)}</span>
        </span>
        <Button size="sm" loading={busy === s.id} onClick={() => act(s.id, () => backend().auth.revokeSession({ token: s.token }))}>{t("End")}</Button>
      </li>)}
    </ul>}
    {sessions && sessions.length === 0 && !error && <p className="small muted" style={{ margin: 0 }}>No active sessions were found.</p>}
    {error && <div className="alert" role="alert">{error}</div>}
    <div className="btn-row">
      {others > 0 && <Button loading={busy === "others"} onClick={() => act("others", () => backend().auth.revokeOtherSessions())}>Sign out of {others} other {others === 1 ? "session" : "sessions"}</Button>}
      <Button variant="ghost" loading={busy === "all"} onClick={() => act("all", () => backend().auth.revokeSessions())}><LogOut size={15} /> {t("Sign out everywhere")}</Button>
    </div>
  </section>;
}

/** Shown by the page once deletion succeeds. It must live above the sign-in gate, because signing out replaces the signed-in view. */
export function AccountDeletedNotice({ result }: { result: ErasureResult }) {
  const { t } = useI18n();
  return <section className="card stack" role="status" aria-label="Account deleted">
    <CardHeader icon={<IconChip tone="red"><Trash2 size={17} /></IconChip>} title="Your account has been deleted" />
    <p className="small" style={{ margin: 0 }}>
      {result.cancelledLoops > 0 ? `${result.cancelledLoops} proposed ${result.cancelledLoops === 1 ? "loop was" : "loops were"} cancelled and the other business told. ` : ""}
      {result.photosPending > 0 ? `${result.photosPending} proof photo${result.photosPending === 1 ? "" : "s"} could not be removed from storage yet; they are not linked to anyone. ` : ""}
      {t("Thank you for trying BackhaulLoop.")}
    </p>
    <div><Link className="btn" href="/">{t("Back to home")}</Link></div>
  </section>;
}

/** Permanent deletion, gated by a typed word. The server refuses while a confirmed loop is in progress. */
export function DeleteAccountCard({ onDeleted }: { onDeleted: (result: ErasureResult) => void }) {
  const { t } = useI18n();
  const { signOut } = useAccount();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmsErase(typed)) return;
    setBusy(true); setError(null);
    try {
      const result = await authedJson<ErasureResult>("/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: ERASE_PHRASE }) });
      onDeleted(result);
      await signOut().catch(() => undefined);
    } catch (err) {
      setError(eraseErrorMessage(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  };

  return <section className="card stack" aria-label="Delete your account">
    <CardHeader icon={<IconChip tone="red"><Trash2 size={17} /></IconChip>} title="Delete your account" sub="Permanent. There is no undo." />
    {!open && <>
      <p className="small muted" style={{ margin: 0 }}>Your contact details, notifications, templates, ledger and statements are deleted, and your photos are removed. Open requests and trips disappear; proposed loops are cancelled and the other business is told.</p>
      <p className="small muted" style={{ margin: 0 }}>Finished deliveries other businesses rely on stay, without your notes or exact addresses, under a closed account. You cannot delete while a confirmed loop is in progress.</p>
      <div><Button variant="danger" onClick={() => setOpen(true)}>{t("Delete my account...")}</Button></div>
    </>}
    {open && <form className="stack" onSubmit={submit} noValidate>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="erase-confirm">{t("Type {word} to confirm", { word: ERASE_PHRASE })}</label>
        <input id="erase-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="btn-row">
        <Button type="submit" variant="danger" loading={busy} disabled={!confirmsErase(typed)}>{t("Permanently delete")}</Button>
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); setTyped(""); setError(null); }}>{t("Keep my account")}</button>
      </div>
    </form>}
  </section>;
}
