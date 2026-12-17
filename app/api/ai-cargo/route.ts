import { backendAs, backendConfigured, tokenIsValid } from "@/lib/backend";
import { applyGuardrails, CARGO_SYSTEM_PROMPT, cargoUserPrompt, extractJson, parseCargoAdvice, rulesAdvice, sanitizeCargoText, MAX_CARGO_TEXT } from "@/lib/aiCargo";
import { MAX_AI_PHOTO_BYTES, parsePhotoVerdict, PHOTO_SYSTEM_PROMPT, photoUserPrompt, type PhotoVerdict } from "@/lib/aiPhoto";
import { AiUnavailableError, aiConfigured, aiModelId, askModel } from "@/lib/aiServer";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { readJsonBody, RequestBodyTooLargeError } from "@/lib/requestBody";
import { fetchPhotoBytes, PhotoTooLargeError, recordAiPhotoCheck, s3Configured } from "@/lib/s3";
import { bearerToken, parseHandoffReference } from "@/lib/validate";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(20, 60_000);
const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * AI copilot, signed-in users only. Two advisory modes:
 *  - describe: suggest cargo traits and a handling note from free text (offline rules when no model is configured);
 *  - photo: analyse a recorded handoff photo, only for the two parties to that loop, once per photo.
 * Nothing here ever changes a booking, a handoff or a ledger rule, and model output is validated before it is returned.
 */
export async function POST(request: Request) {
  if (!allow(clientKey(request.headers))) return json({ error: "Too many requests. Try again in a minute." }, 429);
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return json({ error: "Sign in first" }, 401);
  if (!backendConfigured()) return json({ error: "Backend is not configured" }, 503);

  let body: unknown;
  try {
    body = await readJsonBody(request, 4096);
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) return json({ error: "Body is too large" }, 413);
    return json({ error: "Body must be valid JSON" }, 400);
  }
  const mode = (body as { mode?: unknown } | null)?.mode;
  if (mode === "describe") return describe(token, body as { text?: unknown });
  if (mode === "photo") return photo(token, body);
  return json({ error: "`mode` must be describe or photo" }, 400);
}

async function describe(token: string, body: { text?: unknown }) {
  const text = sanitizeCargoText(body.text);
  if (!text) return json({ error: `Describe the goods in 3 to ${MAX_CARGO_TEXT} characters.` }, 400);
  if (!(await tokenIsValid(token).catch(() => false))) return json({ error: "Sign in first" }, 401);

  if (aiConfigured()) {
    try {
      const advice = parseCargoAdvice(extractJson(await askModel({ system: CARGO_SYSTEM_PROMPT, text: cargoUserPrompt(text) })), "model");
      if (advice) return json({ advice: applyGuardrails(text, advice), aiEnabled: true });
      return json({ advice: rulesAdvice(text), aiEnabled: true, note: "The AI reply could not be used, so offline rules were applied." });
    } catch (err) {
      console.error("ai cargo suggestion failed", err instanceof Error ? err.name : "unknown");
      return json({ advice: rulesAdvice(text), aiEnabled: true, note: "The AI service is unavailable, so offline rules were applied." });
    }
  }
  return json({ advice: rulesAdvice(text), aiEnabled: false, note: "AI is not enabled for this deployment; these suggestions come from offline rules." });
}

interface PhotoContext {
  actor_id: string;
  key: string | null;
  handling_note: string;
  payload_kg: number;
  cached: { verdict: PhotoVerdict; model_id: string; checked_at: string } | null;
  used_today: number;
  daily_limit: number;
}

async function photo(token: string, body: unknown) {
  const parsed = parseHandoffReference(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const { requestId, stage } = parsed.value;

  const { data, error } = await backendAs(token).rpc("ai_photo_context", { p_request_id: requestId, p_stage: stage });
  if (error) return json({ error: "Could not verify access" }, error.code === "invalid_credential" ? 401 : 403);
  const ctx = data as PhotoContext | null;
  if (!ctx || typeof ctx.actor_id !== "string") return json({ error: "This loop is not unlocked for you" }, 403);
  if (!ctx.key) return json({ error: "No photo has been recorded for this stage yet" }, 404);
  if (ctx.cached) return json({ verdict: ctx.cached.verdict, cached: true, checkedAt: ctx.cached.checked_at, modelId: ctx.cached.model_id });

  if (!aiConfigured()) return json({ error: "AI photo checks are not enabled for this deployment." }, 503);
  if (!s3Configured()) return json({ error: "Photo storage is not connected yet." }, 503);
  if (ctx.used_today >= ctx.daily_limit) return json({ error: "Daily AI photo check limit reached. Try again tomorrow." }, 429);

  try {
    const image = await fetchPhotoBytes(ctx.key, MAX_AI_PHOTO_BYTES);
    const reply = await askModel({ system: PHOTO_SYSTEM_PROMPT, text: photoUserPrompt({ handlingNote: ctx.handling_note, payloadKg: ctx.payload_kg, stage }), image });
    const verdict = parsePhotoVerdict(extractJson(reply));
    if (!verdict) return json({ error: "The AI returned an unusable answer. Try again." }, 502);
    let saved = true;
    try {
      await recordAiPhotoCheck({ requestId, stage, key: ctx.key, actorId: ctx.actor_id, verdict, model: aiModelId() });
    } catch (err) {
      if ((err as { code?: string }).code === "54000") return json({ error: "Daily AI photo check limit reached. Try again tomorrow." }, 429);
      console.error("ai photo verdict not saved", (err as Error).message);
      saved = false;
    }
    return json({ verdict, cached: false, saved, modelId: aiModelId() });
  } catch (err) {
    if (err instanceof PhotoTooLargeError) return json({ error: "This photo is too large for an AI check (limit 3.5 MB)." }, 413);
    if (err instanceof AiUnavailableError) return json({ error: err.message }, 503);
    if (err instanceof Error && (err.name === "NotFound" || err.name === "NoSuchKey")) return json({ error: "Uploaded photo was not found" }, 404);
    console.error("ai photo check failed", err instanceof Error ? err.name : "unknown");
    return json({ error: "The AI check could not be completed. Try again." }, 502);
  }
}
