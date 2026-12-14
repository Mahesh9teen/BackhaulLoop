import { describe, expect, it } from "vitest";
import { offsetKm } from "@/lib/geo";
import { pathFor, project, unproject } from "@/lib/mapView";
import { lineWkt, parsePoint, pointWkt, vectorLiteral } from "@/lib/wkt";
import { CARGO_PRESETS, VEHICLE_PRESETS } from "@/lib/presets";
import type { CargoProfile } from "@/lib/types";

describe("wkt helpers", () => {
  it("writes EWKT for points and lines", () => {
    expect(pointWkt([-122.68, 45.5])).toBe("SRID=4326;POINT(-122.68 45.5)");
    expect(lineWkt([[-122.7, 45.5], [-122.6, 45.6]])).toBe("SRID=4326;LINESTRING(-122.7 45.5, -122.6 45.6)");
  });

  it("writes a pgvector literal and rejects malformed profiles", () => {
    expect(vectorLiteral([0, 0.5, 1, 0, 0, 0, 0, 0])).toBe("[0,0.5,1,0,0,0,0,0]");
    expect(() => vectorLiteral([1, 2, 3] as unknown as CargoProfile)).toThrow();
    expect(() => vectorLiteral([2, 0, 0, 0, 0, 0, 0, 0])).toThrow();
  });

  it("parses points from WKT and GeoJSON, and rejects garbage", () => {
    expect(parsePoint("SRID=4326;POINT(-122.68 45.5)")).toEqual([-122.68, 45.5]);
    expect(parsePoint({ type: "Point", coordinates: [-122.6, 45.5] })).toEqual([-122.6, 45.5]);
    expect(parsePoint("nonsense")).toBeNull();
    expect(parsePoint({ coordinates: ["a", "b"] })).toBeNull();
    expect(parsePoint(null)).toBeNull();
  });

  it("ships a valid 8-dimension vector for every preset", () => {
    for (const p of [...Object.values(VEHICLE_PRESETS), ...Object.values(CARGO_PRESETS)]) {
      expect(() => vectorLiteral(p.profile)).not.toThrow();
    }
  });
});

describe("mapView", () => {
  it("projects with north up and round-trips through unproject", () => {
    const [x, y] = project(offsetKm(3, 2));
    expect(x).toBeCloseTo(3, 2);
    expect(y).toBeCloseTo(5.5, 2);
    const back = unproject(x, y);
    expect(back[0]).toBeCloseTo(offsetKm(3, 2)[0], 4);
    expect(back[1]).toBeCloseTo(offsetKm(3, 2)[1], 4);
  });

  it("clamps clicks outside the map window", () => {
    expect(unproject(-5, 99)).toEqual(offsetKm(0, 0));
    expect(unproject(99, -5)).toEqual(offsetKm(10, 7.5));
  });

  it("builds an SVG path", () => {
    expect(pathFor([offsetKm(1, 1), offsetKm(2, 2)])).toMatch(/^M1 6\.5 L2 5\.5$/);
  });
});
