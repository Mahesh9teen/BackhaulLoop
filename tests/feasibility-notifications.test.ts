import { describe, expect, it } from "vitest";
import { describeReason } from "@/lib/matchReasons";
import { parseFeasibility, parseRadar, previewKey } from "@/lib/feasibility";
import { describeNotification, parseNotifications, unreadCount } from "@/lib/notifications";

describe("feasibility preview and radar parsing", () => {
  const best = { courier_quote: "20", loop_price: 12, sender_saves: 8 };

  it("parses a feasible preview, coercing numeric strings from the database", () => {
    const report = parseFeasibility({ checked: 3, safe_matches: 2, best, rejections: [{ reason: "capacity", count: 1 }] });
    expect(report.best).toEqual({ courierQuote: 20, loopPrice: 12, senderSaves: 8 });
    expect(report.rejections).toEqual([{ reason: "capacity", count: 1 }]);
  });

  it("represents no safe trip as a null best match with explained rejections", () => {
    expect(parseFeasibility({ checked: 2, safe_matches: 0, best: null, rejections: [{ reason: "backtracking", count: 2 }, { nonsense: true }] }))
      .toMatchObject({ safeMatches: 0, best: null, rejections: [{ reason: "backtracking", count: 2 }] });
    expect(describeReason("backtracking")).toBe("Pickup/drop-off would backtrack");
    expect(describeReason("brand_new_reason")).toBe("brand_new_reason");
  });

  it("rejects malformed reports instead of rendering partial data", () => {
    expect(() => parseFeasibility(null)).toThrow();
    expect(() => parseFeasibility({ checked: "many", safe_matches: 0, best: null, rejections: [] })).toThrow();
    expect(() => parseRadar({ count: 1 })).toThrow();
  });

  it("parses zone-level radar opportunities", () => {
    expect(parseRadar({ count: 1, potential_earnings_usd: "4.5", opportunities: [{ zone_from: "Zone A", zone_to: "Zone C", payload_kg: 10, driver_earns: 5 }] }))
      .toEqual({ count: 1, potentialEarningsUsd: 4.5, opportunities: [{ zoneFrom: "Zone A", zoneTo: "Zone C", payloadKg: 10, driverEarns: 5 }] });
  });

  it("derives identical keys for identical inputs", () => {
    expect(previewKey(["a", 1, null])).toBe(previewKey(["a", 1, null]));
    expect(previewKey(["a", 1, null])).not.toBe(previewKey(["a", 2, null]));
  });
});

describe("notifications", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "n1", kind: "loop_proposed", request_id: "r1", created_at: "2026-12-16T09:00:00Z", read_at: null,
    payload: { zone_from: "Zone B", zone_to: "Zone E", role: "driver", instant: true }, ...over,
  });

  it("parses rows, skipping malformed or unknown kinds", () => {
    const parsed = parseNotifications([row(), row({ id: "n2", kind: "mystery" }), null, row({ id: "n3", read_at: "2026-12-16T09:05:00Z" })]);
    expect(parsed.map((n) => n.id)).toEqual(["n1", "n3"]);
    expect(unreadCount(parsed)).toBe(1);
    expect(() => parseNotifications({})).toThrow();
  });

  it("explains each event in terms of zones and the acting role", () => {
    const [driver, sender] = parseNotifications([row(), row({ id: "n2", payload: { zone_from: "Zone B", zone_to: "Zone E", role: "sender" } })]);
    expect(describeNotification(driver)).toMatchObject({ title: "A delivery was proposed on your trip" });
    expect(describeNotification(driver).body).toContain("Matched instantly");
    expect(describeNotification(sender).title).toBe("A trip was matched to your delivery");
    const [cancelled, accepted] = parseNotifications([row({ kind: "cancelled", payload: { reason: "Van broke down" } }), row({ id: "n4", kind: "loop_accepted", payload: { by: "driver" } })]);
    expect(describeNotification(cancelled).body).toContain("Van broke down");
    expect(describeNotification(accepted).title).toBe("The driver accepted");
  });
});
