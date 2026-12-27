import { describe, expect, it, vi } from "vitest";
import { API_KEY_PATTERN, bearerApiKey, generateApiKey, keyPrefix, sha256Hex } from "@/lib/apiKeys";
import { decodeCursor, encodeCursor, handleApiV1, parseListQuery, type ApiV1Deps } from "@/lib/apiV1";

const KEY = `bhl_live_${"A1b2C3d4E5".repeat(4)}`;
const ID = "5f1c2d3e-aaaa-4bbb-8ccc-000000000001";
const get = (path = "/api/v1/loops", key: string | null = KEY) => new Request(`https://app.test${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
const deps = (over: Partial<ApiV1Deps> = {}): ApiV1Deps => ({
  allow: () => true, hash: async (k) => `hash(${k})`,
  authenticate: vi.fn(async () => ({ data: "owner-1", error: null })),
  listLoops: vi.fn(async () => ({ data: [{ id: ID, created_at: "2026-12-26T10:00:00.123456+00:00" }], error: null })),
  getLoop: vi.fn(async () => ({ data: { id: ID }, error: null })),
  ledger: vi.fn(async () => ({ data: [{ month: "2026-12-01" }], error: null })),
  me: vi.fn(async () => ({ data: { business_name: "Hearth" }, error: null })),
  log: vi.fn(),
  ...over,
});
const body = async (r: Response) => (await r.json()) as Record<string, unknown>;

describe("API keys", () => {
  it("generates 40 unbiased base62 characters from the random source, and discards biased bytes", () => {
    const bytes = vi.fn((n: number) => Uint8Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 255 : i % 62)));
    const key = generateApiKey(bytes);
    expect(key).toMatch(API_KEY_PATTERN);
    expect(bytes).toHaveBeenCalled();
    expect(key.slice(9)).not.toMatch(/[^A-Za-z0-9]/);
  });
  it("makes different keys from different randomness and recognises its own format", () => {
    const rnd = (seed: number) => (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * seed) % 248);
    expect(generateApiKey(rnd(7))).not.toBe(generateApiKey(rnd(11)));
    expect(API_KEY_PATTERN.test(KEY)).toBe(true);
    expect(API_KEY_PATTERN.test("bhl_live_short")).toBe(false);
    expect(API_KEY_PATTERN.test(`bhl_test_${"a".repeat(40)}`)).toBe(false);
  });
  it("shows only a short prefix, and hashes consistently with SHA-256", async () => {
    expect(keyPrefix(KEY)).toBe("bhl_live_A1b2");
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("accepts a bearer key only in the right shape", () => {
    expect(bearerApiKey(`Bearer ${KEY}`)).toBe(KEY);
    for (const bad of [null, "", KEY, `Basic ${KEY}`, "Bearer nope", `Bearer ${KEY} extra`, `Bearer ${KEY}x`]) expect(bearerApiKey(bad)).toBeNull();
  });
});

describe("cursor", () => {
  const row = { created_at: "2026-12-26T10:00:00.123456+00:00", id: ID };
  it("round-trips the full-precision timestamp and id, and is URL-safe", () => {
    const token = encodeCursor(row)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(token)).toEqual({ ts: "2026-12-26T10:00:00.123456+00:00", id: ID });
    expect(encodeURIComponent(token)).toBe(token);
  });
  it("refuses a missing, malformed or tampered cursor instead of passing it to the database", () => {
    expect(encodeCursor({ created_at: 5, id: ID })).toBeNull();
    for (const bad of ["", "short", "!!!!!!!!!!!!!!!!!!!!!!", Buffer.from("2026-12-26|x").toString("base64url"), Buffer.from(`not a date|${ID}`).toString("base64url"),
      Buffer.from(`2026-12-26T10:00:00Z|not-a-uuid`).toString("base64url"), Buffer.from(`2026-12-26T10:00:00Z|${ID}|extra`).toString("base64url"),
      Buffer.from(`2026-12-26T10:00:00Z'; drop table x;--|${ID}`).toString("base64url")]) expect(decodeCursor(bad), bad).toBeNull();
  });
});

describe("parseListQuery", () => {
  const q = (s: string) => parseListQuery(new URLSearchParams(s));
  it("defaults to 50 and validates every parameter", () => {
    expect(q("")).toEqual({ ok: true, status: null, limit: 50, cursor: null });
    const cursor = encodeCursor({ created_at: "2026-12-26T10:00:00Z", id: ID })!;
    expect(q(`status=delivered&limit=100&cursor=${cursor}`)).toEqual({ ok: true, status: "delivered", limit: 100, cursor: { ts: "2026-12-26T10:00:00Z", id: ID } });
    for (const bad of ["status=bogus", "limit=0", "limit=101", "limit=1.5", "limit=abc", "cursor=yesterday", "before=2026-12-26"]) {
      if (bad.startsWith("before")) expect(q(bad).ok, bad).toBe(true);
      else expect(q(bad).ok, bad).toBe(false);
    }
  });
});

