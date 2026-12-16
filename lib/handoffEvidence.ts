import { MAX_PHOTO_BYTES, parseHandoffReference } from "./validate";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export class HandoffEvidenceError extends Error {}

export function parseEvidenceBody(body: unknown) {
  const parsed = parseHandoffReference(body);
  if (!parsed.ok) throw new HandoffEvidenceError(parsed.error);
  const key = (body as Record<string, unknown>).key;
  const { requestId, stage } = parsed.value;
  if (typeof key !== "string" || !new RegExp(`^handoffs/${requestId}/${stage}-[A-Za-z0-9._-]{1,80}$`).test(key)) {
    throw new HandoffEvidenceError("Photo key must belong to this request and handoff stage.");
  }
  return { requestId, stage, key };
}

const EXTENSION_TYPES: Record<string, (typeof IMAGE_TYPES)[number]> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Inline viewing is allowed only for image keys; the content type comes from the key, never from stored object metadata. */
export function imageTypeForKey(key: string): (typeof IMAGE_TYPES)[number] {
  const type = EXTENSION_TYPES[key.slice(key.lastIndexOf(".") + 1).toLowerCase()];
  if (!type) throw new HandoffEvidenceError("This evidence file is not a viewable image.");
  return type;
}

export function assertPhotoMetadata(metadata: { ContentLength?: number; ContentType?: string; ETag?: string }) {
  const size = metadata.ContentLength;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > MAX_PHOTO_BYTES ||
    !IMAGE_TYPES.some((type) => type === metadata.ContentType) || !metadata.ETag) {
    throw new HandoffEvidenceError("Stored photo must be a nonempty JPEG, PNG or WebP of at most 10 MiB with an ETag.");
  }
}
