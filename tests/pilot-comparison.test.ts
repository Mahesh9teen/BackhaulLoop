import { describe, expect, it } from "vitest";
import { summarizePilot, type PilotObservation } from "@/lib/pilotComparison";

const observation: PilotObservation = {
  id: "one", request_id: "request-one", alternative: "local_courier", baseline_basis: "invoice",
  baseline_cost_usd: 30, loop_cost_usd: 20, on_time: true, repeat_customer: false, source_ref: "PILOT-01",
};

describe("recorded pilot comparisons", () => {
  it("keeps quoted savings separate from invoice comparisons and weights total costs", () => {
    const result = summarizePilot([
      observation,
      { ...observation, id: "two", request_id: "request-two", baseline_cost_usd: 10, loop_cost_usd: 15, on_time: false, repeat_customer: true },
      { ...observation, id: "three", request_id: "request-three", baseline_basis: "quote", baseline_cost_usd: 100, loop_cost_usd: 10, on_time: null },
    ]);
    expect(result.invoiceCount).toBe(2);
    expect(result.invoiceDelta).toBe(5);
    expect(result.invoiceSavingRate).toBe(0.125);
    expect(result.quoteDelta).toBe(90);
    expect(result.onTimeRate).toBe(0.5);
    expect(result.deadlineCount).toBe(2);
    expect(result.repeatRate).toBeCloseTo(1 / 3);
  });

  it("reports absent evidence as unknown, not zero savings or perfect reliability", () => {
    const empty = summarizePilot([]);
    expect(empty.invoiceSavingRate).toBeNull();
    expect(empty.onTimeRate).toBeNull();
    expect(empty.repeatRate).toBeNull();
    expect(summarizePilot([{ ...observation, baseline_cost_usd: 0 }]).invoiceSavingRate).toBeNull();
  });

  it("preserves negative savings and zero cost without hiding losses", () => {
    expect(summarizePilot([{ ...observation, loop_cost_usd: 40 }]).invoiceSavingRate).toBeCloseTo(-1 / 3);
    expect(summarizePilot([{ ...observation, loop_cost_usd: 0 }]).invoiceDelta).toBe(30);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 100001])("rejects invalid recorded costs %s", (cost) => {
    expect(() => summarizePilot([{ ...observation, loop_cost_usd: cost }])).toThrow();
  });
});
