import { describe, expect, it } from "vitest";
import { haversineMeters, locateOnRoute, offsetKm, routeLengthMeters, toOffsetKm } from "@/lib/geo";
import { zoneFor, ZONES } from "@/lib/zones";

const eastRoute = [offsetKm(0, 0), offsetKm(2, 0), offsetKm(4, 0)];

describe("geo", () => {
  it("round-trips kilometre offsets", () => {
    const [east, north] = toOffsetKm(offsetKm(3.2, 1.7));
    expect(east).toBeCloseTo(3.2, 2);
    expect(north).toBeCloseTo(1.7, 2);
  });

  it("measures distance and route length", () => {
    expect(haversineMeters(offsetKm(0, 0), offsetKm(3, 4))).toBeCloseTo(5000, -1);
    expect(routeLengthMeters(eastRoute)).toBeCloseTo(4000, -1);
  });

  it("locates a point's offset and position along the route (ST_LineLocatePoint)", () => {
    const loc = locateOnRoute(eastRoute, offsetKm(1, 0.5));
    expect(loc.distanceM).toBeCloseTo(500, -1);
    expect(loc.fraction).toBeCloseTo(0.25, 2);
  });

  it("clamps points beyond either end to the route ends", () => {
    expect(locateOnRoute(eastRoute, offsetKm(-1, 0)).fraction).toBe(0);
    expect(locateOnRoute(eastRoute, offsetKm(6, 0)).fraction).toBe(1);
  });

  it("rejects degenerate routes", () => {
    expect(() => locateOnRoute([offsetKm(0, 0)], offsetKm(1, 1))).toThrow();
    expect(() => locateOnRoute([offsetKm(1, 1), offsetKm(1, 1)], offsetKm(0, 0))).toThrow();
  });
});

describe("zones", () => {
  it("labels a point with its nearest anonymised zone", () => {
    for (const zone of ZONES) expect(zoneFor(zone.center)).toBe(zone.label);
    expect(zoneFor(offsetKm(7.2, 5.4))).toBe("Zone F");
  });
});
