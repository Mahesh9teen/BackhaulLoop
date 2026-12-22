import { describe, expect, it } from "vitest";
import { describeNotification as lambdaText } from "../functions/notification-dispatcher/message.mjs";
import { buildStages, describePlanDelta, formatDuration, parseMilestones, timeTaken } from "@/lib/milestones";
import { describeNotification, type AppNotification } from "@/lib/notifications";
import { completedSteps, TRACKING_STEPS, type SharedStatus } from "@/lib/sharedTracking";
import { appendTrail, arrivalLevel, bearingDeg, estimateEta, formatDistance, formatEta, haversineKm, levelIncreased, routeProgress, type GeoPoint } from "@/lib/trackingEta";
import { projectPoints } from "@/lib/trackingMap";

const at = (latitude: number, longitude: number): GeoPoint => ({ latitude, longitude });
const origin = at(45.5, -122.67);
const northKm = (km: number) => at(45.5 + km / 111.195, -122.67);

describe("distance, bearing and ETA", () => {
  it("measures real distances and compass bearings", () => {
    expect(haversineKm(origin, northKm(10))).toBeCloseTo(10, 1);
    expect(haversineKm(origin, origin)).toBe(0);
    expect(bearingDeg(origin, northKm(5))).toBeCloseTo(0, 0);
    expect(bearingDeg(origin, at(45.5, -122.5))).toBeCloseTo(90, 0);
    expect(bearingDeg(origin, at(45.4, -122.67))).toBeCloseTo(180, 0);
  });

  it("estimates minutes from road-adjusted distance and speed, and never divides by a tiny speed", () => {
    const eta = estimateEta(origin, northKm(10));
    expect(eta.straightKm).toBeCloseTo(10, 1);
    expect(eta.roadKm).toBeCloseTo(13, 0);
    expect(eta.minutes).toBeCloseTo(26, 0);
    expect(estimateEta(origin, northKm(10), { speedKph: 60 }).minutes).toBeCloseTo(13, 0);
    expect(estimateEta(origin, northKm(10), { speedKph: 0 }).minutes).toBeCloseTo((13 / 5) * 60, 0);
  });

  it("words the ETA and distance for people", () => {
    expect(formatEta(0.4)).toBe("less than a minute");
    expect(formatEta(7.4)).toBe("about 7 min");
    expect(formatEta(60)).toBe("about 1 h");
    expect(formatEta(95)).toBe("about 1 h 35 min");
    expect(formatEta(Number.NaN)).toBe("unknown");
    expect(formatDistance(0.234)).toBe("230 m");
    expect(formatDistance(0.001)).toBe("10 m");
    expect(formatDistance(3.456)).toBe("3.5 km");
    expect(formatDistance(-1)).toBe("unknown");
  });

  it("tracks progress along the pickup-to-drop-off line and clamps outside it", () => {
    const start = origin, end = northKm(10);
    expect(routeProgress(northKm(5), start, end)).toBeCloseTo(0.5, 2);
    expect(routeProgress(northKm(-3), start, end)).toBe(0);
    expect(routeProgress(northKm(14), start, end)).toBe(1);
    expect(routeProgress(at(45.55, -122.8), start, start)).toBe(0);
  });
});

describe("arrival alerts", () => {
  const level = (km: number) => arrivalLevel(estimateEta(origin, northKm(km)));

  it("steps from far to arrived as the van closes in", () => {
    expect([level(10), level(1.2), level(0.3), level(0.05)]).toEqual(["far", "soon", "arriving", "arrived"]);
  });

  it("only raises an alert when the level moves closer, so GPS wobble cannot re-fire it", () => {
    expect(levelIncreased("far", "soon")).toBe(true);
    expect(levelIncreased("soon", "arrived")).toBe(true);
    expect(levelIncreased("arriving", "soon")).toBe(false);
    expect(levelIncreased("arriving", "arriving")).toBe(false);
  });
});

describe("trail and map projection", () => {
  it("keeps a bounded trail and ignores positions that barely moved", () => {
    let trail: GeoPoint[] = [];
    trail = appendTrail(trail, origin);
    expect(appendTrail(trail, at(origin.latitude + 0.00001, origin.longitude))).toBe(trail);
    for (let i = 1; i <= 30; i++) trail = appendTrail(trail, northKm(i * 0.5));
    expect(trail).toHaveLength(20);
    expect(trail[trail.length - 1]).toEqual(northKm(15));
  });

  it("fits many points into the canvas and handles the empty and single cases", () => {
    expect(projectPoints([])).toEqual([]);
    const pts = projectPoints([[-122.67, 45.5], [-122.6, 45.55], [-122.7, 45.45], [-122.65, 45.52]]);
    expect(pts).toHaveLength(4);
    for (const [x, y] of pts) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(400); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(240); }
    expect(projectPoints([[-122.67, 45.5]])).toEqual([[200, 120]]);
  });
});

