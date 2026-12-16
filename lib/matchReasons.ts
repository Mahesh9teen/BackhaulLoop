/** Why a delivery and a trip cannot be paired; shared by match diagnostics and the live feasibility preview. */
export const MATCH_REASONS: Record<string, string> = {
  expired_departure: "Departure already passed", pickup_detour: "Pickup outside detour limit",
  dropoff_detour: "Drop-off outside detour limit", backtracking: "Pickup/drop-off would backtrack",
  capacity: "Insufficient spare capacity", vehicle_cargo: "Vehicle lacks required cargo capabilities",
  pooled_cargo: "Cargo conflicts with an existing load", economics: "No positive modelled price split",
  pickup_window: "Estimated pickup misses its window", delivery_deadline: "Estimated delivery misses its deadline",
  pooled_schedule: "Would break another reserved delivery's timing", volume_unknown: "Known cargo volume required",
  volume_capacity: "Insufficient van volume", compartment: "No suitable bay with enough kg/m³ capacity",
  route_started: "Trip already started", stop_limit: "Trip reached its 20-delivery planning limit",
};

export const describeReason = (reason: string) => MATCH_REASONS[reason] ?? reason;
