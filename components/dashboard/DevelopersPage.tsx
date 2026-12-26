"use client";

import { Code2, Copy, KeyRound, Send, Trash2, Webhook } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { useAccount } from "@/components/shell/AccountProvider";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, IconChip, PageHead, Skeleton } from "@/components/ui/primitives";
import { errMessage } from "@/components/account/errors";
import { generateApiKey, keyPrefix, KEY_EXPIRY_OPTIONS, sha256Hex } from "@/lib/apiKeys";
import { backend } from "@/lib/backend";
import { API_ENDPOINTS, curlExample, formatWhen, keyErrorMessage, keyState, VERIFY_SNIPPET, WEBHOOK_EVENTS, webhookErrorMessage } from "@/lib/developers";

interface KeyRow { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; expires_at: string | null; revoked_at: string | null }
interface HookRow { id: string; address: string; enabled: boolean; disabled_reason: string | null; last_delivered_at: string | null; created_at: string }

const randomBytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** Shows a secret exactly once, with a copy button. After it is dismissed there is no way to read it again. */
function Reveal({ label, secret, onDone }: { label: string; secret: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(secret); setCopied(true); } catch { setCopied(false); } };
  return <div className="note-box small stack" role="status" data-testid="reveal" style={{ gap: 8 }}>
    <strong>{label}</strong>
    <code style={{ overflowWrap: "anywhere", userSelect: "all" }}>{secret}</code>
    <span className="muted">Copy it now: for your security it is shown only once and cannot be recovered. If you lose it, make a new one.</span>
    <div className="btn-row"><Button size="sm" icon={<Copy size={13} />} onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</Button><Button size="sm" variant="ghost" onClick={onDone}>I have saved it</Button></div>
  </div>;
}

