import { describe, expect, it, vi } from "vitest";
import { ATTENTION_TEXT, channelLabel, channelStatus, parseChannels, STATUS_TEXT } from "@/lib/notificationChannels";
import { currentPushEndpoint, isPushSupported, serializeSubscription, subscribeToPush, unsubscribeThisBrowser, urlBase64ToUint8Array } from "@/lib/webPush";

const KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";

function fakeEnv(over: { permission?: NotificationPermission; subscription?: { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> } | null } = {}) {
  const subscribe = vi.fn(async () => ({ endpoint: "https://push.example/e1", toJSON: () => ({ endpoint: "https://push.example/e1", keys: { p256dh: "pk", auth: "ak" } }), unsubscribe: async () => true }));
  const getSubscription = vi.fn(async () => over.subscription ?? null);
  const register = vi.fn(async () => ({ pushManager: { subscribe, getSubscription } }));
  const requestPermission = vi.fn(async () => over.permission ?? "granted");
  const env = {
    navigator: { serviceWorker: { register, ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }) } },
    Notification: { permission: "default" as NotificationPermission, requestPermission },
    hasPushManager: true,
  };
  return { env: env as never, subscribe, register, requestPermission, getSubscription };
}

describe("Web Push helpers", () => {
  it("decodes a VAPID public key to its 65 raw bytes and rejects garbage", () => {
    const bytes = urlBase64ToUint8Array(KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
    expect(() => urlBase64ToUint8Array("not valid!")).toThrow("not valid base64url");
    expect(() => urlBase64ToUint8Array("")).toThrow();
  });

  it("serialises a subscription and refuses an incomplete one", () => {
    expect(serializeSubscription({ toJSON: () => ({ endpoint: "https://p/e", keys: { p256dh: "a", auth: "b" } }) })).toEqual({ endpoint: "https://p/e", p256dh: "a", auth: "b" });
    expect(() => serializeSubscription({ toJSON: () => ({ endpoint: "https://p/e", keys: { p256dh: "a" } }) })).toThrow("incomplete");
    expect(() => serializeSubscription({ toJSON: () => ({}) })).toThrow();
  });

  it("reports support only when workers, notifications and the push manager all exist", () => {
    expect(isPushSupported(fakeEnv().env)).toBe(true);
    expect(isPushSupported({ hasPushManager: true } as never)).toBe(false);
    expect(isPushSupported({ ...(fakeEnv().env as object), hasPushManager: false } as never)).toBe(false);
    expect(isPushSupported({ ...(fakeEnv().env as object), Notification: undefined } as never)).toBe(false);
  });

  it("asks permission, registers the worker and subscribes with the public key", async () => {
    const { env, subscribe, register, requestPermission } = fakeEnv();
    const result = await subscribeToPush(KEY, env);
    expect(result).toEqual({ endpoint: "https://push.example/e1", p256dh: "pk", auth: "ak" });
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(register).toHaveBeenCalledWith("/sw.js");
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) });
  });

  it("explains a blocked, dismissed, unsupported or unconfigured setup and never subscribes", async () => {
    const denied = fakeEnv({ permission: "denied" });
    await expect(subscribeToPush(KEY, denied.env)).rejects.toThrow("blocked");
    const dismissed = fakeEnv({ permission: "default" });
    await expect(subscribeToPush(KEY, dismissed.env)).rejects.toThrow("not granted");
    await expect(subscribeToPush("", fakeEnv().env)).rejects.toThrow("not configured");
    await expect(subscribeToPush(KEY, { hasPushManager: false } as never)).rejects.toThrow("does not support");
    expect(denied.subscribe).not.toHaveBeenCalled();
    expect(dismissed.register).not.toHaveBeenCalled();
  });

  it("finds and removes this browser's subscription", async () => {
    const unsubscribe = vi.fn(async () => true);
    const { env } = fakeEnv({ subscription: { endpoint: "https://push.example/mine", toJSON: () => ({}), unsubscribe } });
    expect(await currentPushEndpoint(env)).toBe("https://push.example/mine");
    await unsubscribeThisBrowser(env);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(await currentPushEndpoint(fakeEnv().env)).toBeNull();
    expect(await currentPushEndpoint({ hasPushManager: false } as never)).toBeNull();
    await expect(unsubscribeThisBrowser({ hasPushManager: false } as never)).resolves.toBeUndefined();
  });
});

describe("notification channels", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "c1", channel: "email", address: "owner@example.com", verified_at: "2026-12-17T10:00:00Z", enabled: true, disabled_reason: null,
    created_at: "2026-12-17T09:00:00Z", last_delivered_at: null, ...over,
  });

  it("parses rows and skips anything malformed", () => {
    const parsed = parseChannels([row(), row({ id: "c2", channel: "sms" }), null, row({ id: "c3", channel: "web_push", address: "https://fcm.googleapis.com/fcm/send/abc" })]);
    expect(parsed.map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(parsed[0]).toMatchObject({ verified: true, enabled: true, lastDeliveredAt: null });
    expect(() => parseChannels({})).toThrow();
  });

  it("derives a status the user can act on", () => {
    const [active, waiting, paused, gone, failed] = parseChannels([
      row(), row({ id: "2", verified_at: null }), row({ id: "3", enabled: false, disabled_reason: "disabled_by_user" }),
      row({ id: "4", enabled: false, disabled_reason: "endpoint_gone" }), row({ id: "5", enabled: false, disabled_reason: "verification_failed", verified_at: null }),
    ]);
    expect([active, waiting, paused, gone, failed].map(channelStatus)).toEqual(["active", "awaiting_verification", "paused", "needs_attention", "needs_attention"]);
    expect(STATUS_TEXT.needs_attention).toBe("Needs attention");
    expect(ATTENTION_TEXT.endpoint_gone).toContain("stopped accepting");
  });

  it("labels push channels by service only, never by their long secret-bearing endpoint", () => {
    expect(channelLabel({ channel: "email", address: "owner@example.com" })).toBe("owner@example.com");
    expect(channelLabel({ channel: "web_push", address: "https://fcm.googleapis.com/fcm/send/secret-token" })).toBe("Browser or device (fcm.googleapis.com)");
    expect(channelLabel({ channel: "web_push", address: "garbage" })).toBe("Browser or device");
  });
});
