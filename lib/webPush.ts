/** Browser side of Web Push. Platform objects are injectable so the logic is testable without a browser. */

export const PUSH_SW_PATH = "/sw.js";

/** The public VAPID key this build was configured with (injected at build time, like the backend URL). */
export const pushPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";

export interface PushRegistration {
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushEnv {
  navigator?: { serviceWorker?: { register(path: string): Promise<{ pushManager: PushManagerLike }>; ready?: Promise<{ pushManager: PushManagerLike }> } };
  Notification?: { permission: NotificationPermission; requestPermission(): Promise<NotificationPermission> };
  hasPushManager: boolean;
}
interface PushSubscriptionLike { endpoint: string; toJSON(): { endpoint?: string; keys?: Record<string, string> }; unsubscribe(): Promise<boolean> }
interface PushManagerLike {
  subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<PushSubscriptionLike>;
  getSubscription(): Promise<PushSubscriptionLike | null>;
}

const liveEnv = (): PushEnv => ({
  navigator: typeof navigator === "undefined" ? undefined : (navigator as unknown as PushEnv["navigator"]),
  Notification: typeof Notification === "undefined" ? undefined : Notification,
  hasPushManager: typeof window !== "undefined" && "PushManager" in window,
});

export function isPushSupported(env: PushEnv = liveEnv()): boolean {
  return Boolean(env.navigator?.serviceWorker && env.Notification && env.hasPushManager);
}

/** VAPID public keys are base64url; the Push API wants the raw bytes. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]{20,200}={0,2}$/.test(base64Url)) throw new Error("The push public key is not valid base64url.");
  const padded = base64Url.replace(/=+$/, "") + "=".repeat((4 - (base64Url.replace(/=+$/, "").length % 4)) % 4);
  const raw = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function serializeSubscription(subscription: Pick<PushSubscriptionLike, "toJSON">): PushRegistration {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh, auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) throw new Error("The browser returned an incomplete push subscription.");
  return { endpoint: json.endpoint, p256dh, auth };
}

/** Asks for permission (a user gesture is required), registers the worker and subscribes. */
export async function subscribeToPush(publicKey: string, env: PushEnv = liveEnv()): Promise<PushRegistration> {
  if (!isPushSupported(env)) throw new Error("This browser does not support push notifications.");
  if (!publicKey) throw new Error("Browser push is not configured for this deployment.");
  const permission = await env.Notification!.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "Notifications are blocked for this site in the browser settings." : "Notification permission was not granted.");
  const registration = await env.navigator!.serviceWorker!.register(PUSH_SW_PATH);
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
  return serializeSubscription(subscription);
}

/** The endpoint of this browser's current subscription, if any, so the UI can tell which saved channel is "this browser". */
export async function currentPushEndpoint(env: PushEnv = liveEnv()): Promise<string | null> {
  if (!isPushSupported(env) || !env.navigator?.serviceWorker?.ready) return null;
  const registration = await env.navigator.serviceWorker.ready;
  return (await registration.pushManager.getSubscription())?.endpoint ?? null;
}

export async function unsubscribeThisBrowser(env: PushEnv = liveEnv()): Promise<void> {
  if (!isPushSupported(env) || !env.navigator?.serviceWorker?.ready) return;
  const registration = await env.navigator.serviceWorker.ready;
  await (await registration.pushManager.getSubscription())?.unsubscribe();
}
