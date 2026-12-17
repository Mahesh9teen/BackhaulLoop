import { describe, expect, it, vi } from "vitest";
import { runDispatch, type RpcClient } from "../functions/notification-dispatcher/dispatch.mjs";
import { classifyPushError, createSenders, validateConfig } from "../functions/notification-dispatcher/index.mjs";
import { describeNotification as lambdaText, notificationEmail, pushPayload, verificationEmail } from "../functions/notification-dispatcher/message.mjs";
import { describeNotification as appText, type AppNotification } from "@/lib/notifications";

const APP = "https://app.example.test";
const TOKEN = "a".repeat(64);
const notification = (over: Record<string, unknown> = {}) => ({
  id: "n1", recipient_id: "user-1", kind: "loop_proposed", request_id: "r1", created_at: "2026-12-17T10:00:00Z",
  payload: { zone_from: "Zone B", zone_to: "Zone E", role: "driver", instant: true },
  channels: [
    { id: "c-email", channel: "email", address: "owner@example.com", p256dh: null, auth_secret: null },
    { id: "c-push", channel: "web_push", address: "https://push.example/endpoint-1", p256dh: "p256-key", auth_secret: "auth-secret" },
  ], ...over,
});

function fakeAdmin(handlers: Record<string, (args: Record<string, unknown>) => { data: unknown; error: { code?: string; message: string } | null }>) {
  const rpc = vi.fn(async (name: string, args: Record<string, unknown> = {}) => (handlers[name] ?? (() => ({ data: null, error: null })))(args));
  return { admin: { rpc } as unknown as RpcClient, rpc };
}
const ok = (data: unknown) => () => ({ data, error: null });

describe("dispatch loop", () => {
  it("delivers every claimed notification on every verified channel and records each outcome", async () => {
    const sendEmail = vi.fn(async () => {}), sendPush = vi.fn(async () => {});
    const { admin, rpc } = fakeAdmin({ claim_channel_verifications: ok([]), claim_notification_batch: ok([notification()]), record_notification_delivery: ok(null) });
    const log = vi.fn();

    const stats = await runDispatch({ admin, sendEmail, sendPush, appUrl: APP, log });

    expect(stats).toMatchObject({ notifications: 1, sent: 2, retry: 0, gone: 0 });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@example.com", subject: expect.stringContaining("A delivery was proposed on your trip") }));
    expect(sendPush).toHaveBeenCalledWith({ subscription: { endpoint: "https://push.example/endpoint-1", keys: { p256dh: "p256-key", auth: "auth-secret" } }, payload: expect.stringContaining("proposed on your trip") });
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", { p_notification_id: "n1", p_channel_id: "c-email", p_outcome: "sent", p_error: null });
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", { p_notification_id: "n1", p_channel_id: "c-push", p_outcome: "sent", p_error: null });
  });

  it("retries transient failures, retires dead push endpoints, and never lets one channel block another", async () => {
    const gone = Object.assign(new Error("push failed (HTTP 410)"), { permanent: true });
    const sendEmail = vi.fn(async () => { throw new Error("SES throttled"); });
    const sendPush = vi.fn(async () => { throw gone; });
    const { admin, rpc } = fakeAdmin({ claim_channel_verifications: ok([]), claim_notification_batch: ok([notification()]), record_notification_delivery: ok(null) });

    const stats = await runDispatch({ admin, sendEmail, sendPush, appUrl: APP, log: vi.fn() });

    expect(stats).toMatchObject({ retry: 1, gone: 1, sent: 0 });
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", { p_notification_id: "n1", p_channel_id: "c-email", p_outcome: "retry", p_error: "SES throttled" });
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", { p_notification_id: "n1", p_channel_id: "c-push", p_outcome: "gone", p_error: "push failed (HTTP 410)" });
  });

  it("emails verification links, and releases a channel whose email could not be sent", async () => {
    const sendEmail = vi.fn(async ({ to }: { to: string }) => { if (to === "bad@example.com") throw new Error("rejected"); });
    const { admin, rpc } = fakeAdmin({
      claim_channel_verifications: ok([{ channel_id: "v1", address: "good@example.com", token: TOKEN }, { channel_id: "v2", address: "bad@example.com", token: "b".repeat(64) }]),
      claim_notification_batch: ok([]), release_channel_verification: ok(null),
    });

    const stats = await runDispatch({ admin, sendEmail, sendPush: vi.fn(), appUrl: APP, log: vi.fn() });

    expect(stats).toMatchObject({ verifications_sent: 1, verification_failures: 1 });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "good@example.com", text: expect.stringContaining(`${APP}/dashboard/notifications?verify=${TOKEN}`) }));
    expect(rpc).toHaveBeenCalledWith("release_channel_verification", { p_channel_id: "v2" });
    expect(rpc).not.toHaveBeenCalledWith("release_channel_verification", { p_channel_id: "v1" });
  });

  it("logs counts only, never addresses, endpoints, tokens or message text", async () => {
    const { admin } = fakeAdmin({
      claim_channel_verifications: ok([{ channel_id: "v1", address: "good@example.com", token: TOKEN }]),
      claim_notification_batch: ok([notification()]), record_notification_delivery: ok(null),
    });
    const log = vi.fn();
    await runDispatch({ admin, sendEmail: vi.fn(async () => {}), sendPush: vi.fn(async () => {}), appUrl: APP, log });
    const line = log.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toMatchObject({ job: "notification-dispatch", notifications: 1, failures: 0 });
    for (const secret of ["owner@example.com", "good@example.com", "push.example", TOKEN, "Zone B", "p256-key"]) expect(line).not.toContain(secret);
  });

  it("keeps working after a failed claim and fails the invocation at the end so the run is marked failed", async () => {
    const sendEmail = vi.fn(async () => {});
    const { admin } = fakeAdmin({
      claim_channel_verifications: () => ({ data: null, error: { code: "42501", message: "permission denied" } }),
      claim_notification_batch: ok([notification({ channels: [{ id: "c-email", channel: "email", address: "owner@example.com", p256dh: null, auth_secret: null }] })]),
      record_notification_delivery: ok(null),
    });
    await expect(runDispatch({ admin, sendEmail, sendPush: vi.fn(), appUrl: APP, log: vi.fn() })).rejects.toThrow("claim_channel_verifications: claim_channel_verifications failed: 42501");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("fails the invocation when a delivery cannot be recorded (the channel will be retried, not lost)", async () => {
    const { admin } = fakeAdmin({
      claim_channel_verifications: ok([]), claim_notification_batch: ok([notification({ channels: [notification().channels[0]] })]),
      record_notification_delivery: () => ({ data: null, error: { message: "boom" } }),
    });
    await expect(runDispatch({ admin, sendEmail: vi.fn(async () => {}), sendPush: vi.fn(), appUrl: APP, log: vi.fn() })).rejects.toThrow("record_notification_delivery");
  });
});

