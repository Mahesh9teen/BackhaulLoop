export type ChannelKind = "email" | "web_push";
export type ChannelStatus = "active" | "awaiting_verification" | "paused" | "needs_attention";

export interface NotificationChannel {
  id: string;
  channel: ChannelKind;
  address: string;
  verified: boolean;
  enabled: boolean;
  disabledReason: string | null;
  createdAt: string;
  lastDeliveredAt: string | null;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function parseChannels(value: unknown): NotificationChannel[] {
  if (!Array.isArray(value)) throw new Error("No valid notification channels returned.");
  return value.flatMap((row): NotificationChannel[] => {
    if (!record(row) || typeof row.id !== "string" || (row.channel !== "email" && row.channel !== "web_push") || typeof row.address !== "string") return [];
    return [{
      id: row.id, channel: row.channel, address: row.address, verified: row.verified_at != null, enabled: row.enabled !== false,
      disabledReason: typeof row.disabled_reason === "string" ? row.disabled_reason : null, createdAt: String(row.created_at ?? ""),
      lastDeliveredAt: typeof row.last_delivered_at === "string" ? row.last_delivered_at : null,
    }];
  });
}

export function channelStatus(c: NotificationChannel): ChannelStatus {
  if (!c.enabled) return c.disabledReason === "disabled_by_user" ? "paused" : "needs_attention";
  return c.verified ? "active" : "awaiting_verification";
}

export const STATUS_TEXT: Record<ChannelStatus, string> = {
  active: "Active", awaiting_verification: "Waiting for email confirmation", paused: "Paused", needs_attention: "Needs attention",
};

export const ATTENTION_TEXT: Record<string, string> = {
  endpoint_gone: "This browser or device stopped accepting notifications. Turn browser notifications on again.",
  verification_failed: "We could not send the confirmation email. Check the address and add it again.",
};

/** Push endpoints are long opaque URLs; show only which push service they belong to. */
export function channelLabel(c: Pick<NotificationChannel, "channel" | "address">): string {
  if (c.channel === "email") return c.address;
  try {
    return `Browser or device (${new URL(c.address).hostname})`;
  } catch {
    return "Browser or device";
  }
}
