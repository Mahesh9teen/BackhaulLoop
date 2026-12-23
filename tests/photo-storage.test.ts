import { beforeEach, expect, it, vi } from "vitest";
import { deletePhotos, fetchPhotoBytes, handoffKey, PhotoTooLargeError, presignUpload, recordAiPhotoCheck, presignView, s3Configured, verifyAndAttestPhoto } from "@/lib/s3";
const mocks = vi.hoisted(() => ({ head: vi.fn(), rpc: vi.fn(), client: vi.fn(), sign: vi.fn(), credentials: vi.fn() }));
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class { send = mocks.head; config = { credentials: mocks.credentials }; },
  HeadObjectCommand: class { constructor(public input: unknown) {} },
  PutObjectCommand: class { constructor(public input: unknown) {} },
  GetObjectCommand: class { constructor(public input: unknown) {} },
  DeleteObjectsCommand: class { constructor(public input: unknown) {} },
}));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: mocks.sign }));
vi.mock("@aws-amplifygen3/backend-client-js", () => ({ createClient: mocks.client }));
const photo = { requestId: "10000000-0000-0000-0000-000000000004", stage: "pickup" as const, key: "handoffs/synthetic/pickup-a.png" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BUCKET_NAME", "synthetic-private-photos");
  vi.stubEnv("BUCKET_REGION", "us-east-1");
  vi.stubEnv("AMPLIFY_BACKEND_URL", "https://synthetic.invalid");
  mocks.head.mockResolvedValue({ ContentLength: 1024, ContentType: "image/png", ETag: "synthetic-etag" });
  mocks.client.mockReturnValue({ rpc: mocks.rpc });
  mocks.rpc.mockResolvedValue({ error: null });
});
it("attests the actual stored metadata with a server IAM provider, not caller-supplied metadata", async () => {
  await verifyAndAttestPhoto(photo, "driver");
  expect(mocks.head.mock.calls[0][0].input).toEqual({ Bucket: "synthetic-private-photos", Key: photo.key });
  expect(mocks.client).toHaveBeenCalledWith("https://synthetic.invalid", { awsCredentialsProvider: expect.any(Function) });
  await mocks.client.mock.calls[0][1].awsCredentialsProvider();
  expect(mocks.credentials).toHaveBeenCalled();
  expect(mocks.rpc).toHaveBeenCalledWith("attest_handoff", {
    p_request_id: photo.requestId, p_stage: "pickup", p_key: photo.key, p_actor_id: "driver",
    p_size_bytes: 1024, p_content_type: "image/png", p_etag: "synthetic-etag",
  });
});
it.each([
  { ContentLength: 0, ContentType: "image/png", ETag: "etag" },
  { ContentLength: 10485761, ContentType: "image/png", ETag: "etag" },
  { ContentLength: 10, ContentType: "text/html", ETag: "etag" },
  { ContentLength: 10, ContentType: "image/png" },
])("never attests invalid stored image metadata %#", async (metadata) => {
  mocks.head.mockResolvedValue(metadata);
  await expect(verifyAndAttestPhoto(photo, "driver")).rejects.toThrow("Stored photo");
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("surfaces missing objects and IAM/backend failures without recording success", async () => {
  mocks.head.mockRejectedValueOnce(new Error("missing object"));
  await expect(verifyAndAttestPhoto(photo, "driver")).rejects.toThrow("missing object");
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
  await expect(verifyAndAttestPhoto(photo, "driver")).rejects.toThrow("Photo attestation failed (42501)");
});
it("presigns the exact bucket/key/type/size for five minutes and generates request-specific keys", async () => {
  mocks.sign.mockResolvedValue("synthetic-url");
  expect(await presignUpload(photo.key, "image/png", 1024)).toBe("synthetic-url");
  expect(mocks.sign.mock.calls[0][1].input).toEqual({
    Bucket: "synthetic-private-photos", Key: photo.key, ContentType: "image/png", ContentLength: 1024,
  });
  expect(mocks.sign.mock.calls[0][2]).toEqual({ expiresIn: 300 });
  expect(handoffKey(photo.requestId, "pickup", "image/png")).toMatch(new RegExp(`^handoffs/${photo.requestId}/pickup-[0-9a-f]{12}\\.png$`));
  expect(s3Configured()).toBe(true);
  vi.stubEnv("BUCKET_NAME", "");
  expect(s3Configured()).toBe(false);
});
it("signs a 60-second inline view link whose content type comes from the key, not stored metadata", async () => {
  mocks.sign.mockResolvedValue("synthetic-view-url");
  expect(await presignView(photo.key)).toBe("synthetic-view-url");
  expect(mocks.sign.mock.calls[0][1].input).toEqual({
    Bucket: "synthetic-private-photos", Key: photo.key, ResponseContentType: "image/png", ResponseContentDisposition: "inline",
  });
  expect(mocks.sign.mock.calls[0][2]).toEqual({ expiresIn: 60 });
  await expect(presignView("handoffs/synthetic/pickup-a.html")).rejects.toThrow("not a viewable image");
});

const body = (bytes: Uint8Array) => ({ transformToByteArray: async () => bytes });
it("reads a recorded photo for AI analysis with the format taken from the key", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  mocks.head.mockResolvedValue({ ContentLength: 3, Body: body(bytes) });
  expect(await fetchPhotoBytes(photo.key, 100)).toEqual({ bytes, format: "png" });
  expect(mocks.head.mock.calls[0][0].input).toEqual({ Bucket: "synthetic-private-photos", Key: photo.key });
  mocks.head.mockResolvedValue({ Body: body(bytes) });
  expect((await fetchPhotoBytes("handoffs/synthetic/pickup-a.jpg", 100)).format).toBe("jpeg");
});
it("refuses oversize photos from the declared length or the real bytes, and bodiless or non-image objects", async () => {
  mocks.head.mockResolvedValue({ ContentLength: 101, Body: body(new Uint8Array(1)) });
  await expect(fetchPhotoBytes(photo.key, 100)).rejects.toBeInstanceOf(PhotoTooLargeError);
  mocks.head.mockResolvedValue({ Body: body(new Uint8Array(101)) });
  await expect(fetchPhotoBytes(photo.key, 100)).rejects.toBeInstanceOf(PhotoTooLargeError);
  mocks.head.mockResolvedValue({ ContentLength: 1 });
  await expect(fetchPhotoBytes(photo.key, 100)).rejects.toThrow("no content");
  await expect(fetchPhotoBytes("handoffs/synthetic/pickup-a.html", 100)).rejects.toThrow("not a viewable image");
});
it("saves an AI verdict through the server IAM client and keeps the database error code", async () => {
  const args = { requestId: photo.requestId, stage: "pickup" as const, key: photo.key, actorId: "driver", verdict: { summary: "ok" }, model: "m" };
  await recordAiPhotoCheck(args);
  await mocks.client.mock.calls[0][1].awsCredentialsProvider();
  expect(mocks.credentials).toHaveBeenCalled();
  expect(mocks.rpc).toHaveBeenCalledWith("record_ai_photo_check", {
    p_request_id: photo.requestId, p_stage: "pickup", p_key: photo.key, p_actor_id: "driver", p_verdict: { summary: "ok" }, p_model: "m",
  });
  mocks.rpc.mockResolvedValue({ error: { code: "54000" } });
  await expect(recordAiPhotoCheck(args)).rejects.toMatchObject({ code: "54000" });
});
it("deletes only handoff photos, in batches of 1000, and counts what S3 reports", async () => {
  const keys = Array.from({ length: 1001 }, (_, i) => `handoffs/synthetic/p-${i}.png`);
  mocks.head.mockImplementation(async (command: { input: { Delete: { Objects: unknown[] } } }) => ({ Deleted: command.input.Delete.Objects }));
  expect(await deletePhotos([...keys, "somewhere-else/secret.png", "../handoffs-evil"])).toBe(1001);
  expect(mocks.head).toHaveBeenCalledTimes(2);
  expect(mocks.head.mock.calls[0][0].input).toMatchObject({ Bucket: "synthetic-private-photos", Delete: { Objects: expect.any(Array) } });
  expect(mocks.head.mock.calls[0][0].input.Delete.Objects).toHaveLength(1000);
  expect(JSON.stringify(mocks.head.mock.calls)).not.toContain("secret.png");
});
it("refuses to delete without storage and treats a partial S3 failure as a failure", async () => {
  mocks.head.mockResolvedValue({ Deleted: [], Errors: [{ Key: "handoffs/synthetic/p-1.png", Code: "AccessDenied" }] });
  await expect(deletePhotos(["handoffs/synthetic/p-1.png"])).rejects.toThrow("photo_delete_failed");
  vi.stubEnv("BUCKET_NAME", "");
  await expect(deletePhotos(["handoffs/synthetic/p-1.png"])).rejects.toThrow("storage_not_configured");
});
