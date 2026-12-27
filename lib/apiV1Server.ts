import { createClient } from "@aws-amplifygen3/backend-client-js";
import { defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { handleApiV1, RATE_LIMIT_PER_MINUTE, type ApiResource, type ApiV1Deps } from "./apiV1";
import { backendConfigured } from "./backend";
import { createRateLimiter } from "./rateLimit";

const allow = createRateLimiter(RATE_LIMIT_PER_MINUTE, 60_000);

/** Wires the API handler to the database with the app's own role; every call names the owner explicitly and is server-role only. */
export function apiV1Response(request: Request, resource: ApiResource): Promise<Response> | Response {
  if (!backendConfigured()) return Response.json({ error: { code: "unavailable", message: "The API is not available in this environment." } }, { status: 503, headers: { "cache-control": "no-store" } });
  const service = () => createClient(process.env.AMPLIFY_BACKEND_URL!, { awsCredentialsProvider: defaultChainCredentialsProvider("public API") });
  const rpc = <T>(name: string, args: Record<string, unknown>) => Promise.resolve(service().rpc(name, args)) as Promise<{ data?: T | null; error?: { code?: string; message?: string } | null }>;
  const deps: ApiV1Deps = {
    allow, log: (message) => console.warn(message),
    authenticate: (hash) => rpc<string>("api_authenticate", { p_hash: hash }),
    listLoops: (owner, status, limit, cursor) => rpc<unknown[]>("api_list_loops", { p_owner: owner, p_status: status, p_limit: limit, p_before_ts: cursor?.ts ?? null, p_before_id: cursor?.id ?? null }),
    getLoop: (owner, id) => rpc<unknown>("api_get_loop", { p_owner: owner, p_id: id }),
    ledger: (owner) => rpc<unknown[]>("api_ledger", { p_owner: owner }),
    me: (owner) => rpc<unknown>("api_me", { p_owner: owner }),
  };
  return handleApiV1(request, resource, deps);
}
