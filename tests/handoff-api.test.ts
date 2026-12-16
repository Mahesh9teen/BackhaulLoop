import { beforeEach, describe, expect, it, vi } from "vitest";
import { HandoffEvidenceError } from "@/lib/handoffEvidence";
import { GET, POST, PUT } from "@/app/api/handoff/route";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), attest: vi.fn(), presign: vi.fn(), view: vi.fn(), backendReady: vi.fn(), storageReady: vi.fn() }));
vi.mock("@/lib/backend", () => ({ backendConfigured: mocks.backendReady, backendAs: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/s3", () => ({
  s3Configured: mocks.storageReady, ALLOWED_IMAGE_TYPES: ["image/png"],
  handoffKey: () => "synthetic-key", presignUpload: mocks.presign, presignView: mocks.view, VIEW_URL_SECONDS: 60, verifyAndAttestPhoto: mocks.attest,
}));
const requestId = "10000000-0000-0000-0000-000000000004";
const payload = { requestId, stage: "pickup", key: `handoffs/${requestId}/pickup-a.png` };
const request = (body: unknown = payload, authenticated = true) => new Request("http://localhost/api/handoff", {
  method: "PUT", headers: { "content-type": "application/json", ...(authenticated ? { authorization: "Bearer aaa.bbb.ccc" } : {}) },
  body: JSON.stringify(body),
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "handoff_context" ? { actor_id: "driver" } : "accepted_by_both", error: null }));
  mocks.presign.mockResolvedValue("https://synthetic.invalid/upload");
  mocks.view.mockResolvedValue("https://synthetic.invalid/view");
  mocks.attest.mockResolvedValue(undefined);
  mocks.backendReady.mockReturnValue(true);
  mocks.storageReady.mockReturnValue(true);
});
describe("authenticated photo confirmation", () => {
  it("rejects missing authentication and cross-request keys before storage IO", async () => {
    expect((await PUT(request(payload, false))).status).toBe(401);
    expect((await PUT(request({ ...payload, key: "handoffs/other/pickup-a.png" }))).status).toBe(400);
    expect(mocks.attest).not.toHaveBeenCalled();
  });
  it("does not upload or attest for pending/inaccessible requests", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await PUT(request())).status).toBe(403);
    expect((await POST(request({ requestId, stage: "pickup", contentType: "image/png", sizeBytes: 1024 }))).status).toBe(403);
    expect(mocks.attest).not.toHaveBeenCalled();
    expect(mocks.presign).not.toHaveBeenCalled();
  });
  it("does not issue an upload URL for a file larger than the server limit", async () => {
    const response = await POST(request({ requestId, stage: "pickup", contentType: "image/png", sizeBytes: 10 * 1024 * 1024 + 1 }));
    expect(response.status).toBe(400);
    expect(mocks.presign).not.toHaveBeenCalled();
  });
  it.each([
    [new HandoffEvidenceError("Stored photo is empty"), 400],
    [Object.assign(new Error("missing"), { name: "NotFound" }), 404],
    [new Error("attestation unavailable"), 502],
  ])("does not record missing/invalid/unverified objects %#", async (error, status) => {
    mocks.attest.mockRejectedValue(error);
    expect((await PUT(request())).status).toBe(status);
    expect(mocks.rpc).not.toHaveBeenCalledWith("record_handoff", expect.anything());
  });
  it("uses the authenticated actor, verifies first, then preserves awaiting-code status", async () => {
    const response = await PUT(request({ ...payload, actor_id: "forged" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "accepted_by_both" });
    expect(mocks.attest).toHaveBeenCalledWith(payload, "driver");
    expect(mocks.rpc).toHaveBeenLastCalledWith("record_handoff", { p_request_id: requestId, p_stage: "pickup", p_photo_key: payload.key });
  });
  it("surfaces a recording failure after successful object verification", async () => {
    mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === "handoff_context"
      ? { data: { actor_id: "driver" }, error: null } : { data: null, error: { code: "P0001", message: "loading_check_required: secret database detail" } }));
    const response = await PUT(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Handoff could not be recorded. Check that the required workflow steps are complete." });
  });
  it("presigns only an unlocked party's allowed image", async () => {
    const response = await POST(request({ requestId, stage: "pickup", contentType: "image/png", sizeBytes: 1024 }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ key: "synthetic-key", uploadUrl: "https://synthetic.invalid/upload", expiresInSeconds: 300 });
  });
  it("reports missing backend/storage configuration before issuing a URL", async () => {
    mocks.backendReady.mockReturnValue(false);
    expect((await PUT(request())).status).toBe(503);
    mocks.backendReady.mockReturnValue(true);
    mocks.storageReady.mockReturnValue(false);
    expect((await PUT(request())).status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON and unsupported upload types explicitly", async () => {
    const malformed = new Request("http://localhost/api/handoff", { method: "PUT", headers: { authorization: "Bearer aaa.bbb.ccc" }, body: "{" });
    expect((await PUT(malformed)).status).toBe(400);
    expect((await POST(request({ requestId, stage: "pickup", contentType: "text/html", sizeBytes: 1024 }))).status).toBe(400);
  });
  it("rejects missing actor context and invalid credentials without storage access", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValueOnce({ data: null, error: { code: "invalid_credential" } });
    expect((await PUT(request())).status).toBe(403);
    expect((await PUT(request())).status).toBe(401);
    expect(mocks.attest).not.toHaveBeenCalled();
  });
  it("does not return success for unknown recording status or a failed presign", async () => {
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "handoff_context" ? { actor_id: "driver" } : null, error: null }));
    expect((await PUT(request())).status).toBe(502);
    mocks.presign.mockRejectedValue(new Error("storage unavailable"));
    expect((await POST(request({ requestId, stage: "pickup", contentType: "image/png", sizeBytes: 1024 }))).status).toBe(502);
  });
});
describe("authenticated inline photo viewer", () => {
  const photoKey = `handoffs/${requestId}/pickup-a.png`;
  const view = (query = `requestId=${requestId}&stage=pickup`, authenticated = true) => GET(new Request(`http://localhost/api/handoff?${query}`, {
    headers: authenticated ? { authorization: "Bearer aaa.bbb.ccc" } : {},
  }));
  it("signs a short-lived link for the key the database returns to an unlocked party", async () => {
    mocks.rpc.mockResolvedValue({ data: photoKey, error: null });
    const response = await view();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: "https://synthetic.invalid/view", expiresInSeconds: 60 });
    expect(mocks.rpc).toHaveBeenCalledWith("handoff_photo_key", { p_request_id: requestId, p_stage: "pickup" });
    expect(mocks.view).toHaveBeenCalledWith(photoKey);
  });
  it("never accepts a key from the client and rejects bad references before any lookup", async () => {
    expect((await view(`requestId=${requestId}&stage=thumbnail`)).status).toBe(400);
    expect((await view(`requestId=not-a-uuid&stage=pickup`)).status).toBe(400);
    expect((await view("", false)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.view).not.toHaveBeenCalled();
  });
  it("does not sign for strangers, missing photos or a key outside the request", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await view()).status).toBe(403);
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect((await view()).status).toBe(404);
    mocks.rpc.mockResolvedValue({ data: "handoffs/someone-else/pickup-a.png", error: null });
    expect((await view()).status).toBe(400);
    expect(mocks.view).not.toHaveBeenCalled();
  });
  it("maps signing failures to a generic error", async () => {
    mocks.rpc.mockResolvedValue({ data: photoKey, error: null });
    mocks.view.mockRejectedValue(new Error("storage unavailable"));
    expect((await view()).status).toBe(502);
  });
});