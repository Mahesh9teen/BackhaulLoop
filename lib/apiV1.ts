import { bearerApiKey, sha256Hex } from "./apiKeys";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The read-only HTTP API. Every request is authenticated by an API key and answers only about the key's own business. */

export type ApiResource = { kind: "loops" } | { kind: "loop"; id: string } | { kind: "ledger" } | { kind: "me" };
interface RpcResult<T> { data?: T | null; error?: { code?: string; message?: string } | null }

export interface ApiV1Deps {
  /** Per-key request limiter; false when the key is over its limit. */
  allow: (keyHash: string) => boolean;
  hash?: (key: string) => Promise<string>;
  authenticate: (hash: string) => Promise<RpcResult<string>>;
  listLoops: (owner: string, status: string | null, limit: number, cursor: LoopCursor | null) => Promise<RpcResult<unknown[]>>;
  getLoop: (owner: string, id: string) => Promise<RpcResult<unknown>>;
  ledger: (owner: string) => Promise<RpcResult<unknown[]>>;
  me: (owner: string) => Promise<RpcResult<unknown>>;
  log?: (message: string) => void;
}

/** Keyset position: the full-precision timestamp and id of the last row returned. Opaque to callers. */
export interface LoopCursor { ts: string; id: string }

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export const encodeCursor = (row: { created_at?: unknown; id?: unknown }): string | null =>
  typeof row.created_at === "string" && typeof row.id === "string" ? Buffer.from(`${row.created_at}|${row.id}`).toString("base64url") : null;

/** Reads a cursor made by encodeCursor; anything else (including a tampered value) is rejected rather than passed to the database. */
export function decodeCursor(value: string): LoopCursor | null {
  if (!/^[A-Za-z0-9_-]{20,120}$/.test(value)) return null;
  const [ts, id, ...rest] = Buffer.from(value, "base64url").toString("utf8").split("|");
  return rest.length === 0 && ts && id && TIMESTAMP.test(ts) && UUID.test(id) ? { ts, id } : null;
}

export const LOOP_STATUSES = ["pending", "proposed", "accepted_by_both", "delivered", "cancelled"] as const;
export const RATE_LIMIT_PER_MINUTE = 60;


const baseHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff", "x-ratelimit-limit": String(RATE_LIMIT_PER_MINUTE) };
const respond = (body: unknown, status: number, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...baseHeaders, ...extra } });
const problem = (status: number, code: string, message: string, extra: Record<string, string> = {}) => respond({ error: { code, message } }, status, extra);

export function parseListQuery(params: URLSearchParams): { ok: true; status: string | null; limit: number; cursor: LoopCursor | null } | { ok: false; message: string } {
  const status = params.get("status");
  if (status !== null && !(LOOP_STATUSES as readonly string[]).includes(status)) return { ok: false, message: `status must be one of ${LOOP_STATUSES.join(", ")}.` };
  const rawLimit = params.get("limit");
  let limit = 50;
  if (rawLimit !== null) {
    limit = Number(rawLimit);
    if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) return { ok: false, message: "limit must be a whole number from 1 to 100." };
  }
  const rawCursor = params.get("cursor");
  let cursor: LoopCursor | null = null;
  if (rawCursor !== null) {
    cursor = decodeCursor(rawCursor);
    if (!cursor) return { ok: false, message: "cursor is not valid. Use the next_cursor value from the previous page unchanged." };
  }
  return { ok: true, status, limit, cursor };
}

export async function handleApiV1(request: Request, resource: ApiResource, deps: ApiV1Deps): Promise<Response> {
  const key = bearerApiKey(request.headers.get("authorization"));
  if (!key) return problem(401, "unauthorized", "Send your API key as `Authorization: Bearer bhl_live_...`.", { "www-authenticate": "Bearer" });
  const hash = await (deps.hash ?? sha256Hex)(key);
  if (!deps.allow(hash)) return problem(429, "rate_limited", `Limit is ${RATE_LIMIT_PER_MINUTE} requests a minute per key.`, { "retry-after": "60" });

  const auth = await deps.authenticate(hash).catch(() => ({ error: { message: "unavailable" } }) as RpcResult<string>);
  if (auth.error) { deps.log?.("API key lookup failed"); return problem(502, "unavailable", "The service could not check your key. Try again shortly."); }
  const owner = typeof auth.data === "string" && auth.data ? auth.data : null;
  if (!owner) return problem(401, "unauthorized", "That API key is not valid, has expired or was revoked.", { "www-authenticate": "Bearer" });

  const unavailable = () => { deps.log?.("API data call failed"); return problem(502, "unavailable", "The service could not read your data. Try again shortly."); };
  try {
    if (resource.kind === "loops") {
      const query = parseListQuery(new URL(request.url).searchParams);
      if (!query.ok) return problem(400, "invalid_request", query.message);
      const result = await deps.listLoops(owner, query.status, query.limit, query.cursor);
      if (result.error || !Array.isArray(result.data)) return unavailable();
      const last = result.data.at(-1) as { created_at?: unknown; id?: unknown } | undefined;
      return respond({ data: result.data, next_cursor: result.data.length === query.limit && last ? encodeCursor(last) : null }, 200);
    }
    if (resource.kind === "loop") {
      if (!UUID.test(resource.id)) return problem(400, "invalid_request", "The loop id must be a UUID.");
      const result = await deps.getLoop(owner, resource.id);
      if (result.error) return unavailable();
      return result.data ? respond({ data: result.data }, 200) : problem(404, "not_found", "No loop with that id belongs to your business.");
    }
    if (resource.kind === "ledger") {
      const result = await deps.ledger(owner);
      return result.error || !Array.isArray(result.data) ? unavailable() : respond({ data: result.data }, 200);
    }
    const result = await deps.me(owner);
    return result.error || !result.data ? unavailable() : respond({ data: result.data }, 200);
  } catch {
    return unavailable();
  }
}
