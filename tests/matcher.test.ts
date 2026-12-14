import { describe, expect, it } from "vitest";
import { legs, requests, scenario } from "@/lib/demoData";
import { evaluatePair, runCooperativeMatch } from "@/lib/matcher";
import { offsetKm as p } from "@/lib/geo";
import type { CargoProfile, DeliveryRequest, ReturnLeg } from "@/lib/types";

const v = (...n: number[]) => n as unknown as CargoProfile;
const leg = (id: string): ReturnLeg => legs.find((l) => l.id === id)!;
const req = (id: string): DeliveryRequest => requests.find((r) => r.id === id)!;

describe("demo scenario", () => {
  const result = runCooperativeMatch(scenario);
  const pairs = result.loops.map((l) => `${l.requestId}->${l.legId}`).sort();

  it("pools four requests onto four different return legs", () => {
    expect(pairs).toEqual([
      "req-beans->leg-hearth-sourdough",
      "req-bread-to-cafe->leg-roast-lab",
      "req-microgreens->leg-hearth-sourdough",
      "req-wedding-bouquets->leg-creamery-coop",
    ]);
  });

  it("explains the two blocked requests", () => {
    const byId = Object.fromEntries(result.unmatched.map((u) => [u.requestId, u.primary?.reason]));
    expect(byId).toEqual({
      "req-cheese-backtrack": "backtracking",
      "req-compost": "pooling_conflict",
    });
  });

  it("reports positive savings, empty km cut and CO2 avoided", () => {
    expect(result.totals.loops).toBe(4);
    expect(result.totals.dollarsSaved).toBeGreaterThan(0);
    expect(result.totals.driverEarnings).toBeGreaterThan(0);
    expect(result.totals.emptyKmCut).toBeGreaterThan(0);
    expect(result.totals.co2KgAvoided).toBeGreaterThan(0);
  });

  it("is deterministic", () => {
    expect(runCooperativeMatch(scenario)).toEqual(result);
  });
});

describe("evaluatePair", () => {
  it("refuses a business carrying its own request", () => {
    const r = evaluatePair(leg("leg-hearth-sourdough"), req("req-bread-to-cafe"));
    expect(r).toMatchObject({ ok: false, rejection: { reason: "own_leg" } });
  });

  it("rejects a pickup outside the detour corridor", () => {
    const far = { ...req("req-bread-to-cafe"), ownerId: "x", pickup: p(2.0, 6.5) };
    expect(evaluatePair(leg("leg-roast-lab"), far)).toMatchObject({
      ok: false,
      rejection: { reason: "detour_pickup" },
    });
  });

  it("rejects a drop-off outside the detour corridor", () => {
    const far = { ...req("req-bread-to-cafe"), dropoff: p(6.3, 6.0) };
    expect(evaluatePair(leg("leg-roast-lab"), far)).toMatchObject({
      ok: false,
      rejection: { reason: "detour_dropoff" },
    });
  });

  it("rejects requests that would need backtracking", () => {
    const r = evaluatePair(leg("leg-petal-stem"), req("req-cheese-backtrack"));
    expect(r).toMatchObject({ ok: false, rejection: { reason: "backtracking" } });
  });

  it("rejects cargo heavier than the van's capacity", () => {
    const heavy = { ...req("req-bread-to-cafe"), payloadKg: 999 };
    expect(evaluatePair(leg("leg-roast-lab"), heavy)).toMatchObject({
      ok: false,
      rejection: { reason: "capacity" },
    });
  });

  it("rejects cargo whose smell conflicts with the van", () => {
    const smelly: DeliveryRequest = { ...req("req-compost"), profile: v(0, 0, 0, 0, 0.9, 0, 0, 0) };
    const sensitiveVan: ReturnLeg = { ...leg("leg-roast-lab"), profile: v(1, 1, 1, 1, 0, 0.9, 1, 1) };
    expect(evaluatePair(sensitiveVan, smelly)).toMatchObject({
      ok: false,
      rejection: { reason: "odor_conflict" },
    });
  });

  it("rejects when no surplus is left to share", () => {
    const tiny: DeliveryRequest = { ...req("req-bread-to-cafe"), pickup: p(2.0, 3.2), dropoff: p(2.05, 3.19) };
    const longDetour: ReturnLeg = { ...leg("leg-roast-lab"), maxDetourMeters: 3000 };
    const result = evaluatePair(longDetour, { ...tiny, pickup: p(3.0, 5.5), dropoff: p(3.1, 5.6) });
    expect(result).toMatchObject({ ok: false });
  });

  it("returns a loop with a complete pricing breakdown on success", () => {
    const r = evaluatePair(leg("leg-roast-lab"), req("req-bread-to-cafe"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.loop.zoneFrom).not.toBe(r.loop.zoneTo);
      expect(r.loop.pricing.loopPrice).toBeLessThan(r.loop.pricing.courierQuote);
      expect(r.loop.addedKm).toBeGreaterThan(0);
    }
  });
});

describe("pooling", () => {
  it("keeps odour-conflicting cargo out of the same van", () => {
    const r = runCooperativeMatch(scenario);
    const onRoastLab = r.loops.filter((l) => l.legId === "leg-roast-lab").map((l) => l.requestId);
    expect(onRoastLab).toEqual(["req-bread-to-cafe"]);
  });

  it("reports a full van when capacity runs out", () => {
    const smallVan: ReturnLeg = { ...leg("leg-hearth-sourdough"), capacityKg: 30 };
    const r = runCooperativeMatch({
      ...scenario,
      legs: scenario.legs.map((l) => (l.id === smallVan.id ? smallVan : l)),
    });
    const full = r.unmatched.find((u) => u.requestId === "req-beans");
    expect(full?.primary?.reason).toBe("van_full");
  });

  it("reports unmatched requests without any candidate leg", () => {
    const r = runCooperativeMatch({ ...scenario, legs: [] });
    expect(r.loops).toHaveLength(0);
    expect(r.unmatched).toHaveLength(scenario.requests.length);
    expect(r.unmatched[0].primary).toBeNull();
  });
});
