import { formatDuration } from "./milestones";

export type NotificationKind = "loop_proposed" | "loop_accepted" | "loop_confirmed" | "pickup_recorded" | "delivered" | "cancelled" | "test";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  requestId: string | null;
  createdAt: string;
  read: boolean;
  zoneFrom: string | null;
  zoneTo: string | null;
  payload: Record<string, unknown>;
}

const KINDS: readonly NotificationKind[] = ["loop_proposed", "loop_accepted", "loop_confirmed", "pickup_recorded", "delivered", "cancelled", "test"];
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function parseNotifications(value: unknown): AppNotification[] {
  if (!Array.isArray(value)) throw new Error("No valid notifications returned.");
  return value.flatMap((row): AppNotification[] => {
    if (!record(row) || typeof row.id !== "string" || !KINDS.includes(row.kind as NotificationKind) || typeof row.created_at !== "string") return [];
    const payload = record(row.payload) ? row.payload : {};
    return [{
      id: row.id, kind: row.kind as NotificationKind, requestId: typeof row.request_id === "string" ? row.request_id : null,
      createdAt: row.created_at, read: row.read_at != null, payload,
      zoneFrom: typeof payload.zone_from === "string" ? payload.zone_from : null, zoneTo: typeof payload.zone_to === "string" ? payload.zone_to : null,
    }];
  });
}

export function describeNotification(n: AppNotification): { title: string; body: string } {
  const route = n.zoneFrom && n.zoneTo ? `${n.zoneFrom} → ${n.zoneTo}` : "your delivery";
  const driver = n.payload.role === "driver";
  const took = (value: unknown, template: (duration: string) => string) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? template(formatDuration(value)) : "";
  switch (n.kind) {
    case "loop_proposed":
      return driver
        ? { title: "A delivery was proposed on your trip", body: `${route}. Accept to unlock the addresses once the sender agrees too.${n.payload.instant === true ? " Matched instantly." : ""}` }
        : { title: "A trip was matched to your delivery", body: `${route}. Review the price and accept the loop.${n.payload.instant === true ? " Matched instantly." : ""}` };
    case "loop_accepted":
      return { title: `The ${n.payload.by === "driver" ? "driver" : "sender"} accepted`, body: `${route}. Accept too and the exact addresses unlock.` };
    case "loop_confirmed":
      return { title: "Both sides accepted", body: `${route} is confirmed and addresses are now unlocked.` };
    case "pickup_recorded":
      return { title: "Pickup recorded", body: `${route} has been collected.${took(n.payload.waited_seconds, (t) => ` Collected ${t} after the loop was confirmed.`)}` };
    case "delivered":
      return { title: "Delivered", body: `${route} is complete and the savings ledger was credited.${took(n.payload.transit_seconds, (t) => ` Transit took ${t}.`)}${took(n.payload.total_seconds, (t) => ` ${t} from confirmation to delivery.`)}` };
    case "cancelled":
      return { title: "A loop was cancelled", body: `${route}${typeof n.payload.reason === "string" && n.payload.reason ? `: ${n.payload.reason}` : "."}` };
    case "test":
      return { title: "Test notification", body: "Your notification channels are working." };
  }
}

export const unreadCount = (items: readonly AppNotification[]) => items.filter((n) => !n.read).length;
