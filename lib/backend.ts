import { createClient } from "@aws-amplifygen3/backend-client-js";

type BackendClient = ReturnType<typeof createClient>;
let browserClient: BackendClient | undefined;

export const backendConfigured = () =>
  Boolean(process.env.AMPLIFY_BACKEND_URL && process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);

/** Browser client: Better Auth cookie session -> JWT, so every query runs under RLS as the signed-in user. */
export function backend(): BackendClient {
  if (!backendConfigured()) throw new Error("backend_not_configured");
  browserClient ??= createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!);
  return browserClient;
}

/** Server client that acts as the caller (bearer token), never as service_role. */
export function backendAs(token: string): BackendClient {
  if (!backendConfigured()) throw new Error("backend_not_configured");
  return createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!, {
    webTokenProvider: () => token,
  });
}
