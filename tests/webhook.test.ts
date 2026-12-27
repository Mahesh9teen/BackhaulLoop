import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { runDispatch, type RpcClient } from "../functions/notification-dispatcher/dispatch.mjs";
import { createSenders } from "../functions/notification-dispatcher/index.mjs";
import { EventEmitter } from "node:events";
import net from "node:net";
import { createWebhookSender, isBlockedAddress, pinnedLookup, postPinned, signWebhook, vetHost, webhookEvent } from "../functions/notification-dispatcher/webhook.mjs";

const notification = { id: "n1", kind: "delivered", created_at: "2026-12-26T10:00:00Z", request_id: "r1", payload: { zone_from: "Zone A", zone_to: "Zone E", total_seconds: 3600 } };
const PUBLIC = [{ address: "93.184.216.34", family: 4 }];

describe("isBlockedAddress", () => {
  it("blocks every non-public IPv4 range and allows public ones", () => {
    for (const ip of ["0.0.0.0", "10.1.2.3", "127.0.0.1", "100.64.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255"]) expect(isBlockedAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.0.1", "198.20.0.1"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });
  it("blocks loopback, unique-local, link-local, multicast and mapped IPv6", () => {
    for (const ip of ["::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1"]) expect(isBlockedAddress(ip), ip).toBe(true);
    for (const ip of ["2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });
  it("treats anything that is not an IP as blocked", () => {
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("webhookEvent and signature", () => {
  it("carries the type, id, time and the public payload only", () => {
    const body = JSON.parse(webhookEvent(notification));
    expect(body).toEqual({ id: "n1", type: "delivered", created_at: "2026-12-26T10:00:00Z", data: { request_id: "r1", zone_from: "Zone A", zone_to: "Zone E", total_seconds: 3600 } });
    expect(JSON.parse(webhookEvent({ id: "n2", kind: "test", created_at: "x" })).data).toEqual({ request_id: null });
  });
  it("signs timestamp.body with HMAC-SHA256 so a receiver can verify and reject replays", () => {
    const sig = signWebhook("whsec_abc", 1766743200, '{"a":1}');
    expect(sig).toBe(createHmac("sha256", "whsec_abc").update('1766743200.{"a":1}').digest("hex"));
    expect(sig).not.toBe(signWebhook("whsec_other", 1766743200, '{"a":1}'));
    expect(sig).not.toBe(signWebhook("whsec_abc", 1766743201, '{"a":1}'));
  });
});

describe("vetHost", () => {
  const lookup = (addresses: unknown) => vi.fn(async () => addresses as never);
  it("accepts a public https host and pins the first address", async () => {
    const result = await vetHost("https://hooks.acme.io/backhaul?x=1", lookup(PUBLIC));
    expect(result).toMatchObject({ address: "93.184.216.34", family: 4 });
    expect(result.parsed.pathname).toBe("/backhaul");
  });
  it("refuses plain http, credentials, custom ports, IP literals and malformed URLs for good", async () => {
    for (const url of ["http://hooks.acme.io/x", "https://u:p@hooks.acme.io/x", "https://hooks.acme.io:8443/x", "https://93.184.216.34/x", "https://[::1]/x", "not a url"]) {
      await expect(vetHost(url, lookup(PUBLIC)), url).rejects.toMatchObject({ permanent: true });
    }
  });
  it("refuses a name that resolves anywhere non-public, even if only one answer is", async () => {
    await expect(vetHost("https://rebind.acme.io/x", lookup([{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }]))).rejects.toMatchObject({ permanent: true, message: expect.stringContaining("non-public") });
    await expect(vetHost("https://internal.acme.io/x", lookup([{ address: "10.0.0.5", family: 4 }]))).rejects.toMatchObject({ permanent: true });
  });
  it("retries later when the name does not resolve", async () => {
    await expect(vetHost("https://gone.acme.io/x", vi.fn(async () => { throw new Error("ENOTFOUND"); }))).rejects.toMatchObject({ permanent: false });
    await expect(vetHost("https://empty.acme.io/x", lookup([]))).rejects.toMatchObject({ permanent: false });
  });
});

describe("createWebhookSender", () => {
  const lookup = vi.fn(async () => PUBLIC as never);
  it("posts the signed event to the vetted address with the delivery headers", async () => {
    const post = vi.fn(async () => 204);
    const send = createWebhookSender({ lookup, post, now: () => 1766743200_000 });
    await send({ url: "https://hooks.acme.io/b", secret: "whsec_s", notification });
    const call = (post.mock.calls[0] as unknown as [{ address: string; body: string; headers: Record<string, string> }])[0] as unknown as { address: string; body: string; headers: Record<string, string> };
    expect(call.address).toBe("93.184.216.34");
    expect(call.headers["backhaulloop-event"]).toBe("delivered");
    expect(call.headers["backhaulloop-delivery"]).toBe("n1");
    expect(call.headers["backhaulloop-signature"]).toBe(`t=1766743200,v1=${signWebhook("whsec_s", 1766743200, call.body)}`);
    expect(Number(call.headers["content-length"])).toBe(Buffer.byteLength(call.body));
  });
  it("treats 2xx as delivered, 410 as gone for good, and every other answer or failure as retryable", async () => {
    const run = (status: number | Error) => createWebhookSender({ lookup, post: async () => { if (status instanceof Error) throw status; return status; } })({ url: "https://hooks.acme.io/b", secret: "s", notification });
    await expect(run(200)).resolves.toBeUndefined();
    await expect(run(299)).resolves.toBeUndefined();
    await expect(run(410)).rejects.toMatchObject({ permanent: true });
    for (const status of [301, 400, 404, 429, 500, 503]) await expect(run(status), String(status)).rejects.toMatchObject({ permanent: false, message: `webhook answered HTTP ${status}` });
    await expect(run(Object.assign(new Error("boom https://secret.example"), { code: "ECONNRESET" }))).rejects.toMatchObject({ permanent: false, message: "webhook request failed (ECONNRESET)" });
  });
  it("never reaches the network for a blocked host, and refuses a missing secret", async () => {
    const post = vi.fn(async () => 200);
    const blocked = createWebhookSender({ lookup: vi.fn(async () => [{ address: "127.0.0.1", family: 4 }] as never), post });
    await expect(blocked({ url: "https://hooks.acme.io/b", secret: "s", notification })).rejects.toMatchObject({ permanent: true });
    await expect(createWebhookSender({ lookup, post })({ url: "https://hooks.acme.io/b", secret: "", notification })).rejects.toMatchObject({ permanent: true });
    expect(post).not.toHaveBeenCalled();
  });
  it("does not leak the URL or body into error messages", async () => {
    const send = createWebhookSender({ lookup, post: async () => 500 });
    const err = (await send({ url: "https://hooks.acme.io/private-path", secret: "whsec_s", notification }).catch((e: Error) => e)) as Error;
    expect(String(err.message)).not.toMatch(/acme|private-path|whsec_|Zone/);
  });
});

describe("dispatch integration", () => {
  const admin = (batch: unknown) => {
    const rpc = vi.fn(async (name: string) => ({ data: name === "claim_notification_batch" ? batch : name === "claim_channel_verifications" ? [] : null, error: null }));
    return { client: { rpc } as unknown as RpcClient, rpc };
  };
  const hookNote = { ...notification, recipient_id: "u1", channels: [{ id: "c-hook", channel: "webhook", address: "https://hooks.acme.io/b", p256dh: null, auth_secret: "whsec_s" }] };

  it("delivers a webhook channel with its secret and records the outcome", async () => {
    const sendWebhook = vi.fn(async () => {});
    const { client, rpc } = admin([hookNote]);
    const stats = await runDispatch({ admin: client, sendEmail: vi.fn(), sendPush: vi.fn(), sendWebhook, appUrl: "https://app.test", log: vi.fn() });
    expect(stats).toMatchObject({ sent: 1, retry: 0, gone: 0 });
    expect(sendWebhook).toHaveBeenCalledWith({ url: "https://hooks.acme.io/b", secret: "whsec_s", notification: expect.objectContaining({ id: "n1", kind: "delivered" }) });
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", { p_notification_id: "n1", p_channel_id: "c-hook", p_outcome: "sent", p_error: null });
  });
  it("disables a webhook that answers 410 or resolves to a non-public address, and retries the rest", async () => {
    const sendWebhook = vi.fn(async () => { throw Object.assign(new Error("webhook answered HTTP 410"), { permanent: true }); });
    const { client, rpc } = admin([hookNote]);
    const stats = await runDispatch({ admin: client, sendEmail: vi.fn(), sendPush: vi.fn(), sendWebhook, appUrl: "https://app.test", log: vi.fn() });
    expect(stats.gone).toBe(1);
    expect(rpc).toHaveBeenCalledWith("record_notification_delivery", expect.objectContaining({ p_outcome: "gone" }));
    const flaky = vi.fn(async () => { throw new Error("webhook answered HTTP 503"); });
    const second = admin([hookNote]);
    expect((await runDispatch({ admin: second.client, sendEmail: vi.fn(), sendPush: vi.fn(), sendWebhook: flaky, appUrl: "https://app.test", log: vi.fn() })).retry).toBe(1);
  });
  it("retries instead of dropping the event when no webhook sender is configured", async () => {
    const { client } = admin([hookNote]);
    const stats = await runDispatch({ admin: client, sendEmail: vi.fn(), sendPush: vi.fn(), appUrl: "https://app.test", log: vi.fn() });
    expect(stats.retry).toBe(1);
  });
  it("createSenders always provides a webhook sender", () => {
    expect(typeof createSenders({ APP_URL: "https://app.test" }).sendWebhook).toBe("function");
  });
});

describe("postPinned", () => {
  const target = { parsed: new URL("https://hooks.acme.io/b?x=1"), address: "93.184.216.34", family: 4, headers: { a: "b" }, body: "{}" };
  function fakeRequest(behave: (req: EventEmitter & { end: (b: string) => void }, respond: (res: EventEmitter & { statusCode?: number; destroy: () => void }) => void) => void) {
    const captured: { options?: Record<string, unknown>; body?: string; destroyed: number } = { destroyed: 0 };
    const request = ((options: Record<string, unknown>, onResponse: (res: unknown) => void) => {
      captured.options = options;
      const req = Object.assign(new EventEmitter(), { end: (b: string) => { captured.body = b; behave(req as never, onResponse as never); }, destroy: (err?: Error) => { captured.destroyed++; if (err) req.emit("error", err); } });
      return req;
    }) as never;
    return { request, captured };
  }

  it("connects to the vetted address regardless of what the name would resolve to, keeping the host for TLS", async () => {
    const { request, captured } = fakeRequest((_req, respond) => { const res = Object.assign(new EventEmitter(), { statusCode: 204, destroy: () => {} }); respond(res); res.emit("end"); });
    expect(await postPinned({ ...target, request })).toBe(204);
    const options = captured.options as { lookup: (h: string, o: unknown, cb: (e: null, a: unknown, f: number) => void) => void; hostname: string; servername: string; path: string; port: number };
    const answer: unknown[] = [];
    options.lookup("anything.example", {}, (_e, a, f) => answer.push(a, f));
    expect(answer).toEqual(["93.184.216.34", 4]);
    expect(options).toMatchObject({ hostname: "hooks.acme.io", servername: "hooks.acme.io", path: "/b?x=1", port: 443, method: "POST" });
    expect(captured.body).toBe("{}");
  });
  it("answers both lookup call shapes, and Node itself accepts it when opening a real socket to the pinned address", async () => {
    const lookup = pinnedLookup("127.0.0.1", 4);
    const shapes: unknown[] = [];
    lookup("x.invalid", { all: true }, (_e: unknown, a: unknown) => shapes.push(a));
    lookup("x.invalid", {}, (_e: unknown, a: unknown, f: unknown) => shapes.push([a, f]));
    lookup("x.invalid", ((_e: unknown, a: unknown) => shapes.push(a)) as never, undefined as never);
    expect(shapes).toEqual([[{ address: "127.0.0.1", family: 4 }], ["127.0.0.1", 4], "127.0.0.1"]);

    const server = net.createServer((socket) => socket.end("hello"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as net.AddressInfo;
    const received = await new Promise<string>((resolve, reject) => {
      const socket = net.connect({ host: "never-resolves.invalid", port, lookup } as net.NetConnectOpts);
      let data = "";
      socket.on("data", (chunk) => { data += chunk; });
      socket.on("end", () => resolve(data));
      socket.on("error", reject);
    });
    server.close();
    expect(received).toBe("hello");
  });
  it("stops reading an oversized response and still reports the status", async () => {
    let destroyed = 0;
    const { request } = fakeRequest((_req, respond) => { const res = Object.assign(new EventEmitter(), { statusCode: 200, destroy: () => { destroyed++; } }); respond(res); res.emit("data", Buffer.alloc(70 * 1024)); res.emit("end"); });
    expect(await postPinned({ ...target, request })).toBe(200);
    expect(destroyed).toBe(1);
  });
  it("rejects on a network error and on timeout", async () => {
    const boom = fakeRequest((req) => { req.emit("error", Object.assign(new Error("reset"), { code: "ECONNRESET" })); });
    await expect(postPinned({ ...target, request: boom.request })).rejects.toMatchObject({ code: "ECONNRESET" });
    const slow = fakeRequest((req) => { req.emit("timeout"); });
    await expect(postPinned({ ...target, request: slow.request })).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(slow.captured.destroyed).toBe(1);
  });
});