import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ai-cargo/route";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), configured: vi.fn(), validToken: vi.fn(), aiOn: vi.fn(), ask: vi.fn(), s3On: vi.fn(), fetchPhoto: vi.fn(), record: vi.fn(),
}));
vi.mock("@/lib/backend", () => ({ backendConfigured: mocks.configured, tokenIsValid: mocks.validToken, backendAs: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/aiServer", () => ({
  aiConfigured: mocks.aiOn, aiModelId: () => "test-model", askModel: mocks.ask,
  AiUnavailableError: class AiUnavailableError extends Error {},
}));
vi.mock("@/lib/s3", () => ({
  s3Configured: mocks.s3On, fetchPhotoBytes: mocks.fetchPhoto, recordAiPhotoCheck: mocks.record,
  PhotoTooLargeError: class PhotoTooLargeError extends Error {},
}));
import { PhotoTooLargeError } from "@/lib/s3";

const requestId = "10000000-0000-0000-0000-000000000009";
let ip = 0;
const call = (body: unknown, authenticated = true) => POST(new Request("http://localhost/api/ai-cargo", {
  method: "POST", headers: { "x-forwarded-for": `198.51.100.${++ip % 250}`, ...(authenticated ? { authorization: "Bearer aaa.bbb.ccc" } : {}) },
  body: typeof body === "string" ? body : JSON.stringify(body),
}));
const context = (over: Record<string, unknown> = {}) => ({
  actor_id: "driver", key: `handoffs/${requestId}/pickup-a.png`, handling_note: "Keep upright", payload_kg: 10, cached: null, used_today: 0, daily_limit: 30, ...over,
});
const modelAdvice = (over: Record<string, unknown> = {}) => JSON.stringify({
  label: "Cookies", profile: [0, 0.2, 0.2, 0.2, 0.1, 0.3, 0.2, 0.3], handlingNote: "Keep dry.", concerns: [], confidence: "medium", ...over,
});
const verdictReply = JSON.stringify({ goodsVisible: "yes", matchesDeclared: "yes", packaging: "sealed", imageQuality: "good", peopleOrFaces: false, personalDataVisible: false, concerns: [], summary: "Sealed crates." });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.configured.mockReturnValue(true);
  mocks.validToken.mockResolvedValue(true);
  mocks.aiOn.mockReturnValue(true);
  mocks.s3On.mockReturnValue(true);
  mocks.rpc.mockResolvedValue({ data: context(), error: null });
  mocks.fetchPhoto.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), format: "png" });
  mocks.record.mockResolvedValue(undefined);
});

