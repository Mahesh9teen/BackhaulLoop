export type LngLat = readonly [lng: number, lat: number];

/** 8-dimension cargo vector. Same layout as the `vector(8)` columns in migrations/. */
export type CargoProfile = readonly [
  chill: number,
  upright: number,
  allergenFree: number,
  odorBarrier: number,
  emitsOdor: number,
  absorbsOdor: number,
  noStacking: number,
  timeCritical: number,
];

export type VehicleType = "chilled_van" | "ambient_van" | "cargo_bike";

export interface Business {
  id: string;
  name: string;
  tagline: string;
  vehicle: VehicleType;
  lang: string;
  home: LngLat;
  color: string;
}

export interface ReturnLeg {
  id: string;
  ownerId: string;
  route: LngLat[];
  maxDetourMeters: number;
  capacityKg: number;
  /** What the van provides (dims 0-3, 6, 7) and its residue/sensitivity (dims 4, 5). */
  profile: CargoProfile;
  departLabel: string;
}

export interface DeliveryRequest {
  id: string;
  ownerId: string;
  pickup: LngLat;
  dropoff: LngLat;
  pickupLabel: string;
  dropoffLabel: string;
  payloadKg: number;
  handlingNote: string;
  /** What the cargo needs (dims 0-3, 6, 7) and whether it smells / absorbs smells (dims 4, 5). */
  profile: CargoProfile;
}

export type RejectReason =
  | "own_leg"
  | "detour_pickup"
  | "detour_dropoff"
  | "backtracking"
  | "capacity"
  | "cargo_capability"
  | "odor_conflict"
  | "no_surplus"
  | "pooling_conflict"
  | "van_full";

export interface Rejection {
  requestId: string;
  legId: string;
  reason: RejectReason;
  detail: string;
}

export interface Pricing {
  courierQuote: number;
  marginalCost: number;
  loopPrice: number;
  senderSaves: number;
  driverEarns: number;
}

export interface Loop {
  requestId: string;
  legId: string;
  senderId: string;
  driverId: string;
  zoneFrom: string;
  zoneTo: string;
  score: number;
  cargoDistance: number;
  pickupDetourM: number;
  dropoffDetourM: number;
  addedKm: number;
  deliveryKm: number;
  loadedKm: number;
  co2KgAvoided: number;
  pricing: Pricing;
}

export interface Unmatched {
  requestId: string;
  primary: Rejection | null;
}

export interface MatchTotals {
  loops: number;
  dollarsSaved: number;
  driverEarnings: number;
  emptyKmCut: number;
  co2KgAvoided: number;
}

export interface MatchResult {
  loops: Loop[];
  unmatched: Unmatched[];
  totals: MatchTotals;
}

export interface Scenario {
  businesses: Business[];
  legs: ReturnLeg[];
  requests: DeliveryRequest[];
}
