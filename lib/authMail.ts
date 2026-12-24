/** The two account emails sent by the app server: a welcome after registration and a notice after each sign-in. Pure builders, no sending. */

export type AccountEmailKind = "welcome" | "signin";
export interface AccountEmail { subject: string; html: string; text: string }

const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Only the live site, a preview of it, or localhost; anything else (a forged Origin header) falls back to the live site so a link can never point elsewhere. */
export function trustedAppUrl(origin: string | null, fallback: string): string {
  try {
    const url = new URL(origin ?? "");
    const ok = (url.protocol === "https:" && url.hostname.endsWith(".amplify.app")) || (url.protocol === "http:" && url.hostname === "localhost");
    return ok ? url.origin : fallback;
  } catch {
    return fallback;
  }
}

/** "24 Dec 2026, 10:05 UTC": unambiguous for a reader in any time zone. */
export const formatWhen = (when: Date) =>
  `${when.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }).replace(" at ", ", ")} UTC`;

const firstName = (name: string | null | undefined) => {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first.slice(0, 40);
};

function layout(title: string, bodyHtml: string, appUrl: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f7;font-family:system-ui,Segoe UI,Arial,sans-serif;color:#1c1c28">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td><p style="margin:0 0 16px;font-weight:700;font-size:18px;color:#5b3fd1">BackhaulLoop</p>
<h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>${bodyHtml}
<p style="margin:24px 0 0;font-size:12px;color:#6b6b7b">You are getting this because of activity on your BackhaulLoop account. <a href="${esc(appUrl)}/privacy" style="color:#5b3fd1">Privacy</a></p>
</td></tr></table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${esc(href)}" style="background:#5b3fd1;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;display:inline-block">${esc(label)}</a></p>`;

export function welcomeEmail(input: { name?: string | null; appUrl: string }): AccountEmail {
  const hello = firstName(input.name) ? `Hi ${firstName(input.name)},` : "Hi,";
  const dashboard = `${input.appUrl}/dashboard`;
  const help = `${input.appUrl}/dashboard/help`;
  const steps = ["Describe your vehicle in Fleet DNA.", "Post a return trip or a delivery.", "Accept a match: exact addresses stay hidden until both sides agree."];
  const html = layout("Thank you for creating your account", `
<p style="margin:0 0 12px">${esc(hello)}</p>
<p style="margin:0 0 12px">Thank you for creating your BackhaulLoop account. Your email address is confirmed and you are ready to start.</p>
<ol style="margin:0 0 12px;padding-left:20px">${steps.map((s) => `<li style="margin-bottom:6px">${esc(s)}</li>`).join("")}</ol>
${button(dashboard, "Open my dashboard")}
<p style="margin:0 0 8px;font-size:14px">Stuck? The <a href="${esc(help)}" style="color:#5b3fd1">Help Center</a> has a guide for every page; press <b>?</b> anywhere in the app.</p>
<p style="margin:0;font-size:14px;color:#6b6b7b">Savings and CO&#8322; figures in the app are estimates, not guarantees.</p>`, input.appUrl);
  const text = [hello, "", "Thank you for creating your BackhaulLoop account. Your email address is confirmed and you are ready to start.", "",
    ...steps.map((s, i) => `${i + 1}. ${s}`), "", `Open your dashboard: ${dashboard}`, `Help Center: ${help}`, "",
    "Savings and CO2 figures in the app are estimates, not guarantees."].join("\n");
  return { subject: "Welcome to BackhaulLoop: thank you for creating your account", html, text };
}

export function signInEmail(input: { name?: string | null; appUrl: string; when: Date; device: string }): AccountEmail {
  const hello = firstName(input.name) ? `Hi ${firstName(input.name)},` : "Hi,";
  const when = formatWhen(input.when);
  const privacy = `${input.appUrl}/dashboard/privacy`;
  const html = layout("You signed in successfully", `
<p style="margin:0 0 12px">${esc(hello)}</p>
<p style="margin:0 0 12px">You have successfully signed in to BackhaulLoop.</p>
<table role="presentation" style="margin:0 0 12px;font-size:14px"><tr><td style="color:#6b6b7b;padding-right:12px">When</td><td>${esc(when)}</td></tr><tr><td style="color:#6b6b7b;padding-right:12px">Device</td><td>${esc(input.device)}</td></tr></table>
<p style="margin:0 0 4px"><b>Was this not you?</b> Open Privacy &amp; data and choose <i>Sign out everywhere</i>, then sign in again to be safe.</p>
${button(privacy, "Review my sessions")}`, input.appUrl);
  const text = [hello, "", "You have successfully signed in to BackhaulLoop.", "", `When: ${when}`, `Device: ${input.device}`, "",
    "Was this not you? Open Privacy & data and choose Sign out everywhere, then sign in again to be safe.", privacy].join("\n");
  return { subject: "You signed in to BackhaulLoop", html, text };
}
