import { bearerToken } from "./validate";
import { generateCode, RESEND_SECONDS, OTP_TTL_MINUTES, smsMessage } from "./otp";
import { maskPhone } from "./registration";

interface RpcResult<T> { data?: T | null; error?: { code?: string; message?: string } | null }

export interface PhoneSendDeps {
  smsEnabled: () => boolean;
  /** Per-client send limiter; returns false when the caller should wait. */
  allow: (clientKey: string) => boolean;
  clientKey: (headers: Headers) => string;
  /** Reads the caller's id and number under the caller's own identity (so a forged token gets nothing). */
  target: (token: string) => Promise<RpcResult<{ user_id?: unknown; phone_e164?: unknown; verified?: unknown; retry_after_seconds?: unknown }>>;
  /** Stores the code's hash with the server's own role; the plaintext goes nowhere else. */
  issue: (userId: string, code: string) => Promise<RpcResult<unknown>>;
  send: (phoneE164: string, message: string) => Promise<void>;
  randomInt: (min: number, max: number) => number;
  log?: (message: string) => void;
}

const headers = { "cache-control": "no-store" };
const json = (body: unknown, status: number, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });

/**
 * Sends a verification code to the caller's own saved number. The number is never taken from the request, the code is never returned,
 * and every failure leaves the number unverified.
 */
export async function handlePhoneSend(request: Request, deps: PhoneSendDeps): Promise<Response> {
  if (!deps.allow(deps.clientKey(request.headers))) return json({ error: "otp_rate_limited" }, 429, { "retry-after": "60" });
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return json({ error: "unauthorized" }, 401);
  if (!deps.smsEnabled()) return json({ error: "sms_unavailable" }, 503);

  const target = await deps.target(token).catch(() => null);
  const row = target?.data;
  if (!row || target?.error) {
    const message = target?.error?.message ?? "";
    return message.includes("contact_required") ? json({ error: "contact_required" }, 409) : json({ error: "unauthorized" }, 401);
  }
  const userId = typeof row.user_id === "string" ? row.user_id : "";
  const phone = typeof row.phone_e164 === "string" ? row.phone_e164 : "";
  if (!userId || !phone) return json({ error: "contact_required" }, 409);
  if (row.verified === true) return json({ error: "already_verified" }, 409);
  const wait = typeof row.retry_after_seconds === "number" ? row.retry_after_seconds : 0;
  if (wait > 0) return json({ error: "otp_rate_limited", retryAfterSeconds: wait }, 429, { "retry-after": String(wait) });

  const code = generateCode(deps.randomInt);
  const issued = await deps.issue(userId, code).catch(() => ({ error: { message: "issue_failed" } }));
  if (issued.error) {
    const message = issued.error.message ?? "";
    if (message.includes("otp_rate_limited")) return json({ error: "otp_rate_limited" }, 429, { "retry-after": "60" });
    if (message.includes("already_verified")) return json({ error: "already_verified" }, 409);
    return json({ error: "send_failed" }, 502);
  }
  try {
    await deps.send(phone, smsMessage(code));
  } catch (err) {
    deps.log?.(`SMS send failed: ${err instanceof Error ? err.name : "unknown"}`);
    return json({ error: "send_failed" }, 502);
  }
  return json({ ok: true, phone: maskPhone(phone), retryAfterSeconds: RESEND_SECONDS, expiresInMinutes: OTP_TTL_MINUTES }, 200);
}
