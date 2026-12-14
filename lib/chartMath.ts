export type Pt = readonly [number, number];

/** Rounds a value up to a "nice" axis maximum (1, 2, 5 × 10^n). */
export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const f = value / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nice * base;
}

export function scaleLinear(domain: readonly [number, number], range: readonly [number, number]) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** Smooth cubic path through points (Catmull-Rom converted to Bézier). */
export function smoothPath(points: readonly Pt[], tension = 0.18): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0][0]} ${points[0][1]}`;
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) * tension, p1[1] + (p2[1] - p0[1]) * tension];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) * tension, p2[1] - (p3[1] - p1[1]) * tension];
    d += ` C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(p2[0])} ${r(p2[1])}`;
  }
  return d;
}

/** Closes a line path down to the baseline so it can be filled as an area. */
export function areaPath(points: readonly Pt[], baselineY: number, tension?: number): string {
  if (points.length === 0) return "";
  const last = points[points.length - 1];
  return `${smoothPath(points, tension)} L${last[0]} ${baselineY} L${points[0][0]} ${baselineY} Z`;
}

export interface DonutSegment {
  value: number;
  fraction: number;
  dash: number;
  gap: number;
  offset: number;
}

/** Stroke-dasharray values for a donut built from circles with the given radius. */
export function donutSegments(values: readonly number[], radius: number, gapPx = 4): DonutSegment[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  const c = 2 * Math.PI * radius;
  if (total <= 0) return values.map((value) => ({ value, fraction: 0, dash: 0, gap: c, offset: 0 }));
  let acc = 0;
  return values.map((value) => {
    const fraction = Math.max(0, value) / total;
    const len = fraction * c;
    const dash = Math.max(0, len - (values.length > 1 ? gapPx : 0));
    const seg = { value, fraction, dash, gap: c - dash, offset: -acc };
    acc += len;
    return seg;
  });
}

const r = (n: number) => Math.round(n * 100) / 100;

export const formatUsd = (n: number) => `$${n.toFixed(2)}`;
export const formatCompact = (n: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
