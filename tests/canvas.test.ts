import { describe, expect, it } from "vitest";
import {
  clampView, createHistory, fitView, formatKm, gridStep, insertPoint, mapToScreen, movePoint, nearestOnPolyline, nearestPoint,
  pinchView, polylineLengthKm, pushHistory, redo, removePoint, routeIssue, scaleBar, screenToMap, snapPoint, undo, zoomAt, zoomLimits,
  type MapPt, type View,
} from "@/lib/canvas";

const size = { width: 800, height: 600 };
const view: View = fitView(size);
const limits = zoomLimits(view.scale);

describe("canvas view maths", () => {
  it("fits the whole 10 x 7.5 km map inside the viewport, centred", () => {
    const tl = mapToScreen(view, [0, 0]);
    const br = mapToScreen(view, [10, 7.5]);
    expect(tl[0]).toBeGreaterThanOrEqual(0);
    expect(tl[1]).toBeGreaterThanOrEqual(0);
    expect(br[0]).toBeLessThanOrEqual(size.width);
    expect(br[1]).toBeLessThanOrEqual(size.height);
    expect(tl[0] + br[0]).toBeCloseTo(size.width);
    expect(tl[1] + br[1]).toBeCloseTo(size.height);
  });

  it("converts between screen and map space both ways", () => {
    const p: MapPt = [3.2, 4.1];
    const back = screenToMap(view, mapToScreen(view, p));
    expect(back[0]).toBeCloseTo(3.2);
    expect(back[1]).toBeCloseTo(4.1);
  });

  it("zooms around the cursor: the map point under the cursor does not move", () => {
    const cursor: [number, number] = [230, 410];
    const before = screenToMap(view, cursor);
    const zoomed = zoomAt(view, 2.5, cursor, limits);
    const after = screenToMap(zoomed, cursor);
    expect(zoomed.scale).toBeCloseTo(view.scale * 2.5);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it("never zooms beyond the limits", () => {
    expect(zoomAt(view, 1000, [0, 0], limits).scale).toBeCloseTo(limits.max);
    expect(zoomAt(view, 0.0001, [0, 0], limits).scale).toBeCloseTo(limits.min);
  });

  it("keeps part of the map reachable when panning far away", () => {
    const far = clampView({ ...view, tx: -99999, ty: 99999 }, size, 80);
    const right = far.tx + 10 * far.scale;
    expect(right).toBeGreaterThanOrEqual(80);
    expect(far.ty).toBeLessThanOrEqual(size.height - 80);
  });

  it("pinch scales by finger distance and follows the centroid", () => {
    const pinched = pinchView(view, [300, 300], [400, 300], [250, 300], [450, 300], limits);
    expect(pinched.scale).toBeCloseTo(view.scale * 2);
    const anchored = screenToMap(view, [350, 300]);
    const now = mapToScreen(pinched, anchored);
    expect(now[0]).toBeCloseTo(350);
    expect(now[1]).toBeCloseTo(300);
  });
});

describe("canvas hit testing", () => {
  const route: MapPt[] = [[1, 1], [5, 1], [5, 5]];

  it("finds the vertex under the cursor with a pixel tolerance that does not depend on zoom", () => {
    const [sx, sy] = mapToScreen(view, route[1]);
    expect(nearestPoint(route, [sx + 4, sy - 3], view, 10)).toBe(1);
    expect(nearestPoint(route, [sx + 30, sy], view, 10)).toBe(-1);
    const zoomed = zoomAt(view, 6, [sx, sy], limits);
    const [zx, zy] = mapToScreen(zoomed, route[1]);
    expect(nearestPoint(route, [zx + 4, zy], zoomed, 10)).toBe(1);
  });

  it("finds the segment to split when grabbing the line between two vertices", () => {
    const [mx, my] = mapToScreen(view, [3, 1]);
    const hit = nearestOnPolyline(route, [mx, my + 4], view, 8);
    expect(hit?.segment).toBe(0);
    expect(hit?.point[0]).toBeCloseTo(3, 1);
    expect(hit?.point[1]).toBeCloseTo(1, 1);
    expect(nearestOnPolyline(route, [mx, my + 60], view, 8)).toBeNull();
  });
});

describe("canvas edits", () => {
  const route: MapPt[] = [[1, 1], [2, 1], [3, 1]];
  it("inserts, moves and removes points without mutating the original", () => {
    expect(insertPoint(route, 1, [1.5, 2])).toEqual([[1, 1], [1.5, 2], [2, 1], [3, 1]]);
    expect(movePoint(route, 2, [3, 4])[2]).toEqual([3, 4]);
    expect(removePoint(route, 0)).toEqual([[2, 1], [3, 1]]);
    expect(route).toEqual([[1, 1], [2, 1], [3, 1]]);
  });

  it("snaps to a grid", () => {
    expect(snapPoint([1.12, 2.38], 0.25)).toEqual([1, 2.5]);
  });
});

describe("canvas measuring", () => {
  it("measures a route in kilometres and rejects ones that are too short to post", () => {
    expect(polylineLengthKm([[0, 0], [3, 4]])).toBeCloseTo(5);
    expect(routeIssue([[1, 1]])).toMatch(/two points/);
    expect(routeIssue([[1, 1], [1.05, 1]])).toMatch(/100 m/);
    expect(routeIssue([[1, 1], [3, 1]])).toBeNull();
  });

  it("formats lengths and picks readable grid and scale-bar sizes", () => {
    expect(formatKm(0.42)).toBe("420 m");
    expect(formatKm(3.456)).toBe("3.46 km");
    expect(gridStep(40)).toBeGreaterThanOrEqual(0.5);
    expect(gridStep(400)).toBeLessThan(0.25);
    const bar = scaleBar(80);
    expect(bar.px).toBeGreaterThan(50);
    expect(bar.px).toBeLessThan(160);
  });
});

describe("undo / redo", () => {
  it("steps back and forward, drops redo on a new edit, and ignores no-op edits", () => {
    let h = createHistory(0);
    h = pushHistory(h, 1);
    h = pushHistory(h, 2);
    expect(pushHistory(h, 2)).toBe(h);
    h = undo(h);
    expect(h.present).toBe(1);
    h = redo(h);
    expect(h.present).toBe(2);
    h = undo(undo(h));
    expect(h.present).toBe(0);
    expect(undo(h)).toBe(h);
    h = pushHistory(h, 9);
    expect(h.future).toEqual([]);
    expect(redo(h)).toBe(h);
  });

  it("caps the history length", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 150; i++) h = pushHistory(h, i, 100);
    expect(h.past).toHaveLength(100);
  });
});
