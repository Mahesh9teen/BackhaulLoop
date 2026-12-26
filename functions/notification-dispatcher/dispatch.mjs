// Delivery loop for the notification outbox: send channel verification emails, then deliver each claimed notification on every
// verified channel. Senders are injected so the logic is testable without AWS or a push service.
//
// Safety properties:
//  - Delivery is recorded per channel, so a retry never re-sends on a channel that already succeeded.
//  - A permanently dead Web Push endpoint (or a webhook that answers 410 or resolves to a non-public address) is reported as 'gone' and disabled; everything else is retried up to the database cap.
//  - Logs carry counts and ids only: never email addresses, push endpoints, tokens or message text.

import { notificationEmail, pushPayload, verificationEmail } from "./message.mjs";

async function call(admin, name, args) {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.code ?? "error"}: ${error.message}`);
  return data;
}

const reason = (err) => String(err?.message ?? err ?? "send failed").slice(0, 200);

export async function runDispatch({ admin, sendEmail, sendPush, sendWebhook, appUrl, log = console.log, limit = 50 }) {
  const stats = { verifications_sent: 0, verification_failures: 0, notifications: 0, sent: 0, retry: 0, gone: 0 };
  const failures = [];
  const guard = async (label, fn) => {
    try { return await fn(); } catch (err) { failures.push(`${label}: ${reason(err)}`); return undefined; }
  };

  const verifications = (await guard("claim_channel_verifications", () => call(admin, "claim_channel_verifications", { p_limit: 20 }))) ?? [];
  for (const v of verifications) {
    try {
      await sendEmail({ to: v.address, ...verificationEmail(v.token, appUrl) });
      stats.verifications_sent++;
    } catch {
      stats.verification_failures++;
      await guard("release_channel_verification", () => call(admin, "release_channel_verification", { p_channel_id: v.channel_id }));
    }
  }

  const batch = (await guard("claim_notification_batch", () => call(admin, "claim_notification_batch", { p_limit: limit }))) ?? [];
  for (const notification of batch) {
    stats.notifications++;
    for (const channel of notification.channels) {
      let outcome = "sent", error = null;
      try {
        if (channel.channel === "email") await sendEmail({ to: channel.address, ...notificationEmail(notification, appUrl) });
        else if (channel.channel === "webhook") {
          if (!sendWebhook) throw new Error("webhook channel is not configured");
          await sendWebhook({ url: channel.address, secret: channel.auth_secret, notification });
        } else await sendPush({ subscription: { endpoint: channel.address, keys: { p256dh: channel.p256dh, auth: channel.auth_secret } }, payload: pushPayload(notification) });
      } catch (err) {
        outcome = err?.permanent === true ? "gone" : "retry";
        error = reason(err);
      }
      stats[outcome]++;
      await guard("record_notification_delivery", () => call(admin, "record_notification_delivery", {
        p_notification_id: notification.id, p_channel_id: channel.id, p_outcome: outcome, p_error: error,
      }));
    }
  }

  log(JSON.stringify({ job: "notification-dispatch", ...stats, failures: failures.length }));
  if (failures.length > 0) throw new Error(failures.join("; "));
  return stats;
}
