import type { Pricing } from "./types";

/**
 * Pricing assumptions. Keep in sync with private.price_split() in migrations/.
 * They are illustrative demo numbers, not market quotes.
 */
export const PRICING = {
  courierBaseUsd: 6,
  courierPerKmUsd: 1.8,
  courierCommission: 0.3,
  detourCostPerKmUsd: 0.65,
  handlingUsd: 2.5,
  co2KgPerKm: 0.26,
} as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The cooperative splits the surplus (courier quote minus the driver's marginal cost)
 * 50/50: the sender pays less than a courier app, the driver earns on a leg that was empty.
 * Returns null when there is no surplus to share.
 */
export function splitPrice(deliveryKm: number, addedKm: number): Pricing | null {
  const driverPay = PRICING.courierBaseUsd + PRICING.courierPerKmUsd * deliveryKm;
  const courierQuote = round2(driverPay / (1 - PRICING.courierCommission));
  const marginalCost = round2(PRICING.handlingUsd + PRICING.detourCostPerKmUsd * addedKm);
  if (courierQuote <= marginalCost) return null;
  const loopPrice = round2((courierQuote + marginalCost) / 2);
  return {
    courierQuote,
    marginalCost,
    loopPrice,
    senderSaves: round2(courierQuote - loopPrice),
    driverEarns: round2(loopPrice - marginalCost),
  };
}

/** CO2 avoided = a dedicated courier trip that never happens, minus the detour driven. */
export function co2Avoided(deliveryKm: number, addedKm: number): number {
  return Math.max(0, round2((deliveryKm - addedKm) * PRICING.co2KgPerKm));
}
