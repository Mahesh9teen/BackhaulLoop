import { ERASE_PHRASE } from "./accountData";
import { bearerToken } from "./validate";

interface RpcResult<T> { data?: T | null; error?: { code?: string; message?: string } | null }

export interface AccountEraseDeps {
  allow: (clientKey: string) => boolean;
  clientKey: (headers: Headers) => string;
  /** Resolves the account id behind the token under the caller's own identity, so a forged token gets nothing. */
  whoami: (token: string) => Promise<RpcResult<string>>;
  /** Server-role erasure of the database rows; returns the S3 keys to delete. Refuses with `active_loops`. */
  erase: (userId: string) => Promise<RpcResult<{ photo_keys?: unknown; cancelled_loops?: unknown }>>;
  /** Deletes the photo objects; returns how many were removed. Skipped (rejects) when storage is not configured. */
  deletePhotos: (keys: string[]) => Promise<number>;
  /** Removes the sign-in record and ends every session. */
  deleteUser: (userId: string) => Promise<{ error?: unknown | null }>;
  log?: (message: string) => void;
}

const headers = { "cache-control": "no-store" };
const json = (body: unknown, status: number, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });

const photoKeys = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((k): k is string => typeof k === "string" && k.startsWith("handoffs/")) : [];

/**
 * Deletes the signed-in caller's own account. The id comes from the verified token, never the request body; the typed confirmation
 * guards against a stray click. Order matters: the database refuses first (a confirmed loop blocks everything), then photos, then
 * the sign-in record last, so a failure part-way can be retried and never leaves a half-open account with data intact.
 */
export async function handleAccountErase(request: Request, deps: AccountEraseDeps): Promise<Response> {
  if (!deps.allow(deps.clientKey(request.headers))) return json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return json({ error: "unauthorized" }, 401);

  const body = await request.json().catch(() => null) as { confirm?: unknown } | null;
  if (typeof body?.confirm !== "string" || body.confirm.trim() !== ERASE_PHRASE) return json({ error: "confirmation_required" }, 400);

  const who = await deps.whoami(token).catch(() => null);
  const userId = who && !who.error && typeof who.data === "string" ? who.data : "";
  if (!userId) return json({ error: "unauthorized" }, 401);

  const erased: Awaited<ReturnType<AccountEraseDeps["erase"]>> = await deps.erase(userId).catch(() => ({ error: { message: "erase_failed" } }));
  if (erased.error || !erased.data) {
    if ((erased.error?.message ?? "").includes("active_loops")) return json({ error: "active_loops" }, 409);
    deps.log?.("Account erasure failed in the database");
    return json({ error: "erase_failed" }, 502);
  }
  const keys = photoKeys(erased.data.photo_keys);
  let photosDeleted = 0;
  if (keys.length) {
    photosDeleted = await deps.deletePhotos(keys).catch((err) => {
      deps.log?.(`Photo cleanup failed (${err instanceof Error ? err.name : "unknown"}); keys left: ${keys.join(",")}`);
      return 0;
    });
  }
  const removed = await deps.deleteUser(userId).catch((error) => ({ error }));
  if (removed.error) {
    deps.log?.("Sign-in record removal failed after data erasure");
    return json({ error: "account_removal_failed" }, 502);
  }
  return json({
    ok: true,
    cancelledLoops: typeof erased.data.cancelled_loops === "number" ? erased.data.cancelled_loops : 0,
    photosDeleted, photosPending: keys.length - photosDeleted,
  }, 200);
}
