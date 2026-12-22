// Message text for email and Web Push. Mirrors describeNotification() in lib/notifications.ts (a unit test keeps them identical).
// Payloads only ever carry public zone labels and weights, so neither channel can leak an address or a handling note.

const route = (payload) => (payload.zone_from && payload.zone_to ? `${payload.zone_from} → ${payload.zone_to}` : "your delivery");

// Identical to formatDuration() in lib/milestones.ts (a unit test keeps them in step).
function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "unknown";
  if (totalSeconds < 60) return "under a minute";
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  const days = Math.floor(hours / 24);
  const h = hours % 24;
  return h === 0 ? `${days} d` : `${days} d ${h} h`;
}
const took = (value, template) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? template(formatDuration(value)) : "");

export function describeNotification({ kind, payload = {} }) {
  const where = route(payload);
  const instant = payload.instant === true ? " Matched instantly." : "";
  switch (kind) {
    case "loop_proposed":
      return payload.role === "driver"
        ? { title: "A delivery was proposed on your trip", body: `${where}. Accept to unlock the addresses once the sender agrees too.${instant}` }
        : { title: "A trip was matched to your delivery", body: `${where}. Review the price and accept the loop.${instant}` };
    case "loop_accepted":
      return { title: `The ${payload.by === "driver" ? "driver" : "sender"} accepted`, body: `${where}. Accept too and the exact addresses unlock.` };
    case "loop_confirmed":
      return { title: "Both sides accepted", body: `${where} is confirmed and addresses are now unlocked.` };
    case "pickup_recorded":
      return { title: "Pickup recorded", body: `${where} has been collected.${took(payload.waited_seconds, (t) => ` Collected ${t} after the loop was confirmed.`)}` };
    case "delivered":
      return { title: "Delivered", body: `${where} is complete and the savings ledger was credited.${took(payload.transit_seconds, (t) => ` Transit took ${t}.`)}${took(payload.total_seconds, (t) => ` ${t} from confirmation to delivery.`)}` };
    case "cancelled":
      return { title: "A loop was cancelled", body: `${where}${typeof payload.reason === "string" && payload.reason ? `: ${payload.reason}` : "."}` };
    case "test":
      return { title: "Test notification", body: "Your notification channels are working." };
    default:
      return { title: "BackhaulLoop update", body: "Open BackhaulLoop to see what changed." };
  }
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const withoutBreaks = (text) => String(text).replace(/[\r\n]+/g, " ");

const FOOTER = "You get this because you turned on email notifications in BackhaulLoop. Turn them off any time under Notifications in the dashboard. Exact addresses are never sent by email.";

function layout(title, lines, link) {
  const text = [title, "", ...lines, ...(link ? ["", link] : []), "", FOOTER].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1d22"><h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>`
    + lines.map((l) => `<p style="margin:0 0 10px">${escapeHtml(l)}</p>`).join("")
    + (link ? `<p><a href="${escapeHtml(link)}">Open BackhaulLoop</a></p>` : "")
    + `<p style="color:#6a6f7a;font-size:12px">${escapeHtml(FOOTER)}</p></body></html>`;
  return { text, html };
}

export function notificationEmail(notification, appUrl) {
  const { title, body } = describeNotification(notification);
  return { subject: `BackhaulLoop: ${withoutBreaks(title)}`, ...layout(title, [body], `${appUrl}/dashboard/loops`) };
}

export function verificationEmail(token, appUrl) {
  const link = `${appUrl}/dashboard/notifications?verify=${token}`;
  return {
    subject: "Confirm your email for BackhaulLoop notifications",
    ...layout("Confirm your email", ["Open the link below while signed in to BackhaulLoop to start receiving notifications here.", "The link works once and expires in 24 hours. If you did not ask for this, ignore this email."], link),
  };
}

/** Web Push payload: short, text only; the service worker decides where a click goes. */
export function pushPayload(notification) {
  const { title, body } = describeNotification(notification);
  return JSON.stringify({ title: title.slice(0, 100), body: body.slice(0, 200), tag: notification.id ?? "backhaulloop" });
}
