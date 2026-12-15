import { describe, expect, it } from "vitest";
import { assessPlan, type PlanInput } from "@/lib/planning";
import { assessEvidence } from "@/lib/validationEvidence";
import { operationState } from "@/lib/operations";

const plan: PlanInput = {
  departure: "2026-12-16T09:00:00Z",
  pickupStart: "2026-12-16T09:15:00Z",
  pickupEnd: "2026-12-16T09:30:00Z",
  deliveryDeadline: "2026-12-16T10:00:00Z",
  toPickupKm: 5, deliveryKm: 10, detourKm: 2, speedKph: 30,
  handlingMinutes: 5, baselineCost: 30, senderPayment: 22,
  driverPayout: 18, costPerKm: 0.65, hourlyCost: 15, platformCost: 2,
};

describe("delivery feasibility", () => {
  it("includes early-arrival waiting, both handlings and incremental labour", () => {
    const result = assessPlan(plan);
    expect(result.pickupAt).toBe(Date.parse("2026-12-16T09:15:00Z"));
    expect(result.deliveredAt).toBe(Date.parse("2026-12-16T09:45:00Z"));
    expect(result.waitingMinutes).toBe(5);
    expect(result.driverCost).toBeCloseTo(6.05);
    expect(result.senderBenefit).toBe(8);
    expect(result.driverBenefit).toBeCloseTo(11.95);
    expect(result.platformContribution).toBe(2);
    expect(result.feasible).toBe(true);
  });

  it("accepts exact time boundaries but rejects a missed delivery deadline", () => {
    expect(assessPlan({ ...plan, pickupEnd: plan.pickupStart, deliveryDeadline: "2026-12-16T09:45:00Z" }).feasible).toBe(true);
    expect(assessPlan({ ...plan, deliveryDeadline: "2026-12-16T09:44:00Z" }).issues).toContain("Estimated delivery misses the deadline.");
  });

  it("rejects late pickup and a non-positive driver benefit", () => {
    const result = assessPlan({ ...plan, toPickupKm: 20, driverPayout: 1 });
    expect(result.feasible).toBe(false);
    expect(result.issues).toContain("Estimated pickup misses the pickup window.");
    expect(result.issues).toContain("Driver net benefit must be positive.");
  });

  it("requires sender value and platform break-even without hiding a subsidy", () => {
    expect(assessPlan({ ...plan, senderPayment: 30 }).issues).toContain("Sender net benefit must be positive.");
    expect(assessPlan({ ...plan, platformCost: 5 }).issues).toContain("Platform variable costs are not covered.");
    expect(assessPlan({ ...plan, platformCost: 4 }).platformContribution).toBe(0);
  });

  it.each([
    { speedKph: 0 }, { detourKm: -1 }, { hourlyCost: Number.NaN },
    { departure: "invalid" }, { pickupEnd: "2026-12-16T08:00:00Z" },
  ])("explicitly rejects invalid inputs %j", (change) => {
    expect(() => assessPlan({ ...plan, ...change })).toThrow();
  });
});

describe("business evidence assessment", () => {
  const evidence = { successes: 10, observations: 20, minSample: 20, targetRate: 50, evidenceLevel: 3 };
  it("reports Wilson uncertainty rather than treating a small rate as proof", () => {
    const result = assessEvidence(evidence);
    expect(result.rate).toBe(0.5);
    expect(result.interval?.[0]).toBeCloseTo(0.2993, 3);
    expect(result.interval?.[1]).toBeCloseTo(0.7007, 3);
    expect(result.verdict).toBe("gate met");
  });
  it("keeps no observations, too few observations and opinions inconclusive", () => {
    expect(assessEvidence({ ...evidence, successes: 0, observations: 0 }).rate).toBeNull();
    expect(assessEvidence({ ...evidence, observations: 10 }).verdict).toBe("inconclusive");
    expect(assessEvidence({ ...evidence, evidenceLevel: 1 }).verdict).toBe("inconclusive");
  });
  it("reports a missed gate and rejects impossible counts", () => {
    expect(assessEvidence({ ...evidence, successes: 9 }).verdict).toBe("gate not met");
    expect(() => assessEvidence({ ...evidence, successes: 21 })).toThrow();
    expect(() => assessEvidence({ ...evidence, observations: 20.5 })).toThrow();
    expect(() => assessEvidence({ ...evidence, targetRate: 101 })).toThrow();
  });
});

describe("operational exception status", () => {
  const now = Date.parse("2026-12-16T10:00:00Z");
  const row = { handshake_status: "accepted_by_both" as const, handoff_pickup_key: null, delivery_due_at: null, delivered_at: null };
  it("distinguishes pickup, transit and overdue work at the deadline boundary", () => {
    expect(operationState(row, now)).toBe("awaiting pickup");
    expect(operationState({ ...row, handoff_pickup_key: "photo" }, now)).toBe("in transit");
    expect(operationState({ ...row, delivery_due_at: "2026-12-16T10:00:00Z" }, now)).toBe("awaiting pickup");
    expect(operationState({ ...row, delivery_due_at: "2026-12-16T09:59:00Z" }, now)).toBe("overdue");
  });
  it("does not mistake late completed work for an active exception", () => {
    expect(operationState({ ...row, handshake_status: "delivered", delivery_due_at: "2026-12-16T09:30:00Z", delivered_at: "2026-12-16T09:45:00Z" }, now)).toBe("delivered late");
    expect(operationState({ ...row, handshake_status: "delivered", delivered_at: "2026-12-16T09:45:00Z" }, now)).toBe("delivered");
    expect(operationState({ ...row, handshake_status: "proposed" }, now)).toBe("awaiting acceptance");
    expect(operationState({ ...row, handshake_status: "pending" }, now)).toBe("unmatched");
  });
  it("keeps cancellation terminal even if the old deadline passed", () => {
    expect(operationState({ ...row, handshake_status: "cancelled", delivery_due_at: "2026-12-16T09:00:00Z" }, now)).toBe("cancelled");
  });
});
