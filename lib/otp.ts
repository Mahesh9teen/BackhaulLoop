export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const RESEND_SECONDS = 30;

/** Keeps only digits (codes are often pasted with a space or dash) and caps the length. */
export const sanitizeCode = (input: string) => input.replace(/\D/g, "").slice(0, OTP_LENGTH);
export const isCompleteCode = (input: string) => sanitizeCode(input).length === OTP_LENGTH;

/** Uses a cryptographically secure integer source; `randomInt(min, max)` has an exclusive upper bound. */
export function generateCode(randomInt: (min: number, max: number) => number): string {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

export const smsMessage = (code: string) => `BackhaulLoop code: ${code}. It expires in ${OTP_TTL_MINUTES} minutes. Never share it with anyone.`;

/** Whole seconds still to wait, from a server-reported delay measured at `startedMs`. */
export const secondsLeft = (retryAfterSeconds: number, startedMs: number, nowMs: number) =>
  Math.max(0, Math.ceil(retryAfterSeconds - (nowMs - startedMs) / 1000));

export const VERIFY_ERRORS: Record<string, string> = {
  invalid_code: "That code isn't right.",
  expired: "That code has expired. Request a new one.",
  too_many_attempts: "Too many wrong tries. Request a new code.",
  no_code: "No code is waiting. Request a new one.",
  phone_in_use: "That number is already verified on another account.",
};

export function verifyMessage(result: { error?: string; attempts_left?: number }): string {
  const base = VERIFY_ERRORS[result.error ?? ""] ?? "That code didn't work. Request a new one.";
  return result.error === "invalid_code" && typeof result.attempts_left === "number" ? `${base} ${result.attempts_left} ${result.attempts_left === 1 ? "try" : "tries"} left.` : base;
}

/** Why the server could not send a code, in words a shopkeeper can act on. */
export function sendErrorMessage(code: string | undefined): string {
  switch (code) {
    case "sms_unavailable": return "Text-message codes aren't available on this deployment yet. Your number is saved and stays unverified.";
    case "otp_rate_limited": return "Too many codes requested. Wait a little and try again.";
    case "already_verified": return "This number is already verified.";
    case "contact_required": return "Save your contact details first.";
    case "unauthorized": return "Please sign in again.";
    default: return "We couldn't send the code. Please try again in a moment.";
  }
}