describe("handleApiV1", () => {
  it("answers 401 without a usable key, before touching the database", async () => {
    const d = deps();
    for (const key of [null, "garbage"]) {
      const res = await handleApiV1(get("/api/v1/me", key), { kind: "me" }, d);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
    }
    expect(d.authenticate).not.toHaveBeenCalled();
  });
  it("answers 401 for a key the database does not know, expired or revoked", async () => {
    const res = await handleApiV1(get(), { kind: "loops" }, deps({ authenticate: vi.fn(async () => ({ data: null, error: null })) }));
    expect(res.status).toBe(401);
    expect((await body(res)).error).toMatchObject({ code: "unauthorized" });
  });
  it("rate limits per key hash and says when to retry", async () => {
    const allow = vi.fn(() => false);
    const res = await handleApiV1(get(), { kind: "loops" }, deps({ allow }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(allow).toHaveBeenCalledWith(`hash(${KEY})`);
  });
  it("lists loops for the key's owner, with a paging cursor only when the page is full", async () => {
    const d = deps();
    const res = await handleApiV1(get("/api/v1/loops?status=delivered&limit=1"), { kind: "loops" }, d);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(d.listLoops).toHaveBeenCalledWith("owner-1", "delivered", 1, null);
    const page = await body(res);
    expect(page.data).toEqual([{ id: ID, created_at: "2026-12-26T10:00:00.123456+00:00" }]);
    expect(decodeCursor(page.next_cursor as string)).toEqual({ ts: "2026-12-26T10:00:00.123456+00:00", id: ID });
    const next = await handleApiV1(get(`/api/v1/loops?limit=1&cursor=${page.next_cursor}`), { kind: "loops" }, d);
    expect(next.status).toBe(200);
    expect(d.listLoops).toHaveBeenLastCalledWith("owner-1", null, 1, { ts: "2026-12-26T10:00:00.123456+00:00", id: ID });
    const short = await handleApiV1(get("/api/v1/loops?limit=5"), { kind: "loops" }, d);
    expect((await body(short)).next_cursor).toBeNull();
  });
  it("rejects bad query parameters with 400", async () => {
    const res = await handleApiV1(get("/api/v1/loops?limit=1000"), { kind: "loops" }, deps());
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatchObject({ code: "invalid_request" });
  });
  it("reads one loop, 404 when it is not the owner's, 400 for a malformed id", async () => {
    expect((await body(await handleApiV1(get(`/api/v1/loops/${ID}`), { kind: "loop", id: ID }, deps()))).data).toEqual({ id: ID });
    expect((await handleApiV1(get(), { kind: "loop", id: ID }, deps({ getLoop: vi.fn(async () => ({ data: null, error: null })) }))).status).toBe(404);
    const d = deps();
    expect((await handleApiV1(get(), { kind: "loop", id: "1; drop table" }, d)).status).toBe(400);
    expect(d.getLoop).not.toHaveBeenCalled();
  });
  it("serves the ledger and the profile", async () => {
    expect((await body(await handleApiV1(get(), { kind: "ledger" }, deps()))).data).toEqual([{ month: "2026-12-01" }]);
    expect((await body(await handleApiV1(get(), { kind: "me" }, deps()))).data).toEqual({ business_name: "Hearth" });
  });
  it("answers 502 without leaking details when the database fails, however it fails", async () => {
    const failing = [
      deps({ authenticate: vi.fn(async () => { throw new Error("db password leaked"); }) }),
      deps({ authenticate: vi.fn(async () => ({ data: null, error: { message: "relation api_keys missing" } })) }),
      deps({ listLoops: vi.fn(async () => ({ data: null, error: { message: "boom" } })) }),
      deps({ listLoops: vi.fn(async () => { throw new Error("socket"); }) }),
    ];
    for (const d of failing) {
      const res = await handleApiV1(get(), { kind: "loops" }, d);
      expect(res.status).toBe(502);
      expect(JSON.stringify(await body(res))).not.toMatch(/password|relation|socket|boom/);
    }
    expect((await handleApiV1(get(), { kind: "ledger" }, deps({ ledger: vi.fn(async () => ({ data: null, error: { message: "x" } })) }))).status).toBe(502);
    expect((await handleApiV1(get(), { kind: "me" }, deps({ me: vi.fn(async () => ({ data: null, error: null })) }))).status).toBe(502);
  });
  it("hashes with SHA-256 by default, so the plain key never reaches the database", async () => {
    const authenticate = vi.fn(async () => ({ data: "owner-1", error: null }));
    await handleApiV1(get(), { kind: "me" }, { ...deps({ authenticate }), hash: undefined });
    const sent = (authenticate.mock.calls[0] as unknown as [string])[0];
    expect(sent).toMatch(/^[0-9a-f]{64}$/);
    expect(sent).toBe(await sha256Hex(KEY));
    expect(sent).not.toContain("bhl_live");
  });
});
