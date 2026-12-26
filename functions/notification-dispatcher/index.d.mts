import type { EmailMessage, PushMessage, WebhookMessage } from "./dispatch.mjs";

export function classifyPushError(err: unknown): Error & { permanent: boolean };
export function validateConfig(env: Record<string, string | undefined>): string[];
export function createSenders(
  env: Record<string, string | undefined>,
  deps?: { ses?: unknown; webPush?: unknown; webhook?: unknown },
): { sendEmail: (message: EmailMessage) => Promise<void>; sendPush: (message: PushMessage) => Promise<void>; sendWebhook: (message: WebhookMessage) => Promise<void> };
export function handler(): Promise<unknown>;
