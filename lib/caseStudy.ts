import { routeLengthMeters } from "./geo";
import type { MatchResult, Scenario } from "./types";

export const WORKDAYS_PER_WEEK = 5;

export interface CaseStudy {
  business: { id: string; name: string; tagline: string };
  asSender: { loops: number; courierUsd: number; paidUsd: number; savedUsd: number };
  asDriver: { loops: number; earnedUsd: number; extraKm: number; deliveryKm: number; returnKm: number };
  co2Kg: number;
  /** Saved as a sender plus earned as a driver, for the one run the engine computed. */
  dayBenefitUsd: number;
  weekBenefitUsd: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const sum = <T,>(items: readonly T[], pick: (item: T) => number) => items.reduce((total, item) => total + pick(item), 0);

/** Everything here is read from the matcher's own output for one business; nothing is typed in by hand. */
export function buildCaseStudy(result: MatchResult, scenario: Scenario, businessId: string): CaseStudy | null {
  const business = scenario.businesses.find((b) => b.id === businessId);
  if (!business) return null;
  const sending = result.loops.filter((l) => l.senderId === businessId);
  const driving = result.loops.filter((l) => l.driverId === businessId);
  const leg = scenario.legs.find((l) => l.ownerId === businessId);
  const asSender = { loops: sending.length, courierUsd: cents(sum(sending, (l) => l.pricing.courierQuote)), paidUsd: cents(sum(sending, (l) => l.pricing.loopPrice)), savedUsd: cents(sum(sending, (l) => l.pricing.senderSaves)) };
  const asDriver = { loops: driving.length, earnedUsd: cents(sum(driving, (l) => l.pricing.driverEarns)), extraKm: cents(sum(driving, (l) => l.addedKm)), deliveryKm: cents(sum(driving, (l) => l.loadedKm)), returnKm: leg ? cents(routeLengthMeters(leg.route) / 1000) : 0 };
  const involved = result.loops.filter((l) => l.senderId === businessId || l.driverId === businessId);
  const dayBenefitUsd = cents(asSender.savedUsd + asDriver.earnedUsd);
  return {
    business: { id: business.id, name: business.name, tagline: business.tagline },
    asSender, asDriver, co2Kg: cents(sum(involved, (l) => l.co2KgAvoided)),
    dayBenefitUsd, weekBenefitUsd: cents(dayBenefitUsd * WORKDAYS_PER_WEEK),
  };
}

const usd = (n: number) => `$${n.toFixed(2)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The narrative, built only from the numbers above so it can never claim something the engine did not compute. */
export function storyLines(cs: CaseStudy): string[] {
  const { asSender: s, asDriver: d, business: b } = cs;
  const lines: string[] = [];
  if (d.loops > 0) {
    lines.push(`${b.name}'s van drives home ${d.returnKm.toFixed(1)} km empty. With BackhaulLoop it carries ${plural(d.loops, "neighbour delivery")} (${d.deliveryKm.toFixed(1)} km of delivery work) for ${d.extraKm.toFixed(1)} km of extra driving, and earns ${usd(d.earnedUsd)} above its extra driving cost.`);
  } else {
    lines.push(`${b.name}'s ${d.returnKm.toFixed(1)} km drive home stays empty in this scenario: no waiting delivery fit its route safely.`);
  }
  if (s.loops > 0) {
    lines.push(`Its own ${plural(s.loops, "delivery")} ${s.loops === 1 ? "rides" : "ride"} a neighbour's return trip for ${usd(s.paidUsd)} instead of a ${usd(s.courierUsd)} courier quote, saving ${usd(s.savedUsd)}.`);
  } else {
    lines.push(`${b.name} has no delivery of its own that found a loop in this scenario, so it pays nothing and saves nothing as a sender.`);
  }
  if (cs.dayBenefitUsd > 0) {
    lines.push(`Together that is ${usd(cs.dayBenefitUsd)} for this one run. If the same run happened on each of ${WORKDAYS_PER_WEEK} workdays it would be ${usd(cs.weekBenefitUsd)} a week; that repeat is an assumption, not a measurement.`);
  }
  return lines;
}
