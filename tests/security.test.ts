import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/translate/route";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { bearerLinkHeaders, contentSecurityPolicy, securityHeaders } from "@/lib/securityHeaders";

const mocks = vi.hoisted(() => ({ valid: vi.fn(), translate: vi.fn() }));
vi.mock("@/lib/backend", () => ({ tokenIsValid: mocks.valid }));
vi.mock("@/lib/translate", () => ({ translateHandlingNote: mocks.translate }));

const call = (body: string, token?: string, ip = "203.0.113.1") =>
  POST(new Request("http://localhost/api/translate", {
    method: "POST",
    headers: { "x-forwarded-for": ip, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body,
  }));
const note = JSON.stringify({ text: "Keep upright", target: "es" });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.translate.mockResolvedValue({ text: "x", source: "fallback" });
});

describe("/api/translate privacy and abuse controls", () => {
  it("sends text to Amazon Translate only for a backend-validated session", async () => {
    mocks.valid.mockResolvedValue(true);
    await call(note, "aaa.bbb.ccc", "198.51.100.1");
    expect(mocks.translate).toHaveBeenLastCalledWith("Keep upright", "es", true);

    mocks.valid.mockResolvedValue(false);
    await call(note, "forged.jwt.value", "198.51.100.2");
    expect(mocks.translate).toHaveBeenLastCalledWith("Keep upright", "es", false);

    await call(note, undefined, "198.51.100.3");
    expect(mocks.translate).toHaveBeenLastCalledWith("Keep upright", "es", false);
  });

  it("treats a failed token check as anonymous and rejects oversized bodies", async () => {
    mocks.valid.mockRejectedValue(new Error("down"));
    expect((await call(note, "aaa.bbb.ccc", "198.51.100.4")).status).toBe(200);
    expect(mocks.translate).toHaveBeenLastCalledWith("Keep upright", "es", false);
    expect((await call(JSON.stringify({ text: "a".repeat(5000), target: "es" }), undefined, "198.51.100.5")).status).toBe(413);
  });

  it("rate limits a single client", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await call(note, undefined, "198.51.100.99")).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe("rate limiter", () => {
  it("resets after the window and bounds memory", () => {
    let t = 0;
    const allow = createRateLimiter(2, 1000, () => t, 2);
    expect([allow("a"), allow("a"), allow("a")]).toEqual([true, true, false]);
    t = 1001;
    expect(allow("a")).toBe(true);
    allow("b");
    expect(allow("c")).toBe(true);
  });
  it("uses the first forwarded address", () => {
    expect(clientKey(new Headers({ "x-forwarded-for": "1.1.1.1, 10.0.0.1" }))).toBe("1.1.1.1");
    expect(clientKey(new Headers())).toBe("unknown");
  });
});

describe("security headers", () => {
  it("restricts framing, objects and cross-origin connections in production", () => {
    const csp = contentSecurityPolicy({
      backendUrl: "https://api.example.com/rest",
      s3Bucket: "photos-example",
      s3Region: "us-east-1",
      production: true,
    });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://api.example.com https://photos-example.s3.us-east-1.amazonaws.com https://s3.us-east-1.amazonaws.com");
    expect(csp).not.toContain("https://*.amazonaws.com");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("upgrade-insecure-requests");
  });
  it("adds HSTS only in production and tolerates a missing backend URL", () => {
    expect(securityHeaders({ production: true }).map((h) => h.key)).toContain("Strict-Transport-Security");
    expect(securityHeaders({ backendUrl: "not a url", production: false }).map((h) => h.key)).not.toContain("Strict-Transport-Security");
  });
  it("does not admit arbitrary AWS origins when the bucket configuration is invalid", () => {
    const csp = contentSecurityPolicy({ s3Bucket: "bad bucket", s3Region: "us-east-1", production: true });
    expect(csp).not.toContain("amazonaws.com");
  });
  it("lets inline proof photos load only from the configured bucket", () => {
    const csp = contentSecurityPolicy({ s3Bucket: "photos-example", s3Region: "us-east-1", production: true });
    expect(csp).toContain("img-src 'self' data: blob: https://photos-example.s3.us-east-1.amazonaws.com https://s3.us-east-1.amazonaws.com;");
  });
  it("keeps bearer-link pages out of caches, indexes and Referer headers", () => {
    const headers = Object.fromEntries(bearerLinkHeaders.map((h) => [h.key, h.value]));
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["Cache-Control"]).toBe("no-store");
    expect(headers["X-Robots-Tag"]).toContain("noindex");
  });
});
