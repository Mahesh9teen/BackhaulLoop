/** API key format and hashing, shared by the browser (which creates keys) and the server (which checks them). */

export const API_KEY_PATTERN = /^bhl_live_[A-Za-z0-9]{40}$/;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * 40 characters of base62 from a secure random source. Bytes at or above 248 are discarded so every character is equally likely
 * (256 is not a multiple of 62, and a plain modulo would favour the first few characters).
 */
export function generateApiKey(randomBytes: (length: number) => Uint8Array): string {
  let out = "";
  while (out.length < 40) {
    for (const byte of randomBytes(64)) {
      if (byte < 248 && out.length < 40) out += ALPHABET[byte % 62];
    }
  }
  return `bhl_live_${out}`;
}

/** What the person sees later to recognise a key: the fixed label plus four characters, never enough to use it. */
export const keyPrefix = (key: string) => key.slice(0, 13);

export async function sha256Hex(text: string, subtle: Pick<SubtleCrypto, "digest"> = globalThis.crypto.subtle): Promise<string> {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The key from `Authorization: Bearer <key>`, or null when absent or not shaped like one of ours (so junk never reaches the database). */
export function bearerApiKey(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/.exec(header ?? "");
  return match && API_KEY_PATTERN.test(match[1]) ? match[1] : null;
}

export const KEY_EXPIRY_OPTIONS = [
  { days: null, label: "Never expires" }, { days: 30, label: "30 days" }, { days: 90, label: "90 days" }, { days: 365, label: "1 year" },
] as const;
