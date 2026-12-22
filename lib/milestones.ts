export interface Milestones {
  status: string | null;
  acceptedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  estimatedPickupAt: string | null;
  estimatedDeliveryAt: string | null;
}

export interface Stage {
  id: "confirmed" | "picked_up" | "delivered";
  label: string;
  at: string | null;
  /** Time since the previous recorded stage; null when either stamp is missing. */
  tookSeconds: number | null;
  plannedAt: string | null;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const time = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null);

export function parseMilestones(value: unknown): Milestones {
  if (!record(value)) throw new Error("No valid delivery timeline returned.");
  return {
    status: typeof value.handshake_status === "string" ? value.handshake_status : null,
    acceptedAt: time(value.accepted_at), pickedUpAt: time(value.picked_up_at), deliveredAt: time(value.delivered_at),
    estimatedPickupAt: time(value.estimated_pickup_at), estimatedDeliveryAt: time(value.estimated_delivery_at),
  };
}

const seconds = (from: string | null, to: string | null) => {
  if (!from || !to) return null;
  const diff = (Date.parse(to) - Date.parse(from)) / 1000;
  return diff >= 0 ? Math.floor(diff) : null;
};

export function buildStages(m: Milestones): Stage[] {
  return [
    { id: "confirmed", label: "Loop confirmed", at: m.acceptedAt, tookSeconds: null, plannedAt: null },
    { id: "picked_up", label: "Picked up", at: m.pickedUpAt, tookSeconds: seconds(m.acceptedAt, m.pickedUpAt), plannedAt: m.estimatedPickupAt },
    { id: "delivered", label: "Delivered", at: m.deliveredAt, tookSeconds: seconds(m.pickedUpAt, m.deliveredAt), plannedAt: m.estimatedDeliveryAt },
  ];
}

export interface TimeTaken {
  /** Pickup to delivery. */
  transitSeconds: number | null;
  /** Confirmation to delivery. */
  totalSeconds: number | null;
  /** Positive = later than the planned estimate, negative = earlier. */
  versusPlanSeconds: number | null;
}

export function timeTaken(m: Milestones): TimeTaken {
  const planned = m.estimatedDeliveryAt && m.deliveredAt ? Math.round((Date.parse(m.deliveredAt) - Date.parse(m.estimatedDeliveryAt)) / 1000) : null;
  return { transitSeconds: seconds(m.pickedUpAt, m.deliveredAt), totalSeconds: seconds(m.acceptedAt, m.deliveredAt), versusPlanSeconds: planned };
}

/** Shared by the app and the email/push Lambda (the Lambda keeps an identical copy; a test asserts they agree). */
export function formatDuration(totalSeconds: number): string {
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

export function describePlanDelta(seconds: number | null): string | null {
  if (seconds === null) return null;
  if (Math.abs(seconds) < 300) return "About on plan";
  return seconds > 0 ? `${formatDuration(seconds)} later than planned` : `${formatDuration(-seconds)} earlier than planned`;
}
