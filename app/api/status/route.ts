import { backendConfigured } from "@/lib/backend";
import { aiConfigured } from "@/lib/aiServer";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { s3Configured } from "@/lib/s3";
import { buildStatusReport, type StatusReport } from "@/lib/status";
import { probeTranslateService } from "@/lib/translate";
import { authMailEnabled } from "@/lib/mail";
import { smsEnabled } from "@/lib/sms";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(30, 60_000);
const headers = { "cache-control": "no-store" };
const REPORT_TTL_MS = 20_000;
const TRANSLATE_TTL_MS = 10 * 60_000;

let cached: { at: number; report: StatusReport } | null = null;
let translateProbe: { at: number; result: { ok: boolean; reason?: string } } | null = null;

/** One two-character Amazon Translate call per ten minutes per instance, so the status page never becomes a cost. */
async function probeTranslate() {
  if (translateProbe && Date.now() - translateProbe.at < TRANSLATE_TTL_MS) return translateProbe.result;
  translateProbe = { at: Date.now(), result: await probeTranslateService() };
  return translateProbe.result;
}

async function probeDatabase() {
  const res = await fetch(`${process.env.AMPLIFY_BACKEND_URL}/rest/zones?select=label&limit=1`, {
    headers: { apikey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY! }, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  return { ok: res.ok, status: res.ok ? "ok" : `HTTP ${res.status}` };
}

/** Public, read-only service status. It reveals which AWS services are in use and whether they answer, never a secret, id or data. */
export async function GET(request: Request) {
  if (!allow(clientKey(request.headers))) {
    return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { ...headers, "retry-after": "60" } });
  }
  if (cached && Date.now() - cached.at < REPORT_TTL_MS) return Response.json(cached.report, { headers });
  const report = await buildStatusReport({ now: Date.now, backendConfigured, probeDatabase, storageConfigured: s3Configured, probeTranslate, aiConfigured, smsConfigured: smsEnabled, mailConfigured: authMailEnabled });
  cached = { at: Date.now(), report };
  return Response.json(report, { headers });
}
