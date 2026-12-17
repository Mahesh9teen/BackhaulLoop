import type { Pricing } from "./types";

/** Mirrors public.fee_schedules / private.fee_split() in migrations/20261217100001. Illustrative until a real schedule is published. */
export interface FeeSchedule {
  id: string | null;
  feeRate: number;
  senderShare: number;
  label: string;
}

export const MAX_FEE_RATE = 0.3;
export const DEFAULT_FEE_SCHEDULE: FeeSchedule = { id: null, feeRate: 0.15, senderShare: 0.5, label: "Launch pilot success fee" };

export interface FeeSplit {
  fee: number;
  senderFee: number;
  driverFee: number;
}

const basisPoints = (value: number) => Math.round(value * 10000);
/** Round half up in integer arithmetic, exactly like Postgres `round(numeric, 2)` on non-negative values. */
const roundDiv = (numerator: number, denominator: number) => Math.floor((numerator + denominator / 2) / denominator);

/**
 * The fee is a share of the SURPLUS a loop creates, never of the price, so a loop that creates value always leaves both
 * businesses better off. The two shares always add up to the fee exactly.
 */
export function splitFee(surplusUsd: number, schedule: Pick<FeeSchedule, "feeRate" | "senderShare">): FeeSplit {
  const surplusCents = Math.max(0, Math.round(surplusUsd * 100));
  const feeCents = roundDiv(surplusCents * basisPoints(schedule.feeRate), 10000);
  const senderCents = roundDiv(feeCents * basisPoints(schedule.senderShare), 10000);
  return { fee: feeCents / 100, senderFee: senderCents / 100, driverFee: (feeCents - senderCents) / 100 };
}

export interface LoopQuote extends FeeSplit {
  /** What the sender pays the driver plus its fee share. */
  senderPays: number;
  /** What the driver receives from the sender minus its fee share. */
  driverReceives: number;
  /** Benefit versus the courier benchmark / the driver's marginal cost, after the fee. */
  senderNet: number;
  driverNet: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function quoteLoop(pricing: Pricing, schedule: Pick<FeeSchedule, "feeRate" | "senderShare">): LoopQuote {
  const split = splitFee(pricing.courierQuote - pricing.marginalCost, schedule);
  return {
    ...split,
    senderPays: round2(pricing.loopPrice + split.senderFee),
    driverReceives: round2(pricing.loopPrice - split.driverFee),
    senderNet: round2(pricing.senderSaves - split.senderFee),
    driverNet: round2(pricing.driverEarns - split.driverFee),
  };
}

/** When only one side's saving is known (the loop price is the midpoint), the surplus is twice that saving, to the cent. */
export function approximateFee(eachSideBenefitUsd: number, schedule: Pick<FeeSchedule, "feeRate" | "senderShare">): FeeSplit {
  return splitFee(eachSideBenefitUsd * 2, schedule);
}

export function parseFeeSchedule(value: unknown): FeeSchedule {
  const v = value as Record<string, unknown> | null;
  const rate = Number(v?.fee_rate), share = Number(v?.sender_share);
  if (!v || typeof v !== "object" || !Number.isFinite(rate) || !Number.isFinite(share) || rate < 0 || rate > MAX_FEE_RATE || share < 0 || share > 1) {
    throw new Error("No valid fee schedule returned.");
  }
  return { id: typeof v.id === "string" ? v.id : null, feeRate: rate, senderShare: share, label: typeof v.label === "string" ? v.label : "Platform fee" };
}

export const percent = (fraction: number) => `${(fraction * 100).toFixed(fraction * 100 % 1 === 0 ? 0 : 1)}%`;
