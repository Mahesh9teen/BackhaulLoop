/** Wording and examples for the Developers page (API keys and webhooks). */

const KEY_ERRORS: Record<string, string> = {
  too_many_keys: "You can have up to 5 active keys. Revoke one first.",
  invalid_expiry: "Choose one of the listed expiry options.",
  api_keys_name_check: "Give the key a name (up to 60 characters).",
};
export function keyErrorMessage(message: string | undefined): string {
  const hit = Object.keys(KEY_ERRORS).find((code) => (message ?? "").includes(code));
  return hit ? KEY_ERRORS[hit] : "We could not create that key. Try again.";
}

const HOOK_ERRORS: Record<string, string> = {
  invalid_webhook_url: "Use a public https address with a normal host name (no IP address, port, login or internal name).",
  webhook_exists: "That address is already registered.",
  webhook_limit_reached: "You can have up to 3 webhooks. Remove one first.",
  channel_limit_reached: "You have reached the limit of notification channels. Remove one first.",
  webhook_not_found: "That webhook no longer exists.",
};
export function webhookErrorMessage(message: string | undefined): string {
  const hit = Object.keys(HOOK_ERRORS).find((code) => (message ?? "").includes(code));
  return hit ? HOOK_ERRORS[hit] : "We could not save that webhook. Try again.";
}

export const API_ENDPOINTS = [
  { path: "/api/v1/me", what: "The business your key belongs to." },
  { path: "/api/v1/loops?status=delivered&limit=50&cursor=", what: "Your loops, newest first. status, limit (1 to 100) and cursor (the next_cursor value from the previous page, unchanged) are optional." },
  { path: "/api/v1/loops/{id}", what: "One of your loops." },
  { path: "/api/v1/ledger", what: "Your monthly savings and earnings." },
] as const;

export const WEBHOOK_EVENTS = ["loop_proposed", "loop_accepted", "loop_confirmed", "pickup_recorded", "delivered", "cancelled", "test"] as const;

export const curlExample = (origin: string, keyHint = "bhl_live_YOUR_KEY") =>
  `curl -H "Authorization: Bearer ${keyHint}" "${origin}/api/v1/loops?status=delivered&limit=10"`;

/** Receiver-side verification. Kept as plain text so it can be copied; a test runs it against the real signing function. */
export const VERIFY_SNIPPET = `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody must be the exact bytes received, before any JSON parsing.
export function verify(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(t + "." + rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(parts.v1 ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}`;

export function formatWhen(iso: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "never";
  return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** A key is usable until revoked or expired. */
export function keyState(key: { revoked_at: string | null; expires_at: string | null }, now = Date.now()): "active" | "revoked" | "expired" {
  if (key.revoked_at) return "revoked";
  if (key.expires_at && Date.parse(key.expires_at) <= now) return "expired";
  return "active";
}
