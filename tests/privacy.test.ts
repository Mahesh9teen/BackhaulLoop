import { describe, expect, it } from "vitest";
import { requests } from "@/lib/demoData";
import { canSeeExact, viewRequest, type Handshake } from "@/lib/privacy";

const request = requests.find((r) => r.id === "req-bread-to-cafe")!; // owner: hearth-sourdough
const zones = { zoneFrom: "Zone B", zoneTo: "Zone E" };
const pending: Handshake = { senderAccepted: false, driverAccepted: false, matchedDriverId: "roast-lab" };

describe("blind privacy handshake (mirrors the RLS policy)", () => {
  it("always shows the owner their own request", () => {
    expect(canSeeExact("hearth-sourdough", request, pending)).toBe(true);
  });

  it("hides exact data from rivals and signed-out visitors", () => {
    expect(canSeeExact("urban-greens", request, pending)).toBe(false);
    expect(canSeeExact(null, request, pending)).toBe(false);
  });

  it("keeps the matched driver locked until BOTH sides accept", () => {
    expect(canSeeExact("roast-lab", request, { ...pending, driverAccepted: true })).toBe(false);
    expect(canSeeExact("roast-lab", request, { ...pending, senderAccepted: true })).toBe(false);
    expect(canSeeExact("roast-lab", request, { ...pending, senderAccepted: true, driverAccepted: true })).toBe(true);
  });

  it("never unlocks for a driver who is not the matched one", () => {
    const both = { ...pending, senderAccepted: true, driverAccepted: true };
    expect(canSeeExact("urban-greens", request, both)).toBe(false);
  });

  it("returns only zone labels while locked", () => {
    const view = viewRequest("urban-greens", request, zones, pending);
    expect(view).toEqual({ id: request.id, zoneFrom: "Zone B", zoneTo: "Zone E", payloadKg: 18, exact: null });
    expect(JSON.stringify(view)).not.toContain("Corner");
  });

  it("returns exact addresses once unlocked", () => {
    const view = viewRequest("hearth-sourdough", request, zones, pending);
    expect(view.exact?.dropoffLabel).toBe("Corner Café, Eastside");
  });
});
