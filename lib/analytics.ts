import { formatDuration } from "./milestones";

/** Parsing and wording for the analytics page. The database does the counting; this only reads it defensively. */

export interface Corridor { from: string; to: string; loops: number; kg: number }
export interface Analytics {
  delivered: number; asSender: number; asDriver: number; kgMoved: number; cancelledByMe: number; cancelledByThem: number;
  byStatus: Record<string, number>;
  corridors: Corridor[];
  weekdays: number[];
  avgWaitSeconds: number | null; avgTransitSeconds: number | null; onPlanPct: number | null; timedLoops: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const maybe = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseCorridors(value: unknown): Corridor[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((c): Corridor[] => record(c) && typeof c.from === "string" && typeof c.to === "string" ? [{ from: c.from, to: c.to, loops: num(c.loops), kg: num(c.kg) }] : []);
}

export function parseAnalytics(value: unknown): Analytics | null {
  if (!record(value)) return null;
  const totals = record(value.totals) ? value.totals : {};
  const timing = record(value.timing) ? value.timing : {};
  const weekdays = Array.isArray(value.weekdays) ? value.weekdays.map(num).slice(0, 7) : [];
  while (weekdays.length < 7) weekdays.push(0);
  return {
    delivered: num(totals.delivered), asSender: num(totals.as_sender), asDriver: num(totals.as_driver), kgMoved: num(totals.kg_moved),
    cancelledByMe: num(totals.cancelled_by_me), cancelledByThem: num(totals.cancelled_by_them),
    byStatus: record(value.by_status) ? Object.fromEntries(Object.entries(value.by_status).map(([k, v]) => [k, num(v)])) : {},
    corridors: parseCorridors(value.corridors), weekdays,
    avgWaitSeconds: maybe(timing.avg_wait_seconds), avgTransitSeconds: maybe(timing.avg_transit_seconds), onPlanPct: maybe(timing.on_plan_pct), timedLoops: num(timing.timed_loops),
  };
}

export const hasActivity = (a: Analytics) => a.delivered > 0 || Object.values(a.byStatus).some((n) => n > 0);

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Bars scaled to the busiest day; an all-zero week stays flat rather than dividing by zero. */
export function weekdayBars(counts: readonly number[]): Array<{ label: string; count: number; pct: number }> {
  const max = Math.max(0, ...counts);
  return WEEKDAY_SHORT.map((label, i) => ({ label, count: counts[i] ?? 0, pct: max > 0 ? Math.round(((counts[i] ?? 0) / max) * 100) : 0 }));
}

export const busiestDay = (counts: readonly number[]): string | null => {
  const max = Math.max(0, ...counts);
  if (max === 0) return null;
  const days = WEEKDAY_SHORT.filter((_, i) => counts[i] === max);
  return days.length === 1 ? days[0] : null;
};

export const secondsLabel = (s: number | null) => (s === null ? "not enough data" : formatDuration(s));

const STATUS_LABELS: Record<string, string> = { pending: "Waiting for a match", proposed: "Proposed", accepted_by_both: "Confirmed", delivered: "Delivered", cancelled: "Cancelled" };
export const statusLabel = (status: string) => STATUS_LABELS[status] ?? status.replaceAll("_", " ");

/** Reliability: share of finished loops that were not cancelled by this business. Null until there is something to judge. */
export function followThroughPct(a: Analytics): number | null {
  const total = a.delivered + a.cancelledByMe;
  return total === 0 ? null : Math.round((a.delivered / total) * 100);
}
