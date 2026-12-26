// Notification dispatcher, run every minute by EventBridge Scheduler.
// Like the nightly job it calls the Amplify backend with the function's own IAM role (`service_role`); that role may only execute the
// dispatcher RPCs granted in migrations/20261217200001_notification_channels_and_dispatch.sql.
//
// Channels: email through Amazon SES (the sender address must be a verified SES identity), Web Push (VAPID) and signed webhooks (see webhook.mjs).

import { runDispatch } from "./dispatch.mjs";
import { createWebhookSender } from "./webhook.mjs";

const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/;

/** Treat 404/410 from a push service as "this subscription is gone for good"; everything else is retryable. */
export function classifyPushError(err) {
  const status = err?.statusCode ?? err?.status;
  const wrapped = new Error(`push failed${status ? ` (HTTP ${status})` : ""}`);
  wrapped.permanent = status === 404 || status === 410;
  return wrapped;
}

export function validateConfig(env) {
  const problems = [];
  if (!env.AMPLIFY_BACKEND_URL) problems.push("AMPLIFY_BACKEND_URL is not set");
  if (!env.APP_URL || !(/^https:\/\//.test(env.APP_URL) || LOCAL_URL.test(env.APP_URL))) problems.push("APP_URL must be an https URL");
  return problems;
}

/** Builds the two senders. Optional channels that are not configured fail as retryable, so nothing is silently dropped. */
export function createSenders(env, deps = {}) {
  let ses, webPush;
  const sesModule = async () => (deps.ses ?? (await import("@aws-sdk/client-sesv2")));
  const pushModule = async () => (deps.webPush ?? (await import("web-push")).default);

  async function sendEmail({ to, subject, text, html }) {
    if (!env.SES_FROM_ADDRESS) throw new Error("email channel is not configured (SES_FROM_ADDRESS)");
    const { SESv2Client, SendEmailCommand } = await sesModule();
    ses ??= new SESv2Client({ region: env.AWS_REGION });
    await ses.send(new SendEmailCommand({
      FromEmailAddress: env.SES_FROM_ADDRESS,
      Destination: { ToAddresses: [to] },
      Content: { Simple: { Subject: { Data: subject, Charset: "UTF-8" }, Body: { Text: { Data: text, Charset: "UTF-8" }, Html: { Data: html, Charset: "UTF-8" } } } },
      ...(env.SES_CONFIGURATION_SET ? { ConfigurationSetName: env.SES_CONFIGURATION_SET } : {}),
    }));
  }

  async function sendPush({ subscription, payload }) {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) throw new Error("push channel is not configured (VAPID keys)");
    webPush ??= await pushModule();
    try {
      await webPush.sendNotification(subscription, payload, {
        vapidDetails: { subject: env.VAPID_SUBJECT ?? env.APP_URL, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
        TTL: 3600, urgency: "normal",
      });
    } catch (err) {
      throw classifyPushError(err);
    }
  }
  return { sendEmail, sendPush, sendWebhook: createWebhookSender(deps.webhook) };
}

async function buildAdminClient(env) {
  const url = env.AMPLIFY_BACKEND_URL;
  const { createClient } = await import("@aws-amplifygen3/backend-client-js");
  if (LOCAL_URL.test(url)) return createClient(url, env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "hpk_v1.local");
  const { fromNodeProviderChain } = await import("@aws-sdk/credential-providers");
  return createClient(url, { awsCredentialsProvider: fromNodeProviderChain() });
}

export const handler = async () => {
  const problems = validateConfig(process.env);
  if (problems.length > 0) throw new Error(problems.join("; "));
  return runDispatch({ admin: await buildAdminClient(process.env), ...createSenders(process.env), appUrl: process.env.APP_URL.replace(/\/$/, "") });
};
