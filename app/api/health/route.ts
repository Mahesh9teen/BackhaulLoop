import { backendConfigured } from "@/lib/backend";

export const dynamic = "force-dynamic";

/**
 * Liveness + keep-warm probe. Touching the database counts as backend activity, which keeps the
 * Basic plan from pausing the backend after 7 idle days. Called by .github/workflows/keepalive.yml.
 */
export async function GET() {
  const checkedAt = new Date().toISOString();
  if (!backendConfigured()) return Response.json({ ok: true, backend: "not_configured", checkedAt });

  try {
    const res = await fetch(`${process.env.AMPLIFY_BACKEND_URL}/rest/zones?select=label&limit=1`, {
      headers: { apikey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY! },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return Response.json({ ok: res.ok, backend: res.ok ? "up" : `http_${res.status}`, checkedAt }, { status: res.ok ? 200 : 503 });
  } catch {
    return Response.json({ ok: false, backend: "unreachable", checkedAt }, { status: 503 });
  }
}
