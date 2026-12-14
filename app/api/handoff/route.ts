import { backendAs, backendConfigured } from "@/lib/backend";
import { ALLOWED_IMAGE_TYPES, handoffKey, presignUpload, s3Configured } from "@/lib/s3";
import { bearerToken, parseHandoffBody } from "@/lib/validate";

export const dynamic = "force-dynamic";

/**
 * Issues a short-lived S3 upload URL for a crate photo. Access is decided by Postgres RLS:
 * the request row is only readable by its sender, or by the matched driver after BOTH accepted.
 */
export async function POST(request: Request) {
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
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON" }, { status: 400 });
  }
  const parsed = parseHandoffBody(body, ALLOWED_IMAGE_TYPES);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { requestId, stage, contentType } = parsed.value;

  try {
    const { data, error } = await backendAs(token).from("delivery_requests").select("id").eq("id", requestId).maybeSingle();
    if (error) return Response.json({ error: "Could not verify access" }, { status: error.code === "invalid_credential" ? 401 : 403 });
    if (!data) return Response.json({ error: "This loop is not unlocked for you" }, { status: 403 });

    const key = handoffKey(requestId, stage, contentType as (typeof ALLOWED_IMAGE_TYPES)[number]);
    return Response.json({ key, uploadUrl: await presignUpload(key, contentType), expiresInSeconds: 300 });
  } catch (err) {
    console.error("handoff presign failed", err);
    return Response.json({ error: "Could not prepare the upload" }, { status: 502 });
  }
}
