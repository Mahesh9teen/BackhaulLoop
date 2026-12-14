import type { CargoProfile, RejectReason } from "./types";

export const CARGO_DIMS = [
  "chill",
  "upright",
  "allergenFree",
  "odorBarrier",
  "emitsOdor",
  "absorbsOdor",
  "noStacking",
  "timeCritical",
] as const;

/** Dimensions where the van must provide at least what the cargo needs. */
const CAPABILITY_DIMS = [0, 1, 2, 3, 6] as const;
const EMITS = 4;
const ABSORBS = 5;

/** Keep in sync with private.cargo_check() in migrations/. */
export const SAFETY_TOLERANCE = 0.15;
export const ODOR_THRESHOLD = 0.5;

/** Euclidean distance, identical to pgvector's `<->` operator. */
export function cargoDistance(a: CargoProfile, b: CargoProfile): number {
  return Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0));
}

/** True when two cargos must not share a van, e.g. compost next to wedding florals. */
export function cargoPairConflict(a: CargoProfile, b: CargoProfile): boolean {
  return (
    (a[EMITS] > ODOR_THRESHOLD && b[ABSORBS] > ODOR_THRESHOLD) ||
    (b[EMITS] > ODOR_THRESHOLD && a[ABSORBS] > ODOR_THRESHOLD)
  );
}

export interface CargoCheck {
  ok: boolean;
  reason?: Extract<RejectReason, "cargo_capability" | "odor_conflict">;
  detail?: string;
}

/**
 * Hard safety rules. A van may carry the cargo only if it provides every needed
 * capability and neither side's smell harms the other.
 */
export function checkCargoSafety(leg: CargoProfile, cargo: CargoProfile): CargoCheck {
  for (const i of CAPABILITY_DIMS) {
    if (leg[i] < cargo[i] - SAFETY_TOLERANCE) {
      return {
        ok: false,
        reason: "cargo_capability",
        detail: `Van cannot provide "${CARGO_DIMS[i]}" (${leg[i].toFixed(2)} < ${cargo[i].toFixed(2)})`,
      };
    }
  }
  if (cargo[EMITS] > ODOR_THRESHOLD && leg[ABSORBS] > ODOR_THRESHOLD) {
    return {
      ok: false,
      reason: "odor_conflict",
      detail: "Strong-smelling cargo would taint goods that absorb odours in this van",
    };
  }
  if (cargo[ABSORBS] > ODOR_THRESHOLD && leg[EMITS] > ODOR_THRESHOLD) {
    return {
      ok: false,
      reason: "odor_conflict",
      detail: "Odour-sensitive cargo would pick up residue smells from this van",
    };
  }
  return { ok: true };
}
