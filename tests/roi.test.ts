import { describe, expect, it } from "vitest";
import { calculateRoi, DEFAULT_ROI_INPUTS, sensitivity, validateRoiInputs, type RoiInputs } from "@/lib/roi";

const base = (over: Partial<RoiInputs> = {}): RoiInputs => ({ ...DEFAULT_ROI_INPUTS, ...over });

describe("ROI model", () => {
  it("prices a loop with the matching split and the fee", () => {
    const r = calculateRoi(base());
    expect(r.status).toBe("ok");
    expect(r.pricing).not.toBeNull();
    expect(r.quote!.fee).toBeGreaterThan(0);
    expect(r.platform.takeRatePct).toBeGreaterThan(0);
    expect(r.platform.feeRevenueUsd).toBeCloseTo(r.loopsPerMonth * r.quote!.fee, 1);
    expect(r.platform.profitUsd).toBeCloseTo(r.platform.contributionUsd - r.platform.fixedCostUsd, 1);
  });

  it("limits loops by matching demand or by empty return capacity, whichever is lower", () => {
    expect(calculateRoi(base({ matchRate: 0.1, returnTripsPerBusinessMonth: 100 })).limitedBy).toBe("demand");
    const supply = calculateRoi(base({ matchRate: 1, returnTripsPerBusinessMonth: 1, loadsPerTrip: 1 }));
    expect(supply.limitedBy).toBe("supply");
    expect(supply.loopsPerMonth).toBe(base().businesses * 1 * 1);
  });

  it("splits each business's monthly benefit between its two roles", () => {
    const r = calculateRoi(base());
    expect(r.perBusiness.netBenefitUsd).toBeCloseTo(r.perBusiness.senderSavingsUsd + r.perBusiness.driverEarningsUsd, 1);
    expect(r.perBusiness.feesPaidUsd).toBeCloseTo((r.loopsPerMonth * r.quote!.fee) / base().businesses, 1);
  });

  it("finds a break-even only when each loop contributes", () => {
    const profitable = calculateRoi(base());
    expect(profitable.platform.breakEvenLoops).toBe(Math.ceil(600 / (profitable.quote!.fee - 0.4)));
    const free = calculateRoi(base({ schedule: { feeRate: 0, senderShare: 0.5 } }));
    expect(free.platform.feeRevenueUsd).toBe(0);
    expect(free.platform.breakEvenLoops).toBeNull();
    expect(free.perBusiness.netBenefitUsd).toBeGreaterThan(profitable.perBusiness.netBenefitUsd);
  });

  it("reports when a detour leaves no surplus to share", () => {
    const r = calculateRoi(base({ deliveryKm: 0.5, addedKm: 20 }));
    expect(r.status).toBe("no_surplus");
    expect(r.loopsPerMonth).toBe(0);
    expect(r.problem).toContain("no surplus");
  });

  it("rejects out-of-range inputs instead of computing nonsense", () => {
    expect(validateRoiInputs(base({ matchRate: 1.5 }))).toContain("matchRate");
    expect(validateRoiInputs(base({ businesses: 0 }))).toContain("businesses");
    expect(validateRoiInputs(base({ businesses: Number.NaN }))).not.toBeNull();
    expect(validateRoiInputs(base({ schedule: { feeRate: 0.5, senderShare: 0.5 } }))).toContain("Fee rate");
    expect(validateRoiInputs(base({ schedule: { feeRate: 0.1, senderShare: 2 } }))).toContain("Sender share");
    expect(calculateRoi(base({ deliveryKm: -1 })).status).toBe("invalid");
    expect(validateRoiInputs(base())).toBeNull();
  });
});

describe("sensitivity", () => {
  it("profit never falls as the match rate rises, and the fee trades business benefit for profit", () => {
    const byMatch = sensitivity(base(), "matchRate", [0.1, 0.3, 0.5, 0.7, 0.9]);
    for (let i = 1; i < byMatch.length; i++) expect(byMatch[i].profitUsd).toBeGreaterThanOrEqual(byMatch[i - 1].profitUsd);
    const byFee = sensitivity(base({ matchRate: 0.4 }), "feeRate", [0, 0.1, 0.2, 0.3]);
    for (let i = 1; i < byFee.length; i++) {
      expect(byFee[i].businessNetBenefitUsd).toBeLessThan(byFee[i - 1].businessNetBenefitUsd);
      expect(byFee[i].profitUsd).toBeGreaterThan(byFee[i - 1].profitUsd);
    }
    expect(byFee.every((p) => p.loops === byFee[0].loops)).toBe(true);
  });
});
