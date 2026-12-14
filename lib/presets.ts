import type { CargoProfile, VehicleType } from "./types";

const v = (...n: number[]) => n as unknown as CargoProfile;

/** Fleet DNA: what each vehicle provides. [chill, upright, allergenFree, odorBarrier, emitsOdor, absorbsOdor, noStacking, timeCritical] */
export const VEHICLE_PRESETS: Record<VehicleType, { label: string; profile: CargoProfile; capacityKg: number }> = {
  chilled_van: { label: "Refrigerated 4°C van", profile: v(1, 0.9, 0.9, 0.8, 0.1, 0.8, 0.9, 0.9), capacityKg: 200 },
  ambient_van: { label: "Ambient van", profile: v(0.3, 0.7, 0.7, 0.6, 0.3, 0.3, 0.6, 0.5), capacityKg: 120 },
  cargo_bike: { label: "Cargo bike", profile: v(0.2, 0.8, 0.8, 0.5, 0.1, 0.4, 0.7, 0.9), capacityKg: 40 },
};

/** What a request's cargo needs. */
export const CARGO_PRESETS: Record<string, { label: string; profile: CargoProfile; note: string }> = {
  bread: { label: "Fresh bread & pastry", profile: v(0, 0.6, 0.6, 0.4, 0.1, 0.8, 0.6, 0.8), note: "Keep upright. Fresh bread, nut-free. Do not stack." },
  dairy: { label: "Chilled dairy", profile: v(1, 0.5, 0.6, 0.5, 0.2, 0.6, 0.4, 0.8), note: "Keep chilled at 4°C. Contains milk. Upright crates only." },
  florals: { label: "Wedding florals", profile: v(0.5, 1, 0.5, 0.7, 0.1, 0.9, 0.9, 0.9), note: "Fragile wedding bouquets. Keep upright and cool. Do not stack." },
  coffee: { label: "Coffee beans", profile: v(0, 0.3, 0.3, 0.5, 0.3, 0.6, 0.3, 0.4), note: "Sealed bags, store dry." },
  produce: { label: "Fresh produce", profile: v(0.5, 0.5, 0.4, 0.2, 0.1, 0.5, 0.4, 0.7), note: "Keep chilled at 4°C. Handle gently, keep upright." },
  compost: { label: "Compost / waste", profile: v(0, 0.1, 0, 0.3, 0.95, 0, 0.1, 0.2), note: "Strong smell. Sealed bins only." },
};
