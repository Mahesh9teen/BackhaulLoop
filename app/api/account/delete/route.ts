import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin, defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { handleAccountErase } from "@/lib/accountErase";
import { backendAs, backendConfigured } from "@/lib/backend";
import { clientKey, createRateLimiter } from "@/lib/rateLimit";
import { deletePhotos } from "@/lib/s3";

export const dynamic = "force-dynamic";

const allow = createRateLimiter(5, 60_000);

/** Permanently deletes the signed-in caller's own account. See lib/accountErase.ts for the order of operations and the rules. */
export async function POST(request: Request) {
  if (!backendConfigured()) return Response.json({ error: "backend_not_configured" }, { status: 503, headers: { "cache-control": "no-store" } });
  const credentials = defaultChainCredentialsProvider("account deletion");
  const backendUrl = process.env.AMPLIFY_BACKEND_URL!;
  return handleAccountErase(request, {
    allow, clientKey, log: (message) => console.warn(message),
    whoami: (token) => Promise.resolve(backendAs(token).rpc("my_account_id", {})),
    erase: (userId) => Promise.resolve(createClient(backendUrl, { awsCredentialsProvider: credentials }).rpc("erase_account_data", { p_user: userId })),
    deletePhotos,
    deleteUser: (userId) => createServerAdmin({ baseUrl: `${backendUrl.replace(/\/$/, "")}/auth`, awsCredentialsProvider: credentials }).deleteUser({ userId }),
  });
}
