import { MAP } from "./mapView";

/** A point in map space: kilometres east / south of the map's top-left corner (SVG orientation, y grows downward). */
export type MapPt = [number, number];
export type ScreenPt = [number, number];
export interface Size { width: number; height: number }
/** Maps map space to screen pixels: screen = map * scale + translate. */
export interface View { scale: number; tx: number; ty: number }
export interface ZoomLimits { min: number; max: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const mapToScreen = (v: View, p: readonly [number, number]): ScreenPt => [p[0] * v.scale + v.tx, p[1] * v.scale + v.ty];
export const screenToMap = (v: View, s: readonly [number, number]): MapPt => [(s[0] - v.tx) / v.scale, (s[1] - v.ty) / v.scale];

/** The view that shows the whole map centred inside `size` with `padding` pixels around it. */
export function fitView(size: Size, padding = 24, map = MAP): View {
  const scale = Math.max(1, Math.min((size.width - padding * 2) / map.width, (size.height - padding * 2) / map.height));
  return { scale, tx: (size.width - map.width * scale) / 2, ty: (size.height - map.height * scale) / 2 };
}

/** Zoom range relative to the fitted scale: out to 60 % of fit, in to 14x. */
export const zoomLimits = (fitScale: number): ZoomLimits => ({ min: fitScale * 0.6, max: fitScale * 14 });

/** Keeps the map from being dragged out of reach: at least `margin` px of it stays inside the viewport. */
export function clampView(view: View, size: Size, margin = 80, map = MAP): View {
  const w = map.width * view.scale;
  const h = map.height * view.scale;
  return {
    scale: view.scale,
    tx: clamp(view.tx, margin - w, size.width - margin),
    ty: clamp(view.ty, margin - h, size.height - margin),
  };
}

/** Zooms by `factor` while keeping the map point under `anchor` (a screen point) fixed, like Figma. */
export function zoomAt(view: View, factor: number, anchor: ScreenPt, limits: ZoomLimits): View {
  const scale = clamp(view.scale * factor, limits.min, limits.max);
  const k = scale / view.scale;
  return { scale, tx: anchor[0] - (anchor[0] - view.tx) * k, ty: anchor[1] - (anchor[1] - view.ty) * k };
}

export const panBy = (view: View, dx: number, dy: number): View => ({ ...view, tx: view.tx + dx, ty: view.ty + dy });

/** Two-finger gesture: scale by the change in finger distance, and follow the centroid. */
export function pinchView(start: View, a0: ScreenPt, b0: ScreenPt, a1: ScreenPt, b1: ScreenPt, limits: ZoomLimits): View {
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1;
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]) || 1;
  const c0: ScreenPt = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
  const c1: ScreenPt = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
  const anchored = screenToMap(start, c0);
  const scale = clamp(start.scale * (d1 / d0), limits.min, limits.max);
  return { scale, tx: c1[0] - anchored[0] * scale, ty: c1[1] - anchored[1] * scale };
}

// ---------------------------------------------------------------------------------------------
// Hit testing (all distances are in screen pixels so targets feel the same at every zoom level)
// ---------------------------------------------------------------------------------------------

/** Index of the point within `radiusPx` of the cursor (the closest one), or -1. */
export function nearestPoint(points: readonly MapPt[], cursor: ScreenPt, view: View, radiusPx: number): number {
  let best = -1;
  let bestDist = radiusPx;
  points.forEach((p, i) => {
    const s = mapToScreen(view, p);
    const d = Math.hypot(s[0] - cursor[0], s[1] - cursor[1]);
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

export interface SegmentHit {
  /** The new vertex belongs between points[segment] and points[segment + 1]. */
  segment: number;
  point: MapPt;
  distPx: number;
}

/** The closest spot on the polyline within `maxPx` of the cursor, used to insert a vertex by grabbing the line. */
export function nearestOnPolyline(points: readonly MapPt[], cursor: ScreenPt, view: View, maxPx: number): SegmentHit | null {
  let best: SegmentHit | null = null;
  for (let i = 0; i < points.length - 1; i++) {
    const a = mapToScreen(view, points[i]);
    const b = mapToScreen(view, points[i + 1]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : clamp(((cursor[0] - a[0]) * dx + (cursor[1] - a[1]) * dy) / lenSq, 0, 1);
    const foot: ScreenPt = [a[0] + t * dx, a[1] + t * dy];
    const distPx = Math.hypot(foot[0] - cursor[0], foot[1] - cursor[1]);
    if (distPx <= maxPx && (!best || distPx < best.distPx)) best = { segment: i, point: screenToMap(view, foot), distPx };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Editing operations (immutable)
// ---------------------------------------------------------------------------------------------

export const insertPoint = (points: readonly MapPt[], index: number, p: MapPt): MapPt[] => [...points.slice(0, index), p, ...points.slice(index)];
export const movePoint = (points: readonly MapPt[], index: number, p: MapPt): MapPt[] => points.map((q, i) => (i === index ? p : q));
export const removePoint = (points: readonly MapPt[], index: number): MapPt[] => points.filter((_, i) => i !== index);

export const clampToMap = (p: readonly [number, number], map = MAP): MapPt => [clamp(p[0], 0, map.width), clamp(p[1], 0, map.height)];

export function snapPoint(p: readonly [number, number], step: number): MapPt {
  return [Math.round(p[0] / step) * step, Math.round(p[1] / step) * step];
}

export const roundPt = (p: readonly [number, number], digits = 3): MapPt => {
  const f = 10 ** digits;
  return [Math.round(p[0] * f) / f, Math.round(p[1] * f) / f];
};

// ---------------------------------------------------------------------------------------------
// Measuring and labelling
// ---------------------------------------------------------------------------------------------

export function polylineLengthKm(points: readonly MapPt[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

export const distanceKm = (a: MapPt, b: MapPt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Why a route can't be posted yet, or null when it is valid (the database enforces the same 100 m minimum). */
export function routeIssue(points: readonly MapPt[]): string | null {
  if (points.length < 2) return "Add at least two points to trace a route.";
  if (polylineLengthKm(points) < 0.1) return "The route must be at least 100 m long.";
  return null;
}

export function formatKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`;
}

/** Grid spacing (km) that keeps lines at least `minPx` apart at the current zoom. */
export function gridStep(scale: number, minPx = 28): number {
  return [0.05, 0.1, 0.25, 0.5, 1, 2].find((s) => s * scale >= minPx) ?? 2;
}

/** A round scale-bar length and its width in pixels. */
export function scaleBar(scale: number, targetPx = 100): { km: number; px: number } {
  const choices = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5];
  const km = choices.reduce((best, c) => (Math.abs(c * scale - targetPx) < Math.abs(best * scale - targetPx) ? c : best), choices[0]);
  return { km, px: km * scale };
}

// ---------------------------------------------------------------------------------------------
// Undo / redo
// ---------------------------------------------------------------------------------------------

export interface History<T> { past: T[]; present: T; future: T[] }

export const createHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] });

export function pushHistory<T>(h: History<T>, next: T, limit = 100): History<T> {
  if (JSON.stringify(next) === JSON.stringify(h.present)) return h;
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}
