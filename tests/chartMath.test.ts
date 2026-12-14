import { describe, expect, it } from "vitest";
import { areaPath, donutSegments, formatCompact, formatUsd, niceMax, scaleLinear, smoothPath } from "@/lib/chartMath";

describe("chart math", () => {
  it("rounds axis maxima up to nice numbers", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(Number.NaN)).toBe(1);
    expect(niceMax(0.83)).toBe(1);
    expect(niceMax(32.6)).toBe(50);
    expect(niceMax(120)).toBe(200);
    expect(niceMax(900)).toBe(1000);
  });

  it("scales linearly and tolerates a zero-width domain", () => {
    const s = scaleLinear([0, 10], [100, 200]);
    expect(s(0)).toBe(100);
    expect(s(5)).toBe(150);
    expect(scaleLinear([3, 3], [0, 10])(3)).toBe(0);
  });

  it("builds smooth and area paths", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([[1, 2]])).toBe("M1 2");
    const d = smoothPath([[0, 10], [10, 0], [20, 10]]);
    expect(d.startsWith("M0 10 C")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
    expect(areaPath([[0, 10], [20, 10]], 50)).toMatch(/L20 50 L0 50 Z$/);
    expect(areaPath([], 50)).toBe("");
  });

  it("splits a donut proportionally and handles empty input", () => {
    const segs = donutSegments([75, 25], 10, 0);
    const c = 2 * Math.PI * 10;
    expect(segs[0].fraction).toBe(0.75);
    expect(segs[0].dash).toBeCloseTo(0.75 * c, 5);
    expect(segs[1].offset).toBeCloseTo(-0.75 * c, 5);
    expect(donutSegments([0, 0], 10).every((s) => s.dash === 0)).toBe(true);
  });

  it("formats currency and compact numbers", () => {
    expect(formatUsd(3.456)).toBe("$3.46");
    expect(formatCompact(12500)).toBe("12.5K");
  });
});