describe("message text", () => {
  it("matches the in-app text for every kind and variant", () => {
    const variants: Array<{ kind: string; payload: Record<string, unknown> }> = [
      { kind: "loop_proposed", payload: { zone_from: "A", zone_to: "B", role: "driver", instant: true } },
      { kind: "loop_proposed", payload: { zone_from: "A", zone_to: "B", role: "sender" } },
      { kind: "loop_proposed", payload: {} },
      { kind: "loop_accepted", payload: { zone_from: "A", zone_to: "B", by: "driver" } },
      { kind: "loop_accepted", payload: { by: "sender" } },
      { kind: "loop_confirmed", payload: { zone_from: "A", zone_to: "B" } },
      { kind: "pickup_recorded", payload: { zone_from: "A", zone_to: "B" } },
      { kind: "delivered", payload: { zone_from: "A", zone_to: "B" } },
      { kind: "cancelled", payload: { zone_from: "A", zone_to: "B", reason: "Van broke down" } },
      { kind: "cancelled", payload: {} },
      { kind: "test", payload: {} },
    ];
    for (const v of variants) {
      const app = { kind: v.kind, payload: v.payload, zoneFrom: (v.payload.zone_from as string) ?? null, zoneTo: (v.payload.zone_to as string) ?? null } as unknown as AppNotification;
      expect(lambdaText(v)).toEqual(appText(app));
    }
  });

  it("escapes HTML in notification text and keeps subjects on one line", () => {
    const mail = notificationEmail({ kind: "cancelled", payload: { reason: "<script>alert(1)</script>\r\nBcc: evil@example.com" } }, APP);
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).toContain(`${APP}/dashboard/loops`);
    expect(mail.text).toContain("Exact addresses are never sent by email");
  });

  it("builds a verification email with a single-use link and an ignore-if-unrequested note", () => {
    const mail = verificationEmail(TOKEN, APP);
    expect(mail.text).toContain(`${APP}/dashboard/notifications?verify=${TOKEN}`);
    expect(mail.text).toContain("expires in 24 hours");
    expect(mail.text).toContain("ignore this email");
  });

  it("keeps push payloads short and text-only", () => {
    const payload = JSON.parse(pushPayload({ id: "n1", kind: "cancelled", payload: { reason: "x".repeat(500) } }));
    expect(payload.title.length).toBeLessThanOrEqual(100);
    expect(payload.body.length).toBeLessThanOrEqual(200);
    expect(payload.tag).toBe("n1");
    expect(Object.keys(payload).sort()).toEqual(["body", "tag", "title"]);
    expect(lambdaText({ kind: "mystery" }).title).toBe("BackhaulLoop update");
  });
});

