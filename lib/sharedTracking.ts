export const TRACK_TOKEN = /^[0-9a-f]{64}$/;
export const RECIPIENT_CODE = /^[0-9a-f]{12}$/i;

export type SharedStatus = "awaiting_pickup" | "in_transit" | "awaiting_recipient_code" | "delivered" | "cancelled" | "not_active" | "not_found";
const STATUSES: readonly SharedStatus[] = ["awaiting_pickup", "in_transit", "awaiting_recipient_code", "delivered", "cancelled", "not_active", "not_found"];

export interface SharedTracking {
  status: SharedStatus;
  zoneFrom: string | null;
  zoneTo: string | null;
  estimatedPickupAt: string | null;
  estimatedDeliveryAt: string | null;
  deliveryDueAt: string | null;
  recipientCodeRequired: boolean;
  expiresAt: string | null;
  position: null | {
    source: "trip" | "delivery";
    latitude: number;
    longitude: number;
    accuracyM: number;
    observedAt: string;
    expiresAt: string;
    dropoffLatitude: number;
    dropoffLongitude: number;
  };
}

export const STATUS_COPY: Record<SharedStatus, { title: string; detail: string }> = {
  awaiting_pickup: { title: "Waiting for pickup", detail: "The driver has not collected the delivery yet." },
  in_transit: { title: "On its way", detail: "The delivery has been collected and is travelling to you." },
  awaiting_recipient_code: { title: "Handover in progress", detail: "Show your delivery code to the driver to complete the handover." },
  delivered: { title: "Delivered", detail: "This delivery is complete." },
  cancelled: { title: "Cancelled", detail: "This delivery was cancelled." },
  not_active: { title: "Not active yet", detail: "This delivery is not currently being carried." },
  not_found: { title: "Link not found", detail: "This tracking link is invalid, expired or was revoked. Ask the sender for a new one." },
};

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const optionalText = (value: unknown) => (typeof value === "string" ? value : null);
const finite = (value: unknown, field: string) => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Tracking field ${field} is invalid.`);
  return value;
};

export function parseSharedTracking(value: unknown): SharedTracking {
  if (!record(value) || !STATUSES.includes(value.status as SharedStatus)) throw new Error("No valid tracking status returned.");
  const p = value.position;
  let position: SharedTracking["position"] = null;
  if (record(p)) {
    if (p.source !== "trip" && p.source !== "delivery") throw new Error("Tracking position has an unknown source.");
    position = {
      source: p.source, latitude: finite(p.latitude, "latitude"), longitude: finite(p.longitude, "longitude"),
      accuracyM: finite(p.accuracy_m, "accuracy_m"), observedAt: String(p.observed_at), expiresAt: String(p.expires_at),
      dropoffLatitude: finite(p.dropoff_latitude, "dropoff_latitude"), dropoffLongitude: finite(p.dropoff_longitude, "dropoff_longitude"),
    };
  }
  return {
    status: value.status as SharedStatus, zoneFrom: optionalText(value.zone_from), zoneTo: optionalText(value.zone_to),
    estimatedPickupAt: optionalText(value.estimated_pickup_at), estimatedDeliveryAt: optionalText(value.estimated_delivery_at),
    deliveryDueAt: optionalText(value.delivery_due_at), recipientCodeRequired: value.recipient_code_required === true,
    expiresAt: optionalText(value.expires_at), position,
  };
}

/** The recipient code travels in the URL fragment, which browsers never send to any server. */
export const trackingUrl = (origin: string, token: string, code?: string | null) =>
  `${origin}/track/${token}${code && RECIPIENT_CODE.test(code) ? `#code=${code.toLowerCase()}` : ""}`;

export function codeFromHash(hash: string): string | null {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("code");
  return code && RECIPIENT_CODE.test(code) ? code.toLowerCase() : null;
}

export const formatCode = (code: string) => code.match(/.{1,4}/g)?.join(" ") ?? code;

export const TRACKING_STEPS = ["Loop confirmed", "Picked up", "On the way", "Handover", "Delivered"] as const;

/** How many of TRACKING_STEPS are complete for a status; null when the delivery is not in a progressing state. */
export function completedSteps(status: SharedStatus): number | null {
  switch (status) {
    case "awaiting_pickup": return 1;
    case "in_transit": return 2;
    case "awaiting_recipient_code": return 3;
    case "delivered": return TRACKING_STEPS.length;
    default: return null;
  }
}
