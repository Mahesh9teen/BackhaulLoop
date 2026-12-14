import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "node:crypto";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const EXT: Record<(typeof ALLOWED_IMAGE_TYPES)[number], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Matches the key format enforced by public.record_handoff() in the database. */
export const handoffKey = (requestId: string, stage: "pickup" | "delivery", contentType: (typeof ALLOWED_IMAGE_TYPES)[number]) =>
  `handoffs/${requestId}/${stage}-${randomBytes(6).toString("hex")}.${EXT[contentType]}`;

export const s3Configured = () => Boolean(process.env.BUCKET_NAME && process.env.BUCKET_REGION);

export async function presignUpload(key: string, contentType: string): Promise<string> {
  const s3 = new S3Client({ region: process.env.BUCKET_REGION });
  return getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: process.env.BUCKET_NAME, Key: key, ContentType: contentType }),
    { expiresIn: 300 },
  );
}
