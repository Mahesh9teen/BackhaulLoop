import { describe, expect, it } from "vitest";
import { cargoDistance, cargoPairConflict, checkCargoSafety } from "@/lib/cargo";
import { co2Avoided, PRICING, splitPrice } from "@/lib/economics";
import type { CargoProfile } from "@/lib/types";

const v = (...n: number[]) => n as unknown as CargoProfile;
const neutralVan = v(1, 1, 1, 1, 0, 0, 1, 1);
const neutralCargo = v(0, 0, 0, 0, 0, 0, 0, 0);

describe("cargo safety", () => {
  it("allows cargo a van can fully provide for", () => {
    expect(checkCargoSafety(neutralVan, v(1, 1, 1, 1, 0, 0, 1, 0)).ok).toBe(true);
  });

  it("blocks cargo when the van lacks a needed capability", () => {
    const result = checkCargoSafety(v(0.2, 1, 1, 1, 0, 0, 1, 1), v(1, 0, 0, 0, 0, 0, 0, 0));
    expect(result).toMatchObject({ ok: false, reason: "cargo_capability" });
    expect(result.detail).toContain("chill");
  });

  it("tolerates a small shortfall", () => {
    expect(checkCargoSafety(v(0.86, 1, 1, 1, 0, 0, 1, 1), v(1, 0, 0, 0, 0, 0, 0, 0)).ok).toBe(true);
  });

  it("blocks smelly cargo in a van whose goods absorb odours", () => {
    const result = checkCargoSafety(v(1, 1, 1, 1, 0, 0.9, 1, 1), v(0, 0, 0, 0, 0.9, 0, 0, 0));
    expect(result).toMatchObject({ ok: false, reason: "odor_conflict" });
  });

  it("blocks odour-sensitive cargo in a van with residue smells", () => {
    const result = checkCargoSafety(v(1, 1, 1, 1, 0.9, 0, 1, 1), v(0, 0, 0, 0, 0, 0.9, 0, 0));
    expect(result).toMatchObject({ ok: false, reason: "odor_conflict" });
  });

  it("detects conflicting pooled cargo in both directions", () => {
    const compost = v(0, 0, 0, 0, 0.95, 0, 0, 0);
    const florals = v(0, 0, 0, 0, 0, 0.9, 0, 0);
    expect(cargoPairConflict(compost, florals)).toBe(true);
    expect(cargoPairConflict(florals, compost)).toBe(true);
    expect(cargoPairConflict(florals, florals)).toBe(false);
  });

  it("computes the Euclidean distance pgvector's <-> uses", () => {
    expect(cargoDistance(neutralCargo, v(3, 4, 0, 0, 0, 0, 0, 0))).toBe(5);
    expect(cargoDistance(neutralVan, neutralVan)).toBe(0);
  });
});

describe("economics", () => {
  it("splits the surplus evenly between sender and driver", () => {
    const p = splitPrice(5, 1)!;
    expect(p.courierQuote).toBeCloseTo((PRICING.courierBaseUsd + PRICING.courierPerKmUsd * 5) / 0.7, 2);
    expect(p.senderSaves).toBeCloseTo(p.driverEarns, 1);
    expect(p.loopPrice + p.senderSaves).toBeCloseTo(p.courierQuote, 2);
    expect(p.loopPrice - p.driverEarns).toBeCloseTo(p.marginalCost, 2);
  });

  it("returns null when the detour costs more than a courier", () => {
    expect(splitPrice(0.1, 40)).toBeNull();
  });

  it("never reports negative CO2 savings", () => {
    expect(co2Avoided(5, 1)).toBeCloseTo(4 * PRICING.co2KgPerKm, 2);
    expect(co2Avoided(1, 6)).toBe(0);
  });
});
