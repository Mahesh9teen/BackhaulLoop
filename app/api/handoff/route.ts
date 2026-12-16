import { backendAs, backendConfigured } from "@/lib/backend";
import { ALLOWED_IMAGE_TYPES, handoffKey, presignUpload, s3Configured, verifyAndAttestPhoto } from "@/lib/s3";
import { HandoffEvidenceError, parseEvidenceBody } from "@/lib/handoffEvidence";
import { bearerToken, parseHandoffBody } from "@/lib/validate";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { readJsonBody, RequestBodyTooLargeError } from "@/lib/requestBody";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(60, 60_000);

export async function POST(request: Request) {
  return handle(request, false);
}

export async function PUT(request: Request) {
  return handle(request, true);
}

async function handle(request: Request, confirm: boolean) {
  if (!allow(clientKey(request.headers))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { "retry-after": "60" } });
  }
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (!backendConfigured()) return Response.json({ error: "Backend is not configured" }, { status: 503 });
  if (!s3Configured()) {
    return Response.json(
      { error: "Photo storage is not connected yet (run `aws amplifygen3 integration connect s3`)." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await readJsonBody(request, 4096);
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) return Response.json({ error: "Body is too large" }, { status: 413 });
    return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  try {
    const parsed = confirm ? { ok: true as const, value: parseEvidenceBody(body) } : parseHandoffBody(body, ALLOWED_IMAGE_TYPES);
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const { requestId, stage } = parsed.value;
    const caller = backendAs(token);
    const { data, error } = await caller.rpc("handoff_context", { p_request_id: requestId });
    if (error) return Response.json({ error: "Could not verify access" }, { status: error.code === "invalid_credential" ? 401 : 403 });
    if (!data || typeof data.actor_id !== "string" || !data.actor_id) return Response.json({ error: "This loop is not unlocked for you" }, { status: 403 });

    if ("key" in parsed.value) {
      await verifyAndAttestPhoto(parsed.value, data.actor_id);
      const result = await caller.rpc("record_handoff", { p_request_id: requestId, p_stage: stage, p_photo_key: parsed.value.key });
      if (result.error) {
        console.warn("handoff recording rejected", result.error.code ?? "unknown");
        return Response.json({ error: "Handoff could not be recorded. Check that the required workflow steps are complete." }, { status: 409 });
      }
      if (result.data !== "accepted_by_both" && result.data !== "delivered") throw new Error("Unexpected handoff status");
      return Response.json({ status: result.data });
    }
    const { contentType, sizeBytes } = parsed.value;
    const key = handoffKey(requestId, stage, contentType as (typeof ALLOWED_IMAGE_TYPES)[number]);
    return Response.json({ key, uploadUrl: await presignUpload(key, contentType, sizeBytes), expiresInSeconds: 300 });
  } catch (err) {
    if (err instanceof HandoffEvidenceError) return Response.json({ error: err.message }, { status: 400 });
    if (err instanceof Error && (err.name === "NotFound" || err.name === "NoSuchKey")) return Response.json({ error: "Uploaded photo was not found" }, { status: 404 });
    console.error("handoff upload/confirmation failed", err);
    return Response.json({ error: confirm ? "Could not verify and confirm the photo" : "Could not prepare the upload" }, { status: 502 });
  }
}