describe("senders and configuration", () => {
  it("treats only 404 and 410 from a push service as a dead endpoint", () => {
    expect(classifyPushError({ statusCode: 410 }).permanent).toBe(true);
    expect(classifyPushError({ statusCode: 404 }).permanent).toBe(true);
    expect(classifyPushError({ statusCode: 429 }).permanent).toBe(false);
    expect(classifyPushError({ statusCode: 500 }).permanent).toBe(false);
    expect(classifyPushError(new Error("network")).permanent).toBe(false);
    expect(classifyPushError({ statusCode: 410 }).message).toBe("push failed (HTTP 410)");
  });

  it("requires a backend and an https app URL", () => {
    expect(validateConfig({ AMPLIFY_BACKEND_URL: "https://b", APP_URL: APP })).toEqual([]);
    expect(validateConfig({ AMPLIFY_BACKEND_URL: "https://b", APP_URL: "http://localhost:3000" })).toEqual([]);
    expect(validateConfig({})).toEqual(["AMPLIFY_BACKEND_URL is not set", "APP_URL must be an https URL"]);
    expect(validateConfig({ AMPLIFY_BACKEND_URL: "https://b", APP_URL: "http://evil.example" })).toEqual(["APP_URL must be an https URL"]);
  });

  it("sends email through SES from the verified identity, with optional configuration set", async () => {
    const sent: unknown[] = [];
    class SESv2Client { constructor(public config: unknown) {} send = async (command: unknown) => { sent.push(command); }; }
    class SendEmailCommand { constructor(public input: Record<string, unknown>) {} }
    const { sendEmail } = createSenders({ SES_FROM_ADDRESS: "BackhaulLoop <alerts@example.com>", SES_CONFIGURATION_SET: "cfg", AWS_REGION: "us-east-1" }, { ses: { SESv2Client, SendEmailCommand } });
    await sendEmail({ to: "owner@example.com", subject: "S", text: "T", html: "<p>H</p>" });
    expect((sent[0] as SendEmailCommand).input).toMatchObject({
      FromEmailAddress: "BackhaulLoop <alerts@example.com>", Destination: { ToAddresses: ["owner@example.com"] }, ConfigurationSetName: "cfg",
      Content: { Simple: { Subject: { Data: "S" }, Body: { Text: { Data: "T" }, Html: { Data: "<p>H</p>" } } } },
    });
  });

  it("fails visibly, and retryably, when a channel is not configured", async () => {
    const { sendEmail, sendPush } = createSenders({});
    await expect(sendEmail({ to: "a@b.co", subject: "s", text: "t", html: "h" })).rejects.toThrow("SES_FROM_ADDRESS");
    await expect(sendPush({ subscription: { endpoint: "https://p", keys: { p256dh: "a", auth: "b" } }, payload: "{}" })).rejects.toThrow("VAPID");
  });

  it("sends Web Push with VAPID details and maps a 410 to a permanent failure", async () => {
    const sendNotification = vi.fn(async () => {});
    const env = { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:ops@example.com", APP_URL: APP };
    const subscription = { endpoint: "https://p/e", keys: { p256dh: "a", auth: "b" } };
    await createSenders(env, { webPush: { sendNotification } }).sendPush({ subscription, payload: "{}" });
    expect(sendNotification).toHaveBeenCalledWith(subscription, "{}", expect.objectContaining({ TTL: 3600, vapidDetails: { subject: "mailto:ops@example.com", publicKey: "pub", privateKey: "priv" } }));

    const dead = createSenders(env, { webPush: { sendNotification: vi.fn(async () => { throw { statusCode: 410 }; }) } });
    await expect(dead.sendPush({ subscription, payload: "{}" })).rejects.toMatchObject({ permanent: true });
  });
});
