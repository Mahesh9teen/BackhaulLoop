import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "node:crypto";

import { assertPhotoMetadata, IMAGE_TYPES, imageTypeForKey, type parseEvidenceBody } from "./handoffEvidence";

export const ALLOWED_IMAGE_TYPES = IMAGE_TYPES;
const EXT: Record<(typeof ALLOWED_IMAGE_TYPES)[number], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Matches the key format enforced by public.record_handoff() in the database. */
export const handoffKey = (requestId: string, stage: "pickup" | "delivery", contentType: (typeof ALLOWED_IMAGE_TYPES)[number]) =>
  `handoffs/${requestId}/${stage}-${randomBytes(6).toString("hex")}.${EXT[contentType]}`;

export const s3Configured = () => Boolean(process.env.BUCKET_NAME && process.env.BUCKET_REGION);

export async function presignUpload(key: string, contentType: string, sizeBytes: number): Promise<string> {
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  return getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
    { expiresIn: 300 },
  );
}

export const VIEW_URL_SECONDS = 60;

/** A short-lived inline link for one recorded proof photo. The served type is forced from the key, never from object metadata. */
export async function presignView(key: string): Promise<string> {
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: process.env.BUCKET_NAME, Key: key, ResponseContentType: imageTypeForKey(key), ResponseContentDisposition: "inline",
    }),
    { expiresIn: VIEW_URL_SECONDS },
  );
}

export async function verifyAndAttestPhoto(photo: ReturnType<typeof parseEvidenceBody>, actorId: string) {
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  const metadata = await s3.send(new HeadObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: photo.key }));
  assertPhotoMetadata(metadata);
  const service = createClient(process.env.AMPLIFY_BACKEND_URL!, { awsCredentialsProvider: () => s3.config.credentials() });
  const result = await service.rpc("attest_handoff", {
    p_request_id: photo.requestId, p_stage: photo.stage, p_key: photo.key, p_actor_id: actorId,
    p_size_bytes: metadata.ContentLength, p_content_type: metadata.ContentType, p_etag: metadata.ETag,
  });
  if (result.error) throw new Error(`Photo attestation failed (${result.error.code})`);
}

export class PhotoTooLargeError extends Error {}

const FORMAT: Record<(typeof ALLOWED_IMAGE_TYPES)[number], "jpeg" | "png" | "webp"> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

/** Reads one recorded proof photo for AI analysis, refusing anything over `maxBytes` before or while downloading. */
export async function fetchPhotoBytes(key: string, maxBytes: number): Promise<{ bytes: Uint8Array; format: "jpeg" | "png" | "webp" }> {
  const format = FORMAT[imageTypeForKey(key)];
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  const object = await s3.send(new GetObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key }));
  if (typeof object.ContentLength === "number" && object.ContentLength > maxBytes) throw new PhotoTooLargeError();
  if (!object.Body) throw new Error("The photo has no content.");
  const bytes = await object.Body.transformToByteArray();
  if (bytes.byteLength > maxBytes) throw new PhotoTooLargeError();
  return { bytes, format };
}

/** Writes an advisory AI verdict with the server's IAM role; the caller was already verified by the API route. */
export async function recordAiPhotoCheck(args: { requestId: string; stage: "pickup" | "delivery"; key: string; actorId: string; verdict: unknown; model: string }) {
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  const service = createClient(process.env.AMPLIFY_BACKEND_URL!, { awsCredentialsProvider: () => s3.config.credentials() });
  const result = await service.rpc("record_ai_photo_check", {
    p_request_id: args.requestId, p_stage: args.stage, p_key: args.key, p_actor_id: args.actorId, p_verdict: args.verdict, p_model: args.model,
  });
  if (result.error) throw Object.assign(new Error(`AI check could not be saved (${result.error.code})`), { code: result.error.code });
}

/** Deletes proof photos by key (account erasure). Only keys under `handoffs/` are honoured. Returns how many S3 reported deleted. */
export async function deletePhotos(keys: string[]): Promise<number> {
  if (!s3Configured()) throw new Error("storage_not_configured");
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  const safe = keys.filter((k) => k.startsWith("handoffs/"));
  let deleted = 0;
  for (let i = 0; i < safe.length; i += 1000) {
    const out = await s3.send(new DeleteObjectsCommand({
      Bucket: process.env.BUCKET_NAME, Delete: { Objects: safe.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: false },
    }));
    if (out.Errors?.length) throw new Error("photo_delete_failed");
    deleted += out.Deleted?.length ?? 0;
  }
  return deleted;
}
