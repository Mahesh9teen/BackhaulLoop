import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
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
