import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/track/[token]/route";
import { codeFromHash, formatCode, parseSharedTracking, TRACK_TOKEN, trackingUrl } from "@/lib/sharedTracking";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), configured: vi.fn() }));
vi.mock("@/lib/backend", () => ({ backendConfigured: mocks.configured, backendAnon: () => ({ rpc: mocks.rpc }) }));

const token = "a".repeat(64);
const call = (value = token, ip = "203.0.113.7") => GET(
  new Request(`http://localhost/api/track/${value}`, { headers: { "x-forwarded-for": ip } }),
  { params: Promise.resolve({ token: value }) },
);
const view = {
  status: "in_transit", zone_from: "Zone B", zone_to: "Zone E", estimated_pickup_at: null, estimated_delivery_at: "2026-12-16T10:00:00Z",
  delivery_due_at: null, recipient_code_required: true, expires_at: "2026-12-19T10:00:00Z",
  position: { source: "trip", latitude: 47.6, longitude: -122.4, accuracy_m: 12, observed_at: "2026-12-16T09:00:00Z", expires_at: "2026-12-16T09:05:00Z", dropoff_latitude: 47.62, dropoff_longitude: -122.32 },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.configured.mockReturnValue(true);
  mocks.rpc.mockResolvedValue({ data: view, error: null });
});

describe("shared tracking link helpers", () => {
  it("validates 256-bit hex tokens only", () => {
    expect(TRACK_TOKEN.test(token)).toBe(true);
    for (const bad of ["", "abc", "A".repeat(64), "g".repeat(64), `${token}0`]) expect(TRACK_TOKEN.test(bad)).toBe(false);
  });

  it("keeps the recipient code in the URL fragment and ignores malformed codes", () => {
    expect(trackingUrl("https://app.test", token, "ABCDEF012345")).toBe(`https://app.test/track/${token}#code=abcdef012345`);
    expect(trackingUrl("https://app.test", token, "not-a-code")).toBe(`https://app.test/track/${token}`);
    expect(trackingUrl("https://app.test", token)).toBe(`https://app.test/track/${token}`);
    expect(codeFromHash("#code=abcdef012345")).toBe("abcdef012345");
    expect(codeFromHash("#code=xyz")).toBeNull();
    expect(codeFromHash("")).toBeNull();
    expect(formatCode("abcdef012345")).toBe("abcd ef01 2345");
  });

  it("parses the public view and rejects an unknown status or unsourced position", () => {
    expect(parseSharedTracking(view)).toMatchObject({ status: "in_transit", position: { source: "trip", dropoffLatitude: 47.62 } });
    expect(parseSharedTracking({ status: "delivered", position: null }).position).toBeNull();
    expect(() => parseSharedTracking({ status: "teleporting" })).toThrow();
    expect(() => parseSharedTracking({ ...view, position: { ...view.position, source: "satellite" } })).toThrow();
  });
});

describe("GET /api/track/[token]", () => {
  it("returns the token-gated view uncached and unindexed", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(mocks.rpc).toHaveBeenCalledWith("shared_tracking", { p_token: token });
    expect((await response.json()).status).toBe("in_transit");
  });

  it("answers malformed tokens without touching the backend, and treats unknown tokens identically", async () => {
    expect((await call("nope")).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: { status: "not_found" }, error: null });
    const unknown = await call(token, "203.0.113.8");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ status: "not_found" });
  });

  it("reports configuration and backend failures without leaking details", async () => {
    mocks.configured.mockReturnValue(false);
    expect((await call(token, "203.0.113.9")).status).toBe(503);
    mocks.configured.mockReturnValue(true);
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "boom", message: "secret detail" } });
    const failed = await call(token, "203.0.113.10");
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain("secret");
  });

  it("rate limits a single client", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 121; i++) statuses.push((await call(token, "198.51.100.77")).status);
    expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
  });
});
