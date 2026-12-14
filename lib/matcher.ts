import { cargoDistance, cargoPairConflict, checkCargoSafety } from "./cargo";
import { co2Avoided, splitPrice } from "./economics";
import { haversineMeters, locateOnRoute, routeLengthMeters } from "./geo";
import { zoneFor } from "./zones";
import type {
  DeliveryRequest,
  Loop,
  MatchResult,
  RejectReason,
  Rejection,
  ReturnLeg,
  Scenario,
  Unmatched,
} from "./types";

/** How close to a real match a rejection was; used to explain unmatched requests. */
const STAGE: Record<RejectReason, number> = {
  own_leg: 0,
  detour_pickup: 1,
  detour_dropoff: 2,
  backtracking: 3,
  capacity: 4,
  cargo_capability: 5,
  odor_conflict: 5,
  no_surplus: 6,
  pooling_conflict: 7,
  van_full: 7,
};

/** Fraction of the route that must separate pickup and drop-off to count as forward progress. */
const MIN_FORWARD_FRACTION = 0.02;

export type PairEvaluation = { ok: true; loop: Loop } | { ok: false; rejection: Rejection };

/** Mirrors public.find_matches_for_leg(): corridor + direction + capacity + cargo safety. */
export function evaluatePair(leg: ReturnLeg, req: DeliveryRequest): PairEvaluation {
  const reject = (reason: RejectReason, detail: string): PairEvaluation => ({
    ok: false,
    rejection: { requestId: req.id, legId: leg.id, reason, detail },
  });

  if (leg.ownerId === req.ownerId) return reject("own_leg", "A business cannot carry its own request");

  const pickup = locateOnRoute(leg.route, req.pickup);
  const dropoff = locateOnRoute(leg.route, req.dropoff);

  if (pickup.distanceM > leg.maxDetourMeters) {
    return reject("detour_pickup", `Pickup is ${Math.round(pickup.distanceM)} m from the route`);
  }
  if (dropoff.distanceM > leg.maxDetourMeters) {
    return reject("detour_dropoff", `Drop-off is ${Math.round(dropoff.distanceM)} m from the route`);
  }
  if (dropoff.fraction - pickup.fraction < MIN_FORWARD_FRACTION) {
    return reject("backtracking", "Drop-off comes before pickup along the route, so the van would backtrack");
  }
  if (req.payloadKg > leg.capacityKg) {
    return reject("capacity", `${req.payloadKg} kg exceeds the van's ${leg.capacityKg} kg`);
  }

  const safety = checkCargoSafety(leg.profile, req.profile);
  if (!safety.ok) return reject(safety.reason!, safety.detail!);

  const routeKm = routeLengthMeters(leg.route) / 1000;
  const deliveryKm = haversineMeters(req.pickup, req.dropoff) / 1000;
  const addedKm = (2 * (pickup.distanceM + dropoff.distanceM)) / 1000;
  const pricing = splitPrice(deliveryKm, addedKm);
  if (!pricing) return reject("no_surplus", "Detour costs more than a courier would");

  const distance = cargoDistance(leg.profile, req.profile);
  return {
    ok: true,
    loop: {
      requestId: req.id,
      legId: leg.id,
      senderId: req.ownerId,
      driverId: leg.ownerId,
      zoneFrom: zoneFor(req.pickup),
      zoneTo: zoneFor(req.dropoff),
      score: round(distance + addedKm * 0.3, 3),
      cargoDistance: round(distance, 3),
      pickupDetourM: Math.round(pickup.distanceM),
      dropoffDetourM: Math.round(dropoff.distanceM),
      addedKm: round(addedKm, 2),
      deliveryKm: round(deliveryKm, 2),
      loadedKm: round((dropoff.fraction - pickup.fraction) * routeKm, 2),
      co2KgAvoided: co2Avoided(deliveryKm, addedKm),
      pricing,
    },
  };
}

/**
 * Cooperative matcher. Scores every feasible pair, then assigns greedily by best score
 * while respecting each van's remaining capacity.
 */
export function runCooperativeMatch(scenario: Scenario): MatchResult {
  const feasible: Loop[] = [];
  const rejections = new Map<string, Rejection[]>();

  for (const req of scenario.requests) {
    rejections.set(req.id, []);
    for (const leg of scenario.legs) {
      const result = evaluatePair(leg, req);
      if (result.ok) feasible.push(result.loop);
      else rejections.get(req.id)!.push(result.rejection);
    }
  }

  const remaining = new Map(scenario.legs.map((l) => [l.id, l.capacityKg]));
  const requestById = new Map(scenario.requests.map((r) => [r.id, r]));
  const onboard = new Map<string, DeliveryRequest[]>(scenario.legs.map((l) => [l.id, []]));
  const assigned = new Set<string>();
  const loops: Loop[] = [];

  for (const candidate of [...feasible].sort((a, b) => a.score - b.score)) {
    if (assigned.has(candidate.requestId)) continue;
    const req = requestById.get(candidate.requestId)!;
    const blockedLog = rejections.get(req.id)!;
    const reject = (reason: RejectReason, detail: string) =>
      blockedLog.push({ requestId: req.id, legId: candidate.legId, reason, detail });

    if ((remaining.get(candidate.legId) ?? 0) < req.payloadKg) {
      reject("van_full", "The van is already full with other pooled loops");
      continue;
    }
    const clash = onboard.get(candidate.legId)!.find((o) => cargoPairConflict(o.profile, req.profile));
    if (clash) {
      reject("pooling_conflict", "Cannot share a van with another pooled load (smell conflict)");
      continue;
    }
    assigned.add(req.id);
    remaining.set(candidate.legId, remaining.get(candidate.legId)! - req.payloadKg);
    onboard.get(candidate.legId)!.push(req);
    loops.push(candidate);
  }

  const unmatched: Unmatched[] = scenario.requests
    .filter((r) => !assigned.has(r.id))
    .map((r) => ({ requestId: r.id, primary: closestRejection(rejections.get(r.id) ?? []) }));

  return { loops, unmatched, totals: summarise(loops) };
}

function closestRejection(list: Rejection[]): Rejection | null {
  return list.reduce<Rejection | null>(
    (best, r) => (best === null || STAGE[r.reason] > STAGE[best.reason] ? r : best),
    null,
  );
}

export function summarise(loops: Loop[]) {
  return {
    loops: loops.length,
    dollarsSaved: round(loops.reduce((s, l) => s + l.pricing.senderSaves, 0), 2),
    driverEarnings: round(loops.reduce((s, l) => s + l.pricing.driverEarns, 0), 2),
    emptyKmCut: round(loops.reduce((s, l) => s + l.loadedKm, 0), 1),
    co2KgAvoided: round(loops.reduce((s, l) => s + l.co2KgAvoided, 0), 1),
  };
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
