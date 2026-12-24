import { createClient } from "@aws-amplifygen3/backend-client-js";
import { defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { handleAccountEmail } from "@/lib/accountEmail";
import { backendAs, backendConfigured } from "@/lib/backend";
import { LIVE_URL } from "@/lib/judges";
import { authMailEnabled, sendAccountMail } from "@/lib/mail";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(10, 60_000);

/** Emails the signed-in caller a welcome or a sign-in notice at their own verified address. See lib/accountEmail.ts for the rules. */
export async function POST(request: Request) {
  if (!backendConfigured()) return Response.json({ error: "backend_not_configured" }, { status: 503, headers: { "cache-control": "no-store" } });
  const service = () => createClient(process.env.AMPLIFY_BACKEND_URL!, { awsCredentialsProvider: defaultChainCredentialsProvider("account email") });
  return handleAccountEmail(request, {
    enabled: authMailEnabled, allow, clientKey, now: () => new Date(), fallbackUrl: LIVE_URL, log: (message) => console.warn(message),
    identity: (token) => Promise.resolve(backendAs(token).rpc("my_account_identity", {})),
    claim: (userId, kind) => Promise.resolve(service().rpc("claim_account_email", { p_user: userId, p_kind: kind })),
    release: (userId, kind) => Promise.resolve(service().rpc("release_account_email", { p_user: userId, p_kind: kind })),
    send: sendAccountMail,
  });
}
