import { offsetKm as p } from "./geo";
import type { Business, CargoProfile, DeliveryRequest, ReturnLeg, Scenario } from "./types";

/**
 * Cargo vector layout:
 * [chill, upright, allergenFree, odorBarrier, emitsOdor, absorbsOdor, noStacking, timeCritical]
 * For a van: what it provides + residue smell it emits / smells it absorbs.
 * For a request: what the cargo needs + whether it emits / absorbs smells.
 */
const v = (...n: number[]) => n as unknown as CargoProfile;

export const businesses: Business[] = [
  { id: "urban-greens", name: "Urban Greens Farm", tagline: "Microgreens & compost", vehicle: "ambient_van", lang: "en", home: p(7.2, 5.4), color: "#2e7d32" },
  { id: "hearth-sourdough", name: "Hearth Sourdough", tagline: "Micro-bakery", vehicle: "ambient_van", lang: "es", home: p(2.0, 3.8), color: "#b26a00" },
  { id: "petal-stem", name: "Petal & Stem Florist", tagline: "Wedding florals", vehicle: "chilled_van", lang: "vi", home: p(5.0, 0.8), color: "#c2185b" },
  { id: "roast-lab", name: "Roast Lab Coffee", tagline: "Small-batch roaster", vehicle: "ambient_van", lang: "en", home: p(8.6, 1.6), color: "#5d4037" },
  { id: "creamery-coop", name: "Creamery Co-op", tagline: "Cheese & yogurt", vehicle: "chilled_van", lang: "es", home: p(3.6, 6.2), color: "#1565c0" },
];

/** Each van is driving home empty after its own morning deliveries. */
export const legs: ReturnLeg[] = [
  {
    id: "leg-urban-greens",
    ownerId: "urban-greens",
    route: [p(1.2, 1.8), p(3.0, 2.6), p(5.2, 4.0), p(7.2, 5.4)],
    maxDetourMeters: 800,
    capacityKg: 120,
    profile: v(0.5, 0.6, 0.7, 0.4, 0.8, 0.1, 0.5, 0.5),
    departLabel: "Tue 10:40",
  },
  {
    id: "leg-hearth-sourdough",
    ownerId: "hearth-sourdough",
    route: [p(6.8, 2.4), p(4.6, 3.2), p(3.2, 3.6), p(2.0, 3.8)],
    maxDetourMeters: 800,
    capacityKg: 80,
    profile: v(0.5, 0.9, 0.9, 0.8, 0.2, 0.9, 0.8, 0.6),
    departLabel: "Tue 11:05",
  },
  {
    id: "leg-petal-stem",
    ownerId: "petal-stem",
    route: [p(4.1, 5.8), p(4.0, 4.0), p(4.2, 2.2), p(5.0, 0.8)],
    maxDetourMeters: 800,
    capacityKg: 60,
    profile: v(0.7, 1.0, 0.9, 0.9, 0.1, 0.9, 0.9, 0.8),
    departLabel: "Tue 11:20",
  },
  {
    id: "leg-roast-lab",
    ownerId: "roast-lab",
    route: [p(1.6, 3.3), p(4.0, 2.9), p(6.4, 2.1), p(8.6, 1.6)],
    maxDetourMeters: 900,
    capacityKg: 150,
    profile: v(0.3, 0.6, 0.6, 0.6, 0.3, 0.2, 0.5, 0.4),
    departLabel: "Tue 10:55",
  },
  {
    id: "leg-creamery-coop",
    ownerId: "creamery-coop",
    route: [p(4.0, 0.6), p(3.8, 2.6), p(3.7, 4.4), p(3.6, 6.2)],
    maxDetourMeters: 800,
    capacityKg: 200,
    profile: v(1.0, 0.9, 0.9, 0.8, 0.1, 0.8, 0.9, 0.9),
    departLabel: "Tue 11:30",
  },
];

/** Deliveries waiting on other small businesses' lists. */
export const requests: DeliveryRequest[] = [
  {
    id: "req-bread-to-cafe",
    ownerId: "hearth-sourdough",
    pickup: p(2.0, 3.8),
    dropoff: p(6.3, 2.0),
    pickupLabel: "Hearth Sourdough kitchen",
    dropoffLabel: "Corner Café, Eastside",
    payloadKg: 18,
    handlingNote: "Keep upright. Fresh bread, nut-free. Do not stack.",
    profile: v(0.0, 0.6, 0.6, 0.4, 0.1, 0.8, 0.6, 0.8),
  },
  {
    id: "req-microgreens",
    ownerId: "urban-greens",
    pickup: p(6.9, 2.3),
    dropoff: p(3.0, 3.65),
    pickupLabel: "Urban Greens Eastside stall",
    dropoffLabel: "Fern Bistro",
    payloadKg: 12,
    handlingNote: "Keep chilled at 4°C. Handle gently, keep upright.",
    profile: v(0.5, 0.5, 0.4, 0.2, 0.1, 0.5, 0.4, 0.7),
  },
  {
    id: "req-cheese-backtrack",
    ownerId: "creamery-coop",
    pickup: p(3.8, 2.5),
    dropoff: p(3.9, 5.0),
    pickupLabel: "Creamery Co-op farmers' market stand",
    dropoffLabel: "Larder & Co deli",
    payloadKg: 35,
    handlingNote: "Keep chilled at 4°C. Contains milk. Upright crates only.",
    profile: v(1.0, 0.5, 0.6, 0.5, 0.2, 0.6, 0.4, 0.8),
  },
  {
    id: "req-wedding-bouquets",
    ownerId: "petal-stem",
    pickup: p(3.85, 1.0),
    dropoff: p(3.7, 4.8),
    pickupLabel: "Petal & Stem studio",
    dropoffLabel: "Hillside Wedding Hall",
    payloadKg: 14,
    handlingNote: "Fragile wedding bouquets. Keep upright and cool.",
    profile: v(0.5, 1.0, 0.5, 0.7, 0.1, 0.9, 0.9, 0.9),
  },
  {
    id: "req-compost",
    ownerId: "urban-greens",
    pickup: p(4.2, 3.0),
    dropoff: p(6.0, 2.2),
    pickupLabel: "Urban Greens compost bins",
    dropoffLabel: "Eastside Community Garden",
    payloadKg: 60,
    handlingNote: "Strong smell. Sealed bins only.",
    profile: v(0.0, 0.1, 0.0, 0.3, 0.95, 0.0, 0.1, 0.2),
  },
  {
    id: "req-beans",
    ownerId: "roast-lab",
    pickup: p(6.0, 2.3),
    dropoff: p(2.2, 3.7),
    pickupLabel: "Roast Lab loading dock",
    dropoffLabel: "Westside Café Collective",
    payloadKg: 25,
    handlingNote: "Sealed bags, store dry.",
    profile: v(0.0, 0.3, 0.3, 0.5, 0.3, 0.6, 0.3, 0.4),
  },
];

export const scenario: Scenario = { businesses, legs, requests };

export const businessById = (id: string) => businesses.find((b) => b.id === id)!;
