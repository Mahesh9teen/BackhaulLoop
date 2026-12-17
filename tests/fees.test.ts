import { describe, expect, it } from "vitest";
import { splitPrice } from "@/lib/economics";
import { approximateFee, DEFAULT_FEE_SCHEDULE, MAX_FEE_RATE, parseFeeSchedule, percent, quoteLoop, splitFee } from "@/lib/fees";

describe("platform fee split (mirrors private.fee_split in SQL)", () => {
  it("rounds half up on cents exactly like Postgres numeric", () => {
    expect(splitFee(10.01, { feeRate: 0.15, senderShare: 0.5 })).toEqual({ fee: 1.5, senderFee: 0.75, driverFee: 0.75 });
    expect(splitFee(7.77, { feeRate: 0.15, senderShare: 0.5 })).toEqual({ fee: 1.17, senderFee: 0.59, driverFee: 0.58 });
    expect(splitFee(1.005, { feeRate: 0.5, senderShare: 0.5 }).fee).toBe(0.5);
  });

  it("charges nothing on a non-positive surplus", () => {
    expect(splitFee(0, DEFAULT_FEE_SCHEDULE).fee).toBe(0);
    expect(splitFee(-4, DEFAULT_FEE_SCHEDULE)).toEqual({ fee: 0, senderFee: 0, driverFee: 0 });
  });

  it("always splits the fee exactly, for any share", () => {
    for (const share of [0, 0.1, 0.25, 0.333, 0.5, 0.7, 1]) {
      for (const surplus of [0.01, 1.23, 7.77, 19.99, 123.45]) {
        const s = splitFee(surplus, { feeRate: 0.15, senderShare: share });
        expect(Math.round((s.senderFee + s.driverFee) * 100)).toBe(Math.round(s.fee * 100));
        expect(s.senderFee).toBeGreaterThanOrEqual(0);
        expect(s.driverFee).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("loop quote under the fee", () => {
  it("keeps both businesses better off for every viable loop at the maximum fee and any split", () => {
    for (const km of [1, 3, 6, 12, 25, 60]) {
      for (const added of [0, 0.5, 2, 5]) {
        const pricing = splitPrice(km, added);
        if (!pricing) continue;
        for (const senderShare of [0, 0.5, 1]) {
          const q = quoteLoop(pricing, { feeRate: MAX_FEE_RATE, senderShare });
          expect(q.senderNet).toBeGreaterThan(0);
          expect(q.driverNet).toBeGreaterThan(0);
          expect(q.fee).toBeLessThan(pricing.courierQuote - pricing.marginalCost);
        }
      }
    }
  });

  it("conserves money: savings created = both nets + the fee, to the cent", () => {
    const pricing = splitPrice(6, 1.5)!;
    const q = quoteLoop(pricing, DEFAULT_FEE_SCHEDULE);
    const surplus = pricing.courierQuote - pricing.marginalCost;
    expect(Math.abs(q.senderNet + q.driverNet + q.fee - surplus)).toBeLessThanOrEqual(0.011);
    expect(q.senderPays).toBeCloseTo(pricing.loopPrice + q.senderFee, 2);
    expect(q.driverReceives).toBeCloseTo(pricing.loopPrice - q.driverFee, 2);
  });

  it("estimates from one side's benefit when only that is known", () => {
    expect(approximateFee(4, DEFAULT_FEE_SCHEDULE)).toEqual({ fee: 1.2, senderFee: 0.6, driverFee: 0.6 });
  });
});

describe("fee schedule parsing", () => {
  it("accepts a published schedule", () => {
    expect(parseFeeSchedule({ id: "s1", fee_rate: "0.2", sender_share: 0.25, label: "Pilot B" })).toEqual({ id: "s1", feeRate: 0.2, senderShare: 0.25, label: "Pilot B" });
  });
  it.each([[null], [{}], [{ fee_rate: 0.31, sender_share: 0.5 }], [{ fee_rate: 0.1, sender_share: 1.5 }], [{ fee_rate: -1, sender_share: 0.5 }]])("rejects an invalid schedule %#", (value) => {
    expect(() => parseFeeSchedule(value)).toThrow();
  });
  it("formats percentages without trailing zeros", () => {
    expect(percent(0.15)).toBe("15%");
    expect(percent(0.125)).toBe("12.5%");
  });
});
