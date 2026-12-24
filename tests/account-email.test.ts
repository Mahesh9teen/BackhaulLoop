import { afterEach, describe, expect, it, vi } from "vitest";
import { formatWhen, signInEmail, trustedAppUrl, welcomeEmail } from "@/lib/authMail";
import { handleAccountEmail, type AccountEmailDeps } from "@/lib/accountEmail";

const TOKEN = "aaa.bbb.ccc";
const post = (body: unknown, over: { token?: string | null; headers?: Record<string, string> } = {}) => new Request("https://app.test/api/account/email", {
  method: "POST",
  headers: { ...(over.token === null ? {} : { authorization: `Bearer ${over.token ?? TOKEN}` }), "content-type": "application/json", origin: "https://preview-x--backhaulloop.amplify.app",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126 Safari/537", ...over.headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const deps = (over: Partial<AccountEmailDeps> = {}): AccountEmailDeps => ({
  enabled: () => true, allow: () => true, clientKey: () => "ip",
  identity: vi.fn(async () => ({ data: { id: "u1", email: "alice@bakery.com", email_verified: true, name: "Alice Baker" }, error: null })),
  claim: vi.fn(async () => ({ data: true, error: null })),
  release: vi.fn(async () => undefined),
  send: vi.fn(async () => undefined),
  now: () => new Date("2026-12-24T04:35:00Z"),
  fallbackUrl: "https://live.example",
  log: vi.fn(),
  ...over,
});
const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

describe("handleAccountEmail", () => {
  it("emails the verified address from the token a welcome, once the database allows it", async () => {
    const d = deps();
    const res = await handleAccountEmail(post({ kind: "welcome" }), d);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await body(res)).toEqual({ ok: true, sent: true });
    expect(d.claim).toHaveBeenCalledWith("u1", "welcome");
    const [to, mail] = (d.send as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(to).toBe("alice@bakery.com");
    expect(mail.subject).toMatch(/thank you for creating your account/i);
    expect(mail.html).toContain("https://preview-x--backhaulloop.amplify.app/dashboard");
  });

  it("sends a sign-in notice with the time and a readable device", async () => {
    const d = deps();
    await handleAccountEmail(post({ kind: "signin" }), d);
    const mail = (d.send as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(mail.subject).toBe("You signed in to BackhaulLoop");
    expect(mail.text).toContain("24 Dec 2026, 04:35 UTC");
    expect(mail.text).toContain("Chrome on Windows");
  });

  it("never sends to an address from the request body or headers, only the one in the token", async () => {
    const d = deps();
    await handleAccountEmail(post({ kind: "welcome", email: "victim@elsewhere.com", to: "victim@elsewhere.com" }, { headers: { "x-email": "victim@elsewhere.com" } }), d);
    expect((d.send as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(["alice@bakery.com"]);
  });

  it("does nothing for an unverified address, so nobody can make us mail a stranger", async () => {
    const d = deps({ identity: vi.fn(async () => ({ data: { id: "u1", email: "victim@elsewhere.com", email_verified: false }, error: null })) });
    const res = await handleAccountEmail(post({ kind: "welcome" }), d);
    expect(await body(res)).toEqual({ ok: true, sent: false, reason: "email_unverified" });
    expect(d.claim).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("answers 200 without sending when the database has already used the claim", async () => {
    const d = deps({ claim: vi.fn(async () => ({ data: false, error: null })) });
    expect(await body(await handleAccountEmail(post({ kind: "signin" }), d))).toEqual({ ok: true, sent: false, reason: "already_sent_recently" });
    expect(d.send).not.toHaveBeenCalled();
  });

  it("is rate limited, needs a token and a known kind, and stays off until a sender is configured", async () => {
    expect((await handleAccountEmail(post({ kind: "welcome" }), deps({ allow: () => false }))).status).toBe(429);
    expect((await handleAccountEmail(post({ kind: "welcome" }, { token: null }), deps())).status).toBe(401);
    for (const bad of [{}, { kind: "newsletter" }, "not json"]) expect((await handleAccountEmail(post(bad), deps())).status).toBe(400);
    const off = deps({ enabled: () => false });
    const res = await handleAccountEmail(post({ kind: "welcome" }), off);
    expect(res.status).toBe(503);
    expect(await body(res)).toEqual({ error: "email_unavailable" });
    expect(off.identity).not.toHaveBeenCalled();
  });

  it("rejects a forged token or an identity without an address", async () => {
    for (const identity of [vi.fn(async () => ({ data: null, error: { message: "jwt" } })), vi.fn(async () => { throw new Error("down"); }), vi.fn(async () => ({ data: { id: "u1" }, error: null }))]) {
      const d = deps({ identity });
      expect((await handleAccountEmail(post({ kind: "welcome" }), d)).status).toBe(401);
      expect(d.claim).not.toHaveBeenCalled();
    }
  });

  it("gives the claim back when sending fails, so the welcome can be retried, and does not leak the address", async () => {
    const d = deps({ send: vi.fn(async () => { throw Object.assign(new Error("MessageRejected: alice@bakery.com not verified"), { name: "MessageRejected" }); }) });
    const res = await handleAccountEmail(post({ kind: "welcome" }), d);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await body(res))).not.toContain("alice@bakery.com");
    expect(d.release).toHaveBeenCalledWith("u1", "welcome");
    expect(JSON.stringify((d.log as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("alice@bakery.com");
  });

  it("answers 502 when the claim itself fails", async () => {
    for (const claim of [vi.fn(async () => ({ data: null, error: { message: "boom" } })), vi.fn(async () => { throw new Error("net"); })]) {
      const d = deps({ claim });
      expect((await handleAccountEmail(post({ kind: "welcome" }), d)).status).toBe(502);
      expect(d.send).not.toHaveBeenCalled();
    }
  });

  it("builds links from a trusted origin only", async () => {
    const d = deps();
    await handleAccountEmail(post({ kind: "welcome" }, { headers: { origin: "https://evil.example" } }), d);
    expect((d.send as ReturnType<typeof vi.fn>).mock.calls[0][1].html).toContain("https://live.example/dashboard");
  });
});

describe("email content", () => {
  it("escapes a hostile display name and keeps links on the app", () => {
    const mail = welcomeEmail({ name: `<script>alert(1)</script> "Bob"`, appUrl: "https://live.example" });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(mail.text).toContain("https://live.example/dashboard");
  });

  it("falls back to a plain greeting without a name and carries a plain-text part", () => {
    const mail = welcomeEmail({ name: "  ", appUrl: "https://live.example" });
    expect(mail.text.startsWith("Hi,")).toBe(true);
    expect(mail.text).toMatch(/Thank you for creating your BackhaulLoop account/);
  });

  it("tells a signed-in person what to do if it was not them, with the time and device escaped", () => {
    const mail = signInEmail({ name: "Alice", appUrl: "https://live.example", when: new Date("2026-12-24T04:35:00Z"), device: `<b>x</b>` });
    expect(mail.html).toContain("Sign out everywhere");
    expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(mail.html).toContain("https://live.example/dashboard/privacy");
  });
});

describe("helpers", () => {
  it("trusts only the live site family and localhost", () => {
    expect(trustedAppUrl("https://backhaulloop.amplify.app", "F")).toBe("https://backhaulloop.amplify.app");
    expect(trustedAppUrl("http://localhost:3000", "F")).toBe("http://localhost:3000");
    for (const bad of ["https://evil.example", "http://x.amplify.app", "javascript:alert(1)", "not a url", null]) expect(trustedAppUrl(bad, "F")).toBe("F");
  });

  it("formats times in UTC", () => {
    expect(formatWhen(new Date("2026-01-05T23:07:00Z"))).toBe("5 Jan 2026, 23:07 UTC");
  });
});

describe("sendAccountMail", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it("is off without a sender and builds the SES request when one is set", async () => {
    const send = vi.fn(async () => ({}));
    vi.doMock("@aws-sdk/client-sesv2", () => ({ SESv2Client: class { send = send; }, SendEmailCommand: class { constructor(public input: unknown) {} } }));
    vi.stubEnv("AUTH_MAIL_FROM", "");
    let mail = await import("@/lib/mail");
    expect(mail.authMailEnabled()).toBe(false);
    vi.stubEnv("AUTH_MAIL_FROM", " BackhaulLoop <no-reply@bakery.com> ");
    vi.resetModules();
    mail = await import("@/lib/mail");
    expect(mail.authMailEnabled()).toBe(true);
    await mail.sendAccountMail("alice@bakery.com", { subject: "S", html: "<p>h</p>", text: "t" });
    expect((send.mock.calls[0] as unknown as [{ input: Record<string, unknown> }])[0].input).toMatchObject({
      FromEmailAddress: "BackhaulLoop <no-reply@bakery.com>", Destination: { ToAddresses: ["alice@bakery.com"] },
      Content: { Simple: { Subject: { Data: "S" }, Body: { Html: { Data: "<p>h</p>" }, Text: { Data: "t" } } } },
    });
    vi.doUnmock("@aws-sdk/client-sesv2");
  });
});
