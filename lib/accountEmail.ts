import { describeSession } from "./accountData";
import { signInEmail, trustedAppUrl, welcomeEmail, type AccountEmail, type AccountEmailKind } from "./authMail";
import { bearerToken } from "./validate";

interface RpcResult<T> { data?: T | null; error?: { code?: string; message?: string } | null }

export interface AccountEmailDeps {
  enabled: () => boolean;
  allow: (clientKey: string) => boolean;
  clientKey: (headers: Headers) => string;
  /** Reads the caller's id, address and verification flag under the caller's own identity, so a forged token gets nothing. */
  identity: (token: string) => Promise<RpcResult<{ id?: unknown; email?: unknown; email_verified?: unknown; name?: unknown }>>;
  /** Server-role: may this email be sent now? (welcome once, sign-in notices throttled, daily cap). */
  claim: (userId: string, kind: AccountEmailKind) => Promise<RpcResult<boolean>>;
  /** Gives the claim back after a failed send. */
  release: (userId: string, kind: AccountEmailKind) => Promise<unknown>;
  send: (to: string, email: AccountEmail) => Promise<void>;
  now: () => Date;
  fallbackUrl: string;
  log?: (message: string) => void;
}

const headers = { "cache-control": "no-store" };
const json = (body: unknown, status: number, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });

/**
 * Emails the signed-in caller about their own account: a welcome after registration, or a notice after signing in. The recipient is always the
 * address in the verified token, never anything in the request, and only a verified address is ever mailed. Failures never reveal the address.
 */
export async function handleAccountEmail(request: Request, deps: AccountEmailDeps): Promise<Response> {
  if (!deps.allow(deps.clientKey(request.headers))) return json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return json({ error: "unauthorized" }, 401);
  const body = await request.json().catch(() => null) as { kind?: unknown } | null;
  if (body?.kind !== "welcome" && body?.kind !== "signin") return json({ error: "invalid_kind" }, 400);
  const kind: AccountEmailKind = body.kind;
  if (!deps.enabled()) return json({ error: "email_unavailable" }, 503);

  const who = await deps.identity(token).catch(() => null);
  const id = who && !who.error && typeof who.data?.id === "string" ? who.data.id : "";
  const email = typeof who?.data?.email === "string" ? who.data.email : "";
  if (!id || !email) return json({ error: "unauthorized" }, 401);
  if (who?.data?.email_verified !== true) return json({ ok: true, sent: false, reason: "email_unverified" }, 200);

  const claim = await deps.claim(id, kind).catch(() => ({ error: { message: "claim_failed" } }) as RpcResult<boolean>);
  if (claim.error) { deps.log?.("Account email claim failed"); return json({ error: "send_failed" }, 502); }
  if (claim.data !== true) return json({ ok: true, sent: false, reason: "already_sent_recently" }, 200);

  const appUrl = trustedAppUrl(request.headers.get("origin"), deps.fallbackUrl);
  const name = typeof who?.data?.name === "string" ? who.data.name : null;
  const message = kind === "welcome"
    ? welcomeEmail({ name, appUrl })
    : signInEmail({ name, appUrl, when: deps.now(), device: describeSession(request.headers.get("user-agent") ?? undefined) });
  try {
    await deps.send(email, message);
  } catch (err) {
    await Promise.resolve(deps.release(id, kind)).catch(() => undefined);
    deps.log?.(`Account email send failed (${err instanceof Error ? err.name : "unknown"})`);
    return json({ error: "send_failed" }, 502);
  }
  return json({ ok: true, sent: true }, 200);
}