function ApiKeys() {
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [name, setName] = useState("");
  const [days, setDays] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await backend().from("api_keys").select("id,name,prefix,created_at,last_used_at,expires_at,revoked_at").order("created_at", { ascending: false });
    if (err) { setError(errMessage(err)); setKeys((c) => c ?? []); return; }
    setKeys((data ?? []) as KeyRow[]);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the key a name so you can recognise it later."); return; }
    setBusy("create"); setError(null);
    try {
      const key = generateApiKey(randomBytes);
      const { error: err } = await backend().rpc("register_api_key", { p_name: name.trim(), p_prefix: keyPrefix(key), p_hash: await sha256Hex(key), p_days: days ? Number(days) : null });
      if (err) throw err;
      setFresh(key); setName("");
      await load();
    } catch (err) {
      setError(keyErrorMessage(errMessage(err)));
    } finally {
      setBusy(null);
    }
  }

  async function revoke(id: string) {
    setBusy(id); setError(null);
    try {
      const { error: err } = await backend().rpc("revoke_api_key", { p_id: id });
      if (err) throw err;
      await load();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return <section className="card stack" aria-label="API keys">
    <CardHeader icon={<IconChip tone="violet"><KeyRound size={17} /></IconChip>} title="API keys" sub="Read-only access to your own loops, ledger and profile. A key can never act on your behalf." />
    {fresh && <Reveal label="Your new API key" secret={fresh} onDone={() => setFresh(null)} />}
    <form className="stack" onSubmit={create} noValidate aria-label="Create an API key">
      <div className="grid-2">
        <div className="field" style={{ marginBottom: 0 }}><label htmlFor="key-name">Name</label><input id="key-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Accounting sync" /></div>
        <div className="field" style={{ marginBottom: 0 }}><label htmlFor="key-expiry">Expires</label>
          <select id="key-expiry" value={days} onChange={(e) => setDays(e.target.value)}>{KEY_EXPIRY_OPTIONS.map((o) => <option key={o.label} value={o.days ?? ""}>{o.label}</option>)}</select></div>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div><Button type="submit" variant="primary" loading={busy === "create"}>Create key</Button></div>
    </form>
    {keys === null && <Skeleton h={40} />}
    {keys?.length === 0 && <p className="small muted" style={{ margin: 0 }}>No keys yet.</p>}
    {keys?.map((k) => {
      const state = keyState(k);
      return <div key={k.id} className="note-box small row-between" style={{ flexWrap: "wrap", gap: 8 }} data-testid="api-key">
        <span><strong>{k.name}</strong> <code>{k.prefix}…</code> <Badge tone={state === "active" ? "green" : "amber"}>{state}</Badge>
          <br /><span className="muted">Created {formatWhen(k.created_at)} · last used {formatWhen(k.last_used_at)}{k.expires_at ? ` · expires ${formatWhen(k.expires_at)}` : ""}</span></span>
        {state === "active" && <Button size="sm" variant="ghost" aria-label={`Revoke ${k.name}`} loading={busy === k.id} onClick={() => void revoke(k.id)}><Trash2 size={13} /> Revoke</Button>}
      </div>;
    })}
  </section>;
}

function Webhooks() {
  const [hooks, setHooks] = useState<HookRow[] | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ label: string; secret: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await backend().from("notification_channels").select("id,address,enabled,disabled_reason,last_delivered_at,created_at").eq("channel", "webhook").order("created_at", { ascending: true });
    if (err) { setError(errMessage(err)); setHooks((c) => c ?? []); return; }
    setHooks((data ?? []) as HookRow[]);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function run(key: string, fn: () => PromiseLike<{ data?: unknown; error: unknown }>, after?: (data: unknown) => void) {
    setBusy(key); setError(null); setNote(null);
    try {
      const { data, error: err } = await fn();
      if (err) throw err;
      after?.(data);
      await load();
    } catch (err) {
      setError(webhookErrorMessage(errMessage(err)));
    } finally {
      setBusy(null);
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) { setError("Enter the https address that should receive events."); return; }
    void run("add", () => backend().rpc("register_webhook", { p_url: url.trim() }), (data) => {
      const made = data as { secret?: string } | null;
      if (made?.secret) setFresh({ label: "Your webhook signing secret", secret: made.secret });
      setUrl("");
    });
  }

  return <section className="card stack" aria-label="Webhooks">
    <CardHeader icon={<IconChip tone="blue"><Webhook size={17} /></IconChip>} title="Webhooks" sub="We POST a signed JSON event to your address when something happens to one of your loops." />
    {fresh && <Reveal label={fresh.label} secret={fresh.secret} onDone={() => setFresh(null)} />}
    <form className="stack" onSubmit={add} noValidate aria-label="Add a webhook">
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="hook-url">Endpoint URL</label>
        <input id="hook-url" type="url" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.yourcompany.com/backhaulloop" />
        <span className="xs faint">Events: {WEBHOOK_EVENTS.join(", ")}. Payloads hold zone labels, weights, roles and timings, never addresses or notes.</span>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {note && <div className="note-box small" role="status">{note}</div>}
      <div><Button type="submit" variant="primary" loading={busy === "add"}>Add webhook</Button></div>
    </form>
    {hooks === null && <Skeleton h={40} />}
    {hooks?.length === 0 && <p className="small muted" style={{ margin: 0 }}>No webhooks yet.</p>}
    {hooks?.map((h) => <div key={h.id} className="note-box small stack" style={{ gap: 6 }} data-testid="webhook">
      <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
        <span style={{ overflowWrap: "anywhere" }}><code>{h.address}</code> <Badge tone={h.enabled ? "green" : "amber"}>{h.enabled ? "on" : h.disabled_reason === "endpoint_gone" ? "turned off: endpoint gone" : "off"}</Badge></span>
        <span className="btn-row">
          <Button size="sm" icon={<Send size={13} />} loading={busy === `t-${h.id}`} onClick={() => void run(`t-${h.id}`, () => backend().rpc("request_test_notification"), () => setNote("A test event was queued. It arrives within about a minute, on every notification channel you have on."))}>Send test event</Button>
          <Button size="sm" loading={busy === `e-${h.id}`} onClick={() => void run(`e-${h.id}`, () => backend().rpc("set_notification_channel_enabled", { p_id: h.id, p_enabled: !h.enabled }))}>{h.enabled ? "Turn off" : "Turn on"}</Button>
          <Button size="sm" loading={busy === `r-${h.id}`} onClick={() => void run(`r-${h.id}`, () => backend().rpc("rotate_webhook_secret", { p_id: h.id }), (data) => typeof data === "string" && setFresh({ label: "Your new signing secret (the old one no longer works)", secret: data }))}>New secret</Button>
          <Button size="sm" variant="ghost" aria-label={`Remove ${h.address}`} loading={busy === `d-${h.id}`} onClick={() => void run(`d-${h.id}`, () => backend().rpc("remove_notification_channel", { p_id: h.id }))}><Trash2 size={13} /></Button>
        </span>
      </div>
      <span className="muted">Last delivered {formatWhen(h.last_delivered_at)}</span>
    </div>)}
  </section>;
}

function Docs() {
  const origin = typeof window === "undefined" ? "https://backhaulloop.amplify.app" : window.location.origin;
  return <section className="card stack" aria-label="API documentation">
    <CardHeader icon={<IconChip><Code2 size={17} /></IconChip>} title="Quick reference" sub="Everything is read-only JSON over HTTPS, limited to 60 requests a minute per key." />
    <pre className="small" style={{ margin: 0, overflowX: "auto", whiteSpace: "pre-wrap" }}><code>{curlExample(origin)}</code></pre>
    <dl className="stack small" style={{ margin: 0, gap: 6 }}>
      {API_ENDPOINTS.map((e) => <div key={e.path}><dt><code>GET {e.path}</code></dt><dd style={{ margin: 0 }} className="muted">{e.what}</dd></div>)}
    </dl>
    <p className="small muted" style={{ margin: 0 }}>Errors look like <code>{`{"error":{"code":"unauthorized","message":"…"}}`}</code> with status 400, 401, 404, 429 or 502.</p>
    <strong className="small">Verifying a webhook</strong>
    <p className="small muted" style={{ margin: 0 }}>Each request carries <code>BackhaulLoop-Signature: t=&lt;unix time&gt;,v1=&lt;hex&gt;</code>, where v1 is HMAC-SHA256 of <code>t.body</code> with your secret. Reject old timestamps. Answer 2xx quickly; other answers are retried, and 410 turns the webhook off.</p>
    <pre className="small" style={{ margin: 0, overflowX: "auto" }}><code>{VERIFY_SNIPPET}</code></pre>
  </section>;
}

export function DevelopersPage() {
  const { user } = useAccount();
  return <>
    <PageHead title="Developers" description="Connect BackhaulLoop to your own tools: read your data with an API key, or get a signed event the moment a loop changes." />
    <RequireAuth needsProfile={false}>{user && <div className="stack"><ApiKeys /><Webhooks /><Docs /></div>}</RequireAuth>
  </>;
}
