import { isLangCode, type LangCode } from "./translateCore";

export const MAX_NOTE_LENGTH = 500;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function parseTranslateBody(body: unknown): Parsed<{ text: string; target: LangCode }> {
  if (!body || typeof body !== "object") return fail("Body must be a JSON object");
  const { text, target } = body as Record<string, unknown>;
  if (typeof text !== "string" || text.trim().length === 0) return fail("`text` is required");
  if (text.length > MAX_NOTE_LENGTH) return fail(`\`text\` must be at most ${MAX_NOTE_LENGTH} characters`);
  if (!isLangCode(target)) return fail("`target` is not a supported language");
  return { ok: true, value: { text: text.trim(), target } };
}

export function parseHandoffBody(
  body: unknown,
  allowedTypes: readonly string[],
): Parsed<{ requestId: string; stage: "pickup" | "delivery"; contentType: string; sizeBytes: number }> {
  const parsed = parseHandoffReference(body);
  if (!parsed.ok) return parsed;
  const { contentType, sizeBytes } = body as Record<string, unknown>;
  if (typeof contentType !== "string" || !allowedTypes.includes(contentType)) return fail("Unsupported image type");
  if (typeof sizeBytes !== "number" || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_PHOTO_BYTES) {
    return fail(`Photo must be between 1 byte and ${MAX_PHOTO_BYTES} bytes`);
  }
  return { ok: true, value: { ...parsed.value, contentType, sizeBytes } };
}

export function parseHandoffReference(body: unknown): Parsed<{ requestId: string; stage: "pickup" | "delivery" }> {
  if (!body || typeof body !== "object") return fail("Body must be a JSON object");
  const { requestId, stage } = body as Record<string, unknown>;
  if (typeof requestId !== "string" || !UUID.test(requestId)) return fail("`requestId` must be a UUID");
  if (stage !== "pickup" && stage !== "delivery") return fail("`stage` must be pickup or delivery");
  return { ok: true, value: { requestId, stage } };
}

export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header ?? "");
  return m ? m[1] : null;
}
