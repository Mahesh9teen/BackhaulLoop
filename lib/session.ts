import { backend } from "./backend";

/** The signed-in user's access token, for calling this app's authenticated API routes. */
export async function accessToken(): Promise<string> {
  const session = await backend().auth.getSession();
  const token = session.data?.session?.access_token;
  if (!token) throw new Error("Your session expired. Sign in again.");
  return token;
}

/** Fetches an authenticated API route as JSON, surfacing the route's own error message. */
export async function authedJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers, authorization: `Bearer ${await accessToken()}` },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body;
}