describe("milestones and time taken", () => {
  const row = { handshake_status: "delivered", accepted_at: "2026-12-22T10:00:00Z", picked_up_at: "2026-12-22T10:30:00Z", delivered_at: "2026-12-22T11:12:00Z", estimated_pickup_at: "2026-12-22T10:20:00Z", estimated_delivery_at: "2026-12-22T11:00:00Z" };

  it("reads a timeline row and rejects anything that is not one", () => {
    expect(parseMilestones(row)).toMatchObject({ acceptedAt: row.accepted_at, deliveredAt: row.delivered_at });
    expect(parseMilestones({ accepted_at: "not a date", picked_up_at: 5 })).toMatchObject({ acceptedAt: null, pickedUpAt: null });
    expect(() => parseMilestones(null)).toThrow();
    expect(() => parseMilestones([])).toThrow();
  });

  it("builds stages with how long each one took", () => {
    const stages = buildStages(parseMilestones(row));
    expect(stages.map((s) => [s.id, s.tookSeconds])).toEqual([["confirmed", null], ["picked_up", 1800], ["delivered", 2520]]);
    const early = buildStages(parseMilestones({ ...row, picked_up_at: null, delivered_at: null }));
    expect(early[1]).toMatchObject({ at: null, tookSeconds: null, plannedAt: row.estimated_pickup_at });
  });

  it("totals the time taken and compares it with the plan, ignoring impossible orderings", () => {
    expect(timeTaken(parseMilestones(row))).toEqual({ transitSeconds: 2520, totalSeconds: 4320, versusPlanSeconds: 720 });
    expect(timeTaken(parseMilestones({ ...row, picked_up_at: "2026-12-22T12:00:00Z" })).transitSeconds).toBeNull();
    expect(timeTaken(parseMilestones({ accepted_at: row.accepted_at }))).toEqual({ transitSeconds: null, totalSeconds: null, versusPlanSeconds: null });
  });

  it("describes a delivery against its plan", () => {
    expect(describePlanDelta(null)).toBeNull();
    expect(describePlanDelta(120)).toBe("About on plan");
    expect(describePlanDelta(720)).toBe("12 min later than planned");
    expect(describePlanDelta(-3700)).toBe("1 h 2 min earlier than planned");
  });

  it("formats durations from seconds up to days", () => {
    expect([0, 59, 60, 89, 3599, 3600, 3660, 86400, 90000, 172800].map(formatDuration)).toEqual(
      ["under a minute", "under a minute", "1 min", "1 min", "1 h", "1 h", "1 h 1 min", "1 d", "1 d 1 h", "2 d"]);
    expect(formatDuration(-1)).toBe("unknown");
  });
});

describe("notifications say how long things took", () => {
  const note = (kind: AppNotification["kind"], payload: Record<string, unknown>): AppNotification => ({
    id: "n", kind, requestId: "r", createdAt: "2026-12-22T11:00:00Z", read: false, zoneFrom: "Zone B", zoneTo: "Zone E", payload: { zone_from: "Zone B", zone_to: "Zone E", ...payload },
  });

  it("adds transit and total time to a delivery and wait time to a pickup", () => {
    expect(describeNotification(note("delivered", { transit_seconds: 2520, total_seconds: 4320 })).body)
      .toBe("Zone B → Zone E is complete and the savings ledger was credited. Transit took 42 min. 1 h 12 min from confirmation to delivery.");
    expect(describeNotification(note("pickup_recorded", { waited_seconds: 1800 })).body).toBe("Zone B → Zone E has been collected. Collected 30 min after the loop was confirmed.");
  });

  it("keeps the original wording for older notifications and ignores bad timing values", () => {
    expect(describeNotification(note("delivered", {})).body).toBe("Zone B → Zone E is complete and the savings ledger was credited.");
    expect(describeNotification(note("delivered", { transit_seconds: -5, total_seconds: "soon" })).body).toBe("Zone B → Zone E is complete and the savings ledger was credited.");
  });

  it("matches the email and push text exactly for every kind and duration", () => {
    for (const seconds of [0, 45, 90, 3000, 3600, 5400, 90000, 200000]) {
      for (const kind of ["delivered", "pickup_recorded"] as const) {
        const payload = { zone_from: "Zone B", zone_to: "Zone E", transit_seconds: seconds, total_seconds: seconds + 600, waited_seconds: seconds };
        expect(lambdaText({ kind, payload }), `${kind} ${seconds}`).toEqual(describeNotification(note(kind, payload)));
      }
    }
  });
});

describe("delivery progress steps", () => {
  it("maps each status to how many steps are complete", () => {
    const expected: Record<SharedStatus, number | null> = { awaiting_pickup: 1, in_transit: 2, awaiting_recipient_code: 3, delivered: TRACKING_STEPS.length, cancelled: null, not_active: null, not_found: null };
    for (const [status, done] of Object.entries(expected)) expect(completedSteps(status as SharedStatus), status).toBe(done);
  });
});
