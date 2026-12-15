import { describe, expect, it } from "vitest";
import { deliveryPlanTimes } from "@/lib/deliveryPlans";

describe("explicit delivery plan posting", () => {
  const now = Date.parse("2026-12-16T08:00:00Z");
  const dates = ["2026-12-16T09:00:00Z", "2026-12-16T10:00:00Z", "2026-12-16T11:00:00Z"];
  it("normalizes valid future windows and accepts exact end/deadline boundaries", () => {
    expect(deliveryPlanTimes(...dates as [string, string, string], now)).toEqual(dates.map((date) => new Date(date).toISOString()));
    expect(deliveryPlanTimes(dates[0], dates[1], dates[1], now)[2]).toBe(new Date(dates[1]).toISOString());
  });
  it.each([
    ["invalid", dates[1], dates[2]], [dates[0], dates[1], dates[0]], [dates[1], dates[0], dates[2]],
    ["2026-12-16T08:00:00Z", dates[1], dates[2]],
  ])("rejects invalid, inverted and expired windows", (start, end, due) => {
    expect(() => deliveryPlanTimes(start, end, due, now)).toThrow();
  });
});
