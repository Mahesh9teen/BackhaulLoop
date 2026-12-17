"use client";

import { Bell, BellRing, Mail, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "@/components/account/errors";
import { backend } from "@/lib/backend";
import { ATTENTION_TEXT, channelLabel, channelStatus, parseChannels, STATUS_TEXT, type NotificationChannel } from "@/lib/notificationChannels";
import { currentPushEndpoint, isPushSupported, pushPublicKey, subscribeToPush, unsubscribeThisBrowser } from "@/lib/webPush";

const COLUMNS = "id,channel,address,verified_at,enabled,disabled_reason,created_at,last_delivered_at";
const TONE = { active: "green", awaiting_verification: "amber", paused: "dark", needs_attention: "red" } as const;

const subscribeToLocation = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  return () => window.removeEventListener("popstate", cb);
};
const verifyToken = () => new URLSearchParams(window.location.search).get("verify");

function Settings() {
  const { user, profile } = useAccount();
  const { toast } = useToast();
  const [channels, setChannels] = useState<NotificationChannel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [thisBrowser, setThisBrowser] = useState<string | null>(null);
  const token = useSyncExternalStore(subscribeToLocation, verifyToken, () => null);
  const [verified, setVerified] = useState<"ok" | "failed" | null>(null);
  const [supported] = useState(() => isPushSupported());
  const pushConfigured = supported && pushPublicKey() !== "";

  const load = useCallback(async () => {
    const result = await backend().from("notification_channels").select(COLUMNS).order("created_at", { ascending: true });
    if (result.error) throw result.error;
    setChannels(parseChannels(result.data));
    setLoaded(true);
    setThisBrowser(await currentPushEndpoint().catch(() => null));
  }, []);

  useEffect(() => {
    let live = true;
    // Mount load: state is only set after the awaited requests resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((err: unknown) => { if (live) { setError(errMessage(err)); setLoaded(true); } });
    return () => { live = false; };
  }, [load]);

  // Opening the emailed link while signed in confirms the address once, then removes the token from the URL.
  useEffect(() => {
    if (!token || !user) return;
    let live = true;
    window.history.replaceState(null, "", window.location.pathname);
    backend().rpc("confirm_notification_channel", { p_token: token }).then(async (result) => {
      if (!live) return;
      setVerified(!result.error && result.data === true ? "ok" : "failed");
      await load().catch(() => undefined);
    });
    return () => { live = false; };
  }, [token, user, load]);

  async function run(key: string, work: () => Promise<void>, success?: string) {
    setBusy(key); setError(null);
    try { await work(); if (success) toast({ tone: "success", title: success }); await load(); }
    catch (err) { setError(errMessage(err)); }
    finally { setBusy(null); }
  }

  const addEmail = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const email = String(new FormData(form).get("email") ?? "");
    void run("email", async () => {
      const result = await backend().rpc("register_email_channel", { p_email: email });
      if (result.error) throw result.error;
      form.reset();
    }, "Confirmation email requested. It is sent within a minute or two.");
  };

  const enablePush = () => run("push", async () => {
    const registration = await subscribeToPush(pushPublicKey());
    const result = await backend().rpc("register_push_channel", { p_endpoint: registration.endpoint, p_p256dh: registration.p256dh, p_auth: registration.auth });
    if (result.error) throw result.error;
  }, "Browser notifications are on for this device");

  const sendTest = () => run("test", async () => {
    const result = await backend().rpc("request_test_notification");
    if (result.error) throw result.error;
  }, "Test notification sent to your inbox. Email and browser copies arrive within a minute if the dispatcher is running.");

  const removeChannel = (c: NotificationChannel) => run(`rm-${c.id}`, async () => {
    const result = await backend().rpc("remove_notification_channel", { p_id: c.id });
    if (result.error) throw result.error;
    if (c.channel === "web_push" && c.address === thisBrowser) await unsubscribeThisBrowser().catch(() => undefined);
  }, "Channel removed");

  const toggle = (c: NotificationChannel) => run(`tg-${c.id}`, async () => {
    const result = await backend().rpc("set_notification_channel_enabled", { p_id: c.id, p_enabled: !c.enabled });
    if (result.error) throw result.error;
  });

  return <div className="stack">
    {verified === "ok" && <div className="callout" role="status">Email confirmed. You will now get notifications at that address.</div>}
    {verified === "failed" && <div className="alert" role="alert">That confirmation link is invalid, already used, expired, or belongs to another account. Add the address again to get a new one.</div>}
    {error && <div className="alert" role="alert">{error}</div>}

    <div className="card stack">
      <CardHeader icon={<IconChip><Bell size={17} /></IconChip>} title="Where to notify me" sub="Matches, acceptances, pickups, deliveries and cancellations. Only zone labels and weights are sent, never addresses or handling notes." />
      {loaded && channels.length === 0 && <p className="small muted">No channels yet. Everything still appears in the bell in the top bar.</p>}
      {channels.map((c) => {
        const status = channelStatus(c);
        return <div key={c.id} className="note-box small stack" style={{ gap: 6 }}>
          <div className="row-between" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <span>{c.channel === "email" ? <Mail size={14} style={{ verticalAlign: -2 }} aria-hidden="true" /> : <BellRing size={14} style={{ verticalAlign: -2 }} aria-hidden="true" />} <strong>{channelLabel(c)}</strong>
              {c.address === thisBrowser && <Badge tone="blue" className="ml-1">this browser</Badge>}{" "}<Badge tone={TONE[status]}>{STATUS_TEXT[status]}</Badge></span>
            <span className="btn-row">
              {(status === "active" || status === "paused") && <Button size="sm" loading={busy === `tg-${c.id}`} onClick={() => void toggle(c)}>{c.enabled ? "Pause" : "Resume"}</Button>}
              <Button size="sm" variant="danger" icon={<Trash2 size={13} />} loading={busy === `rm-${c.id}`} onClick={() => void removeChannel(c)}>Remove</Button>
            </span>
          </div>
          {status === "needs_attention" && c.disabledReason && <p style={{ margin: 0 }}>{ATTENTION_TEXT[c.disabledReason] ?? "This channel was switched off."}</p>}
          {status === "awaiting_verification" && <p style={{ margin: 0 }}>Open the link we email you while signed in here. The email is sent by a background job, usually within a minute.</p>}
          {c.lastDeliveredAt && <p className="muted" style={{ margin: 0 }}>Last delivery {new Date(c.lastDeliveredAt).toLocaleString()}</p>}
        </div>;
      })}
    </div>

    <div className="grid-2">
      <form className="card stack" onSubmit={addEmail}>
        <CardHeader icon={<IconChip tone="amber"><Mail size={17} /></IconChip>} title="Email" sub="We email a confirmation link first, so nobody can sign you up with someone else's address." />
        <div className="field">
          <label htmlFor="notify-email">Email address</label>
          <input id="notify-email" name="email" type="email" required maxLength={254} defaultValue={user?.email ?? ""} autoComplete="email" />
        </div>
        <div><Button variant="primary" loading={busy === "email"}>Send confirmation</Button></div>
      </form>
      <div className="card stack">
        <CardHeader icon={<IconChip tone="violet"><BellRing size={17} /></IconChip>} title="This browser" sub="Browser notifications work while the browser is running, even when this tab is closed. Installing the app to a phone home screen helps on mobile." />
        {!supported && <p className="small muted">This browser does not support push notifications.</p>}
        {supported && !pushConfigured && <p className="small muted">Browser push is not configured for this deployment (no VAPID key). Email and the in-app bell still work.</p>}
        <div><Button variant="primary" disabled={!pushConfigured} loading={busy === "push"} onClick={() => void enablePush()}>{thisBrowser ? "Re-register this browser" : "Turn on for this browser"}</Button></div>
      </div>
    </div>

    <div className="card stack">
      <CardHeader icon={<IconChip tone="blue"><Send size={17} /></IconChip>} title="Check it works" sub={`Sends one test message to your inbox${profile ? ` as ${profile.business_name}` : ""} and to every active channel. One per minute.`} />
      <div><Button loading={busy === "test"} onClick={() => void sendTest()}>Send a test notification</Button></div>
      <p className="small muted">Delivery is done by a background job about once a minute, so a message can take a minute or two. Up to five channels per account. Pause or remove any channel at any time.</p>
    </div>
  </div>;
}

export function NotificationSettingsPage() {
  return <>
    <PageHead title="Notifications" description="Get told by email or browser notification the moment a trip is matched, accepted or delivered." />
    <RequireAuth><Settings /></RequireAuth>
  </>;
}
