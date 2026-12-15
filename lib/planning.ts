export interface PlanInput {
  departure: string;
  pickupStart: string;
  pickupEnd: string;
  deliveryDeadline: string;
  toPickupKm: number;
  deliveryKm: number;
  detourKm: number;
  speedKph: number;
  handlingMinutes: number;
  baselineCost: number;
  senderPayment: number;
  driverPayout: number;
  costPerKm: number;
  hourlyCost: number;
  platformCost: number;
}

export function assessPlan(input: PlanInput) {
  const { departure, pickupStart, pickupEnd, deliveryDeadline, ...numbers } = input;
  for (const [name, value] of Object.entries(numbers)) {
    if (!Number.isFinite(value) || value < 0 || value > 1_000_000) {
      throw new Error(`${name} must be a finite, non-negative number below 1,000,001.`);
    }
  }
  if (input.speedKph < 0.1 || input.speedKph > 130) throw new Error("Average speed must be from 0.1 to 130 km/h.");
  const [depart, start, end, deadline] = [departure, pickupStart, pickupEnd, deliveryDeadline].map(Date.parse);
  if (![depart, start, end, deadline].every(Number.isFinite) || start > end || end > deadline) {
    throw new Error("Provide valid dates with pickup start <= pickup end <= delivery deadline.");
  }
  const travelMinutes = (km: number) => km / input.speedKph * 60;
  const arrival = depart + travelMinutes(input.toPickupKm) * 60_000;
  const pickupAt = Math.max(start, arrival);
  const waitingMinutes = (pickupAt - arrival) / 60_000;
  const deliveredAt = pickupAt + (2 * input.handlingMinutes + travelMinutes(input.deliveryKm)) * 60_000;
  const incrementalMinutes = travelMinutes(input.detourKm) + 2 * input.handlingMinutes + waitingMinutes;
  const driverCost = input.detourKm * input.costPerKm + incrementalMinutes / 60 * input.hourlyCost;
  const senderBenefit = input.baselineCost - input.senderPayment;
  const driverBenefit = input.driverPayout - driverCost;
  const platformContribution = input.senderPayment - input.driverPayout - input.platformCost;
  const issues: string[] = [];
  if (pickupAt > end) issues.push("Estimated pickup misses the pickup window.");
  if (deliveredAt > deadline) issues.push("Estimated delivery misses the deadline.");
  if (senderBenefit <= 0) issues.push("Sender net benefit must be positive.");
  if (driverBenefit <= 0) issues.push("Driver net benefit must be positive.");
  if (platformContribution < 0) issues.push("Platform variable costs are not covered.");
  return { pickupAt, deliveredAt, waitingMinutes, driverCost, senderBenefit, driverBenefit, platformContribution, feasible: issues.length === 0, issues };
}
