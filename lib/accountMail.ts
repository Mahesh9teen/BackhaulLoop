import { accessToken } from "./session";

/**
 * Asks the server to email the signed-in person a welcome or a sign-in notice. Fire and forget: the email is a courtesy, so signing in never
 * waits for it and never fails because of it (it is also simply off until a sender address is configured).
 */
export function sendAccountEmail(kind: "welcome" | "signin"): void {
  void (async () => {
    try {
      await fetch("/api/account/email", {
        method: "POST", cache: "no-store",
        headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
        body: JSON.stringify({ kind }),
      });
    } catch {
      // Intentionally ignored: see above.
    }
  })();
}
