export interface FeasibilityReport {
  checked: number;
  safeMatches: number;
  best: null | { courierQuote: number; loopPrice: number; senderSaves: number };
  rejections: Array<{ reason: string; count: number }>;
}

export interface RadarReport {
  count: number;
  potentialEarningsUsd: number;
  opportunities: Array<{ zoneFrom: string; zoneTo: string; payloadKg: number; driverEarns: number }>;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown, field: string) => {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`Preview field ${field} is invalid.`);
  return n;
};

export function parseFeasibility(value: unknown): FeasibilityReport {
  if (!record(value) || !Array.isArray(value.rejections)) throw new Error("No valid feasibility preview returned.");
  const b = value.best;
  return {
    checked: num(value.checked, "checked"), safeMatches: num(value.safe_matches, "safe_matches"),
    best: record(b) ? { courierQuote: num(b.courier_quote, "courier_quote"), loopPrice: num(b.loop_price, "loop_price"), senderSaves: num(b.sender_saves, "sender_saves") } : null,
    rejections: value.rejections.flatMap((r) => (record(r) && typeof r.reason === "string" ? [{ reason: r.reason, count: num(r.count, "count") }] : [])),
  };
}

export function parseRadar(value: unknown): RadarReport {
  if (!record(value) || !Array.isArray(value.opportunities)) throw new Error("No valid corridor radar returned.");
  return {
    count: num(value.count, "count"), potentialEarningsUsd: num(value.potential_earnings_usd, "potential_earnings_usd"),
    opportunities: value.opportunities.flatMap((o) => record(o) ? [{
      zoneFrom: String(o.zone_from), zoneTo: String(o.zone_to), payloadKg: num(o.payload_kg, "payload_kg"), driverEarns: num(o.driver_earns, "driver_earns"),
    }] : []),
  };
}

/** The same cache key for equal inputs, so identical edits never trigger a second preview. */
export const previewKey = (parts: ReadonlyArray<string | number | null | undefined>) => JSON.stringify(parts);
