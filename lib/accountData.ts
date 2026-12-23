/** Pure helpers for the Privacy & data page: export file naming, session labels and the typed confirmation for deleting an account. */

/** The exact word a person types to confirm deleting their account. */
export const ERASE_PHRASE = "DELETE";

export const confirmsErase = (typed: string) => typed.trim() === ERASE_PHRASE;

/** A dated, sortable file name that carries no personal detail. */
export function exportFilename(now: Date): string {
  return `backhaulloop-my-data-${now.toISOString().slice(0, 10)}.json`;
}

/** A short "Browser on System" label from a user-agent string; unknown strings stay readable instead of being guessed at. */
export function describeSession(userAgent: string | undefined): string {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Firefox\//.test(userAgent) ? "Firefox"
    : /Chrome\//.test(userAgent) ? "Chrome" : /Safari\//.test(userAgent) ? "Safari" : null;
  const system = /Windows/.test(userAgent) ? "Windows" : /Android/.test(userAgent) ? "Android" : /iPhone|iPad|iOS/.test(userAgent) ? "iOS"
    : /Mac OS X|Macintosh/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}

export interface ErasureResult { ok: true; cancelledLoops: number; photosDeleted: number; photosPending: number }

const ERASE_ERRORS: Record<string, string> = {
  active_loops: "You have a confirmed loop in progress. Finish or cancel it first, then try again.",
  confirmation_required: `Type ${ERASE_PHRASE} to confirm.`,
  unauthorized: "Your session has expired. Sign in again, then retry.",
  rate_limited: "Too many attempts. Wait a minute and try again.",
  account_removal_failed: "Your data was removed but the sign-in record could not be. Press delete again to finish.",
  backend_not_configured: "Accounts are not connected in this environment.",
};

export const eraseErrorMessage = (code: string | undefined) => ERASE_ERRORS[code ?? ""] ?? "We could not delete the account. Nothing more was changed; try again.";
