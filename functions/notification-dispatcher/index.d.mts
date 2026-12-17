import type { EmailMessage, PushMessage } from "./dispatch.mjs";

export function classifyPushError(err: unknown): Error & { permanent: boolean };
export function validateConfig(env: Record<string, string | undefined>): string[];
export function createSenders(
  env: Record<string, string | undefined>,
  deps?: { ses?: unknown; webPush?: unknown },
): { sendEmail: (message: EmailMessage) => Promise<void>; sendPush: (message: PushMessage) => Promise<void> };
export function handler(): Promise<unknown>;
