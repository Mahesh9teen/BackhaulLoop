export interface LoopRow {
  id: string;
  zoneFrom: string;
  zoneTo: string;
  payloadKg: number;
  addedKm: number;
  courier: number;
  loopPrice: number;
  saves: number;
  safety: number;
}

export type SortKey = "saves" | "loopPrice" | "payloadKg" | "addedKm" | "safety";
export type SortDir = "asc" | "desc";

export interface LoopFilter {
  query: string;
  /** Matches loops that start OR end in this zone; "all" disables the filter. */
  zone: string;
  minSaves: number;
  sort: SortKey;
  dir: SortDir;
}

export const DEFAULT_FILTER: LoopFilter = { query: "", zone: "all", minSaves: 0, sort: "saves", dir: "desc" };

export function matchesQuery(row: LoopRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    row.zoneFrom,
    row.zoneTo,
    `${row.zoneFrom} ${row.zoneTo}`,
    `${row.zoneFrom}→${row.zoneTo}`,
    `${row.payloadKg} kg`,
    row.loopPrice.toFixed(2),
    row.saves.toFixed(2),
  ]
    .join(" | ")
    .toLowerCase();
  return q.split(/\s+/).every((term) => haystack.includes(term));
}

export function filterSortLoops(rows: readonly LoopRow[], f: LoopFilter): LoopRow[] {
  const out = rows.filter(
    (r) =>
      matchesQuery(r, f.query) &&
      (f.zone === "all" || r.zoneFrom === f.zone || r.zoneTo === f.zone) &&
      r.saves >= f.minSaves,
  );
  const sign = f.dir === "asc" ? 1 : -1;
  // Safety is a distance: lower is safer, so "best first" for safety is ascending.
  return out.sort((a, b) => sign * (a[f.sort] - b[f.sort]) || a.id.localeCompare(b.id));
}

export function zonesOf(rows: readonly LoopRow[]): string[] {
  return [...new Set(rows.flatMap((r) => [r.zoneFrom, r.zoneTo]))].sort();
}

/** Value of the metric a KPI card selects, for each loop in departure order (cumulative). */
export type MetricKey = "saved" | "km" | "co2" | "loops";

export function cumulative(values: readonly number[]): number[] {
  return values.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);
}