describe("request gate", () => {
  it("requires sign-in, a backend, valid JSON of bounded size and a known mode", async () => {
    expect((await call({ mode: "describe", text: "bread" }, false)).status).toBe(401);
    expect((await call("{")).status).toBe(400);
    expect((await call({ mode: "describe", text: "x".repeat(5000) })).status).toBe(413);
    expect((await call({ mode: "explode" })).status).toBe(400);
    expect((await call(null)).status).toBe(400);
    mocks.configured.mockReturnValue(false);
    expect((await call({ mode: "describe", text: "bread" })).status).toBe(503);
  });

  it("rate limits a single client", async () => {
    const statuses: number[] = [];
    const burst = () => POST(new Request("http://localhost/api/ai-cargo", { method: "POST", headers: { "x-forwarded-for": "203.0.113.200", authorization: "Bearer aaa.bbb.ccc" }, body: JSON.stringify({ mode: "nope" }) }));
    for (let i = 0; i < 21; i++) statuses.push((await burst()).status);
    expect(statuses.slice(0, 20).every((s) => s === 400)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe("describe mode", () => {
  it("returns validated model advice and applies the safety guardrails on top of it", async () => {
    mocks.ask.mockResolvedValue(modelAdvice());
    const response = await call({ mode: "describe", text: "Chilled milk and nut-free cookies" });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.aiEnabled).toBe(true);
    expect(body.advice).toMatchObject({ label: "Cookies", source: "model" });
    expect(body.advice.profile[0]).toBe(1);
    expect(body.advice.raisedByGuardrails).toContain("Needs chilling");
    expect(mocks.ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("<cargo>\nChilled milk and nut-free cookies\n</cargo>") }));
  });

  it("falls back to offline rules when the model answer is unusable or the service fails", async () => {
    mocks.ask.mockResolvedValueOnce("not json at all");
    const unusable = await (await call({ mode: "describe", text: "fresh sourdough" })).json();
    expect(unusable.advice).toMatchObject({ source: "rules", label: "Fresh bread & pastry" });
    expect(unusable.note).toContain("could not be used");
    mocks.ask.mockRejectedValueOnce(new Error("throttled"));
    const down = await (await call({ mode: "describe", text: "fresh sourdough" })).json();
    expect(down.advice.source).toBe("rules");
    expect(down.note).toContain("unavailable");
  });

  it("uses offline rules, without any model call, when AI is not enabled", async () => {
    mocks.aiOn.mockReturnValue(false);
    const body = await (await call({ mode: "describe", text: "roasted coffee beans" })).json();
    expect(body).toMatchObject({ aiEnabled: false, advice: { source: "rules", label: "Coffee beans" } });
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it("rejects bad text and unverified tokens before spending anything", async () => {
    expect((await call({ mode: "describe", text: "ab" })).status).toBe(400);
    expect((await call({ mode: "describe", text: 12 })).status).toBe(400);
    mocks.validToken.mockResolvedValue(false);
    expect((await call({ mode: "describe", text: "bread" })).status).toBe(401);
    mocks.validToken.mockRejectedValue(new Error("down"));
    expect((await call({ mode: "describe", text: "bread" })).status).toBe(401);
    expect(mocks.ask).not.toHaveBeenCalled();
  });
});

describe("photo mode", () => {
  const photo = (over: Record<string, unknown> = {}) => call({ mode: "photo", requestId, stage: "pickup", ...over });

  it("analyses the recorded photo for a party, saves the verdict with the verified actor and returns it", async () => {
    mocks.ask.mockResolvedValue(verdictReply);
    const response = await photo();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ cached: false, saved: true, modelId: "test-model", verdict: { goodsVisible: "yes", packaging: "sealed" } });
    expect(mocks.rpc).toHaveBeenCalledWith("ai_photo_context", { p_request_id: requestId, p_stage: "pickup" });
    expect(mocks.fetchPhoto).toHaveBeenCalledWith(`handoffs/${requestId}/pickup-a.png`, 3.5 * 1024 * 1024);
    expect(mocks.ask).toHaveBeenCalledWith(expect.objectContaining({ image: { bytes: expect.any(Uint8Array), format: "png" }, text: expect.stringContaining("Declared weight: 10 kg") }));
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ requestId, stage: "pickup", actorId: "driver", key: `handoffs/${requestId}/pickup-a.png` }));
  });

  it("returns a saved result without a second model call", async () => {
    mocks.rpc.mockResolvedValue({ data: context({ cached: { verdict: { summary: "saved" }, model_id: "old-model", checked_at: "2026-12-17T10:00:00Z" } }), error: null });
    const body = await (await photo()).json();
    expect(body).toMatchObject({ cached: true, modelId: "old-model", verdict: { summary: "saved" } });
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(mocks.fetchPhoto).not.toHaveBeenCalled();
  });

  it("refuses strangers, missing photos and bad references before any download or model call", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    expect((await photo()).status).toBe(403);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "invalid_credential" } });
    expect((await photo()).status).toBe(401);
    mocks.rpc.mockResolvedValueOnce({ data: {}, error: null });
    expect((await photo()).status).toBe(403);
    mocks.rpc.mockResolvedValueOnce({ data: context({ key: null }), error: null });
    expect((await photo()).status).toBe(404);
    expect((await photo({ stage: "thumbnail" })).status).toBe(400);
    expect((await photo({ requestId: "nope" })).status).toBe(400);
    expect(mocks.fetchPhoto).not.toHaveBeenCalled();
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it("reports when AI or storage is off, or the daily allowance is spent, without calling the model", async () => {
    mocks.aiOn.mockReturnValue(false);
    expect((await photo()).status).toBe(503);
    mocks.aiOn.mockReturnValue(true);
    mocks.s3On.mockReturnValue(false);
    expect((await photo()).status).toBe(503);
    mocks.s3On.mockReturnValue(true);
    mocks.rpc.mockResolvedValue({ data: context({ used_today: 30 }), error: null });
    expect((await photo()).status).toBe(429);
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it("maps oversize photos, unusable answers and model failures to clear errors", async () => {
    mocks.fetchPhoto.mockRejectedValueOnce(new PhotoTooLargeError());
    expect((await photo()).status).toBe(413);
    mocks.ask.mockResolvedValueOnce("I cannot help with that");
    expect((await photo()).status).toBe(502);
    mocks.ask.mockRejectedValueOnce(new Error("boom"));
    expect((await photo()).status).toBe(502);
    mocks.fetchPhoto.mockRejectedValueOnce(Object.assign(new Error("gone"), { name: "NoSuchKey" }));
    expect((await photo()).status).toBe(404);
  });

  it("still returns the verdict when it could not be saved, and honours the server-side daily cap", async () => {
    mocks.ask.mockResolvedValue(verdictReply);
    mocks.record.mockRejectedValueOnce(Object.assign(new Error("db down"), { code: "XX000" }));
    expect(await (await photo()).json()).toMatchObject({ saved: false, verdict: { summary: "Sealed crates." } });
    mocks.record.mockRejectedValueOnce(Object.assign(new Error("limit"), { code: "54000" }));
    expect((await photo()).status).toBe(429);
  });

  it("never passes the AI answer through unvalidated", async () => {
    mocks.ask.mockResolvedValue(JSON.stringify({ goodsVisible: "yes", summary: "<img src=x onerror=alert(1)>", extra: "ignored", concerns: ["x".repeat(500)] }));
    const body = await (await photo()).json();
    expect(Object.keys(body.verdict).sort()).toEqual(["concerns", "goodsVisible", "imageQuality", "matchesDeclared", "packaging", "peopleOrFaces", "personalDataVisible", "summary"]);
    expect(body.verdict.concerns[0]).toHaveLength(140);
    expect(body.verdict.matchesDeclared).toBe("unclear");
  });
});
