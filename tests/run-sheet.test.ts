import { describe, expect, it } from "vitest";
import { geoUri, parseRunSheet, runSheetProgress, stopBlocker } from "@/lib/runSheet";

const stop = (over: Record<string, unknown> = {}) => ({
  sequence: 1, request_id: "r1", stage: "pickup", eta: "2026-12-16T09:00:00Z", done_at: "2026-12-16T09:10:00Z", zone: "Zone B", issue: null,
  status: "accepted_by_both", payload_kg: 10, unlocked: true, completed: false, state: "next",
  latitude: 47.6, longitude: -122.4, handling_note: "Keep upright", loading_required: true, loading_checked: false, recipient_code_required: false, ...over,
});
const sheet = (stops: unknown[], next: unknown = { request_id: "r1", stage: "pickup" }) => ({
  leg_id: "l1", depart_at: "2026-12-16T08:00:00Z", status: "open", booking_locked: false, delivered_count: 2, next, stops,
});

describe("driver run-sheet parsing", () => {
  it("keeps exact data for accepted stops and drops it for locked proposals", () => {
    const parsed = parseRunSheet(sheet([
      stop(),
      stop({ sequence: 2, request_id: "r2", unlocked: false, state: "locked", status: "proposed", latitude: undefined, longitude: undefined, handling_note: undefined }),
    ]));
    expect(parsed.stops[0].exact).toMatchObject({ latitude: 47.6, handlingNote: "Keep upright", loadingRequired: true });
    expect(parsed.stops[1].exact).toBeNull();
    expect(parsed.next).toEqual({ requestId: "r1", stage: "pickup" });
    expect(parsed.deliveredCount).toBe(2);
  });

  it("never trusts coordinates on a locked stop even if the payload carries them", () => {
    expect(parseRunSheet(sheet([stop({ unlocked: false, state: "locked" })])).stops[0].exact).toBeNull();
  });

  it.each([
    [null], [{ stops: "nope" }], [sheet([stop({ stage: "teleport" })])], [sheet([stop({ state: "someday" })])], [sheet([stop({ payload_kg: "10" })])],
  ])("rejects a malformed run-sheet %#", (value) => {
    expect(() => parseRunSheet(value)).toThrow();
  });

  it("accepts an empty trip with no next stop", () => {
    expect(parseRunSheet(sheet([], null))).toMatchObject({ next: null, stops: [] });
  });
});

describe("run-sheet helpers", () => {
  it("counts progress over accepted stops only", () => {
    const parsed = parseRunSheet(sheet([stop({ completed: true, state: "done" }), stop({ sequence: 2, request_id: "r2" }), stop({ sequence: 3, request_id: "r3", unlocked: false, state: "locked" })]));
    expect(runSheetProgress(parsed)).toEqual({ done: 1, total: 2 });
  });

  it("builds a provider-neutral geo: link", () => {
    expect(geoUri(47.6, -122.4)).toBe("geo:47.6,-122.4?q=47.6,-122.4");
  });

  it("blocks locked stops and pickups that still need the loading checklist", () => {
    const [locked, needsCheck, ready, delivery] = parseRunSheet(sheet([
      stop({ unlocked: false, state: "locked" }), stop(), stop({ loading_checked: true }), stop({ stage: "delivery", loading_checked: false }),
    ])).stops;
    expect(stopBlocker(locked)).toContain("Both businesses must accept");
    expect(stopBlocker(needsCheck)).toContain("loading checklist");
    expect(stopBlocker(ready)).toBeNull();
    expect(stopBlocker(delivery)).toBeNull();
  });
});
