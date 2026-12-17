import { quoteLoop, splitFee, type FeeSchedule, type LoopQuote } from "./fees";
import { splitPrice } from "./economics";
import type { Pricing } from "./types";

export interface RoiInputs {
  /** Active businesses on the network (each both sends deliveries and drives return trips). */
  businesses: number;
  deliveriesPerBusinessMonth: number;
  returnTripsPerBusinessMonth: number;
  /** How many separate deliveries one return trip can pool. */
  loadsPerTrip: number;
  deliveryKm: number;
  addedKm: number;
  /** Share of deliveries that find a safe, timely trip. The single most uncertain input: validate with pilots. */
  matchRate: number;
  schedule: Pick<FeeSchedule, "feeRate" | "senderShare">;
  platformVariableCostPerLoopUsd: number;
  platformFixedCostPerMonthUsd: number;
}

export const DEFAULT_ROI_INPUTS: RoiInputs = {
  businesses: 50, deliveriesPerBusinessMonth: 40, returnTripsPerBusinessMonth: 20, loadsPerTrip: 2, deliveryKm: 6, addedKm: 1.5,
  matchRate: 0.4, schedule: { feeRate: 0.15, senderShare: 0.5 }, platformVariableCostPerLoopUsd: 0.4, platformFixedCostPerMonthUsd: 600,
};

export const ROI_LIMITS: Record<keyof Omit<RoiInputs, "schedule">, readonly [number, number]> = {
  businesses: [1, 10000], deliveriesPerBusinessMonth: [1, 1000], returnTripsPerBusinessMonth: [0, 500], loadsPerTrip: [1, 20],
  deliveryKm: [0.5, 100], addedKm: [0, 20], matchRate: [0, 1], platformVariableCostPerLoopUsd: [0, 50], platformFixedCostPerMonthUsd: [0, 1_000_000],
};

export type RoiStatus = "ok" | "no_surplus" | "invalid";
export type RoiBinding = "demand" | "supply";

export interface RoiResult {
  status: RoiStatus;
  problem: string | null;
  loopsPerMonth: number;
  /** Which side limits the number of loops: not enough matching deliveries, or not enough empty return capacity. */
  limitedBy: RoiBinding;
  pricing: Pricing | null;
  quote: LoopQuote | null;
  perBusiness: { senderSavingsUsd: number; driverEarningsUsd: number; feesPaidUsd: number; netBenefitUsd: number };
  platform: {
    gmvUsd: number;
    feeRevenueUsd: number;
    variableCostUsd: number;
    contributionUsd: number;
    fixedCostUsd: number;
    profitUsd: number;
    /** Loops per month needed to cover fixed costs; null when each loop loses money. */
    breakEvenLoops: number | null;
    takeRatePct: number;
  };
  co2KgAvoidedPerMonth: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const EMPTY: Omit<RoiResult, "status" | "problem"> = {
  loopsPerMonth: 0, limitedBy: "demand", pricing: null, quote: null,
  perBusiness: { senderSavingsUsd: 0, driverEarningsUsd: 0, feesPaidUsd: 0, netBenefitUsd: 0 },
  platform: { gmvUsd: 0, feeRevenueUsd: 0, variableCostUsd: 0, contributionUsd: 0, fixedCostUsd: 0, profitUsd: 0, breakEvenLoops: null, takeRatePct: 0 },
  co2KgAvoidedPerMonth: 0,
};

export function validateRoiInputs(input: RoiInputs): string | null {
  for (const key of Object.keys(ROI_LIMITS) as Array<keyof typeof ROI_LIMITS>) {
    const [min, max] = ROI_LIMITS[key], value = input[key];
    if (!Number.isFinite(value) || value < min || value > max) return `${key} must be between ${min} and ${max}.`;
  }
  if (!Number.isFinite(input.schedule.feeRate) || input.schedule.feeRate < 0 || input.schedule.feeRate > 0.3) return "Fee rate must be between 0% and 30%.";
  if (!Number.isFinite(input.schedule.senderShare) || input.schedule.senderShare < 0 || input.schedule.senderShare > 1) return "Sender share must be between 0% and 100%.";
  return null;
}

/**
 * Monthly unit economics for one network, using the same price split as matching and the same fee split as statements.
 * Every figure is a model of illustrative inputs, not a forecast or market data.
 */
export function calculateRoi(input: RoiInputs): RoiResult {
  const problem = validateRoiInputs(input);
  if (problem) return { ...EMPTY, status: "invalid", problem };
  const pricing = splitPrice(input.deliveryKm, input.addedKm);
  if (!pricing) return { ...EMPTY, status: "no_surplus", problem: "At this distance a courier is no more expensive than the detour, so there is no surplus to share." };

  const demand = input.businesses * input.deliveriesPerBusinessMonth * input.matchRate;
  const supply = input.businesses * input.returnTripsPerBusinessMonth * input.loadsPerTrip;
  const loops = Math.min(demand, supply);
  const quote = quoteLoop(pricing, input.schedule);
  const perBusiness = {
    senderSavingsUsd: round2((loops * quote.senderNet) / input.businesses),
    driverEarningsUsd: round2((loops * quote.driverNet) / input.businesses),
    feesPaidUsd: round2((loops * quote.fee) / input.businesses),
    netBenefitUsd: round2((loops * (quote.senderNet + quote.driverNet)) / input.businesses),
  };
  const feeRevenue = loops * quote.fee, variableCost = loops * input.platformVariableCostPerLoopUsd;
  const contribution = feeRevenue - variableCost;
  const unitContribution = quote.fee - input.platformVariableCostPerLoopUsd;
  return {
    status: "ok", problem: null, loopsPerMonth: round2(loops), limitedBy: demand <= supply ? "demand" : "supply", pricing, quote, perBusiness,
    platform: {
      gmvUsd: round2(loops * pricing.loopPrice), feeRevenueUsd: round2(feeRevenue), variableCostUsd: round2(variableCost), contributionUsd: round2(contribution),
      fixedCostUsd: input.platformFixedCostPerMonthUsd, profitUsd: round2(contribution - input.platformFixedCostPerMonthUsd),
      breakEvenLoops: unitContribution > 0 ? Math.ceil(input.platformFixedCostPerMonthUsd / unitContribution) : null,
      takeRatePct: round2((quote.fee / pricing.loopPrice) * 100),
    },
    co2KgAvoidedPerMonth: round2(loops * Math.max(0, (input.deliveryKm - input.addedKm) * 0.26)),
  };
}

export interface SensitivityPoint { x: number; profitUsd: number; businessNetBenefitUsd: number; loops: number }

/** Re-runs the model across one input, leaving the others unchanged. */
export function sensitivity(input: RoiInputs, vary: "matchRate" | "feeRate", values: readonly number[]): SensitivityPoint[] {
  return values.map((x) => {
    const next = vary === "matchRate" ? { ...input, matchRate: x } : { ...input, schedule: { ...input.schedule, feeRate: x } };
    const result = calculateRoi(next);
    return { x, profitUsd: result.platform.profitUsd, businessNetBenefitUsd: result.perBusiness.netBenefitUsd, loops: result.loopsPerMonth };
  });
}

/** Fee revenue at a given monthly loop count, for quick what-ifs without the full model. */
export const feeRevenueFor = (loops: number, surplusUsd: number, schedule: Pick<FeeSchedule, "feeRate" | "senderShare">) => round2(loops * splitFee(surplusUsd, schedule).fee);
