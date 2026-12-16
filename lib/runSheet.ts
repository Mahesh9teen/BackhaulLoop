export type StopStage = "pickup" | "delivery";
export type StopState = "locked" | "done" | "next" | "upcoming";

export interface RunSheetStop {
  sequence: number;
  requestId: string;
  stage: StopStage;
  eta: string | null;
  zone: string;
  issue: string | null;
  status: string;
  payloadKg: number;
  unlocked: boolean;
  completed: boolean;
  state: StopState;
  /** Present only once both businesses accepted. */
  exact: null | {
    latitude: number;
    longitude: number;
    handlingNote: string;
    loadingRequired: boolean;
    loadingChecked: boolean;
    recipientCodeRequired: boolean;
  };
}

export interface RunSheet {
  legId: string;
  departAt: string;
  status: string;
  bookingLocked: boolean;
  deliveredCount: number;
  next: { requestId: string; stage: StopStage } | null;
  stops: RunSheetStop[];
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, field: string) => {
  if (typeof value !== "string") throw new Error(`Run-sheet field ${field} is missing.`);
  return value;
};
const optionalText = (value: unknown) => (typeof value === "string" ? value : null);
const number = (value: unknown, field: string) => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Run-sheet field ${field} is invalid.`);
  return value;
};
const stage = (value: unknown): StopStage => {
  if (value !== "pickup" && value !== "delivery") throw new Error("Run-sheet stop has an unknown stage.");
  return value;
};

function parseStop(value: unknown): RunSheetStop {
  if (!record(value)) throw new Error("Run-sheet stop is malformed.");
  const state = value.state;
  if (state !== "locked" && state !== "done" && state !== "next" && state !== "upcoming") throw new Error("Run-sheet stop has an unknown state.");
  const unlocked = value.unlocked === true;
  const exact = unlocked && "latitude" in value ? {
    latitude: number(value.latitude, "latitude"), longitude: number(value.longitude, "longitude"),
    handlingNote: text(value.handling_note, "handling_note"), loadingRequired: value.loading_required === true,
    loadingChecked: value.loading_checked === true, recipientCodeRequired: value.recipient_code_required === true,
  } : null;
  return {
    sequence: number(value.sequence, "sequence"), requestId: text(value.request_id, "request_id"), stage: stage(value.stage),
    eta: optionalText(value.eta), zone: text(value.zone, "zone"), issue: optionalText(value.issue), status: text(value.status, "status"),
    payloadKg: number(value.payload_kg, "payload_kg"), unlocked, completed: value.completed === true, state, exact,
  };
}

export function parseRunSheet(value: unknown): RunSheet {
  if (!record(value) || !Array.isArray(value.stops)) throw new Error("No valid run-sheet returned.");
  const next = record(value.next) ? { requestId: text(value.next.request_id, "next.request_id"), stage: stage(value.next.stage) } : null;
  return {
    legId: text(value.leg_id, "leg_id"), departAt: text(value.depart_at, "depart_at"), status: text(value.status, "status"),
    bookingLocked: value.booking_locked === true, deliveredCount: number(value.delivered_count ?? 0, "delivered_count"),
    next, stops: value.stops.map(parseStop),
  };
}

/** Driver-visible progress over mutually accepted stops only; locked proposals are not counted. */
export function runSheetProgress(sheet: RunSheet): { done: number; total: number } {
  const accepted = sheet.stops.filter((stop) => stop.unlocked);
  return { done: accepted.filter((stop) => stop.completed).length, total: accepted.length };
}

/** `geo:` opens the phone's default map app without naming (or sending data to) a particular provider. */
export const geoUri = (latitude: number, longitude: number) => `geo:${latitude},${longitude}?q=${latitude},${longitude}`;

/** What must happen before this stop's evidence photo can be confirmed, if anything. */
export function stopBlocker(stop: RunSheetStop): string | null {
  if (!stop.exact) return "Both businesses must accept before this stop unlocks.";
  if (stop.stage === "pickup" && stop.exact.loadingRequired && !stop.exact.loadingChecked) return "Record the loading checklist before the pickup photo.";
  return null;
}
