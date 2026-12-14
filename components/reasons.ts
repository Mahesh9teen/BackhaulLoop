import type { RejectReason } from "@/lib/types";

export const REASON_TEXT: Record<RejectReason, { title: string; why: string }> = {
  own_leg: { title: "Own van", why: "A business can't carry its own request." },
  detour_pickup: { title: "Pickup too far off the route", why: "The pickup is outside the driver's detour limit." },
  detour_dropoff: { title: "Drop-off too far off the route", why: "The drop-off is outside the driver's detour limit." },
  backtracking: { title: "Would force backtracking", why: "Drop-off comes before pickup along the road, so the van would turn around." },
  capacity: { title: "Too heavy for this van", why: "The load exceeds the van's capacity." },
  cargo_capability: { title: "Cargo-safety block", why: "The van can't provide the handling this cargo needs." },
  odor_conflict: { title: "Smell conflict", why: "The cargo's smell would taint (or be tainted by) the van." },
  no_surplus: { title: "No savings to share", why: "The detour costs more than a courier would." },
  pooling_conflict: { title: "Can't share a van", why: "It would ride with cargo it must never touch (e.g. compost beside bread)." },
  van_full: { title: "Van is full", why: "Other pooled loops already use the remaining capacity." },
};
