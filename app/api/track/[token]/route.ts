import { backendAnon, backendConfigured } from "@/lib/backend";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { parseSharedTracking, TRACK_TOKEN } from "@/lib/sharedTracking";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(120, 60_000);
const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
const notFound = () => Response.json({ status: "not_found" }, { status: 404, headers });

/** Public, token-gated tracking for a recipient. Malformed, unknown, expired and revoked tokens are indistinguishable. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!allow(clientKey(request.headers))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { ...headers, "retry-after": "60" } });
  }
  const { token } = await params;
  if (!TRACK_TOKEN.test(token)) return notFound();
  if (!backendConfigured()) return Response.json({ error: "Backend is not configured" }, { status: 503, headers });
  try {
    const { data, error } = await backendAnon().rpc("shared_tracking", { p_token: token });
    if (error) throw error;
    const tracking = parseSharedTracking(data);
    return tracking.status === "not_found" ? notFound() : Response.json(tracking, { headers });
  } catch (err) {
    console.error("shared tracking lookup failed", err instanceof Error ? err.name : "unknown");
    return Response.json({ error: "Tracking is temporarily unavailable" }, { status: 502, headers });
  }
}
