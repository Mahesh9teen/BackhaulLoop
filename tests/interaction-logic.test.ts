import { describe, expect, it } from "vitest";
import { fuzzyScore, rankItems } from "@/lib/fuzzy";
import { cumulative, DEFAULT_FILTER, filterSortLoops, matchesQuery, zonesOf, type LoopRow } from "@/lib/loopTable";

const row = (over: Partial<LoopRow>): LoopRow => ({
  id: "a", zoneFrom: "Zone B", zoneTo: "Zone E", payloadKg: 18, addedKm: 1.4, courier: 20, loopPrice: 12, saves: 8, safety: 0.8, ...over,
});

describe("fuzzy search", () => {
  it("matches contiguous text above scattered subsequences", () => {
    const contiguous = fuzzyScore("sim", "Live simulator")!;
    const scattered = fuzzyScore("sim", "Savings items")!;
    expect(contiguous).toBeGreaterThan(scattered);
  });

  it("rejects non-matches and treats an empty query as a match", () => {
    expect(fuzzyScore("zzz", "Overview")).toBeNull();
    expect(fuzzyScore("", "Overview")).toBe(0);
    expect(fuzzyScore("ovw", "Overview")).not.toBeNull();
  });

  it("prefers word starts and exact matches", () => {
    expect(fuzzyScore("fleet", "Fleet DNA")!).toBeGreaterThan(fuzzyScore("leet", "Fleet DNA")!);
    expect(fuzzyScore("ledger", "ledger")!).toBeGreaterThan(fuzzyScore("ledger", "savings ledger")!);
  });

  it("ranks by label first, then keywords, keeps order for empty queries", () => {
    const items = [
      { label: "Savings ledger", keywords: ["money", "history"] },
      { label: "Live simulator", keywords: ["demo", "match"] },
      { label: "Fleet DNA", keywords: ["vehicle"] },
    ];
    expect(rankItems(items, "").map((i) => i.label)).toEqual(items.map((i) => i.label));
    expect(rankItems(items, "vehicle")[0].label).toBe("Fleet DNA");
    expect(rankItems(items, "led")[0].label).toBe("Savings ledger");
    expect(rankItems(items, "qqq")).toHaveLength(0);
  });
});

describe("loop table filtering", () => {
  const rows = [
    row({ id: "1", zoneFrom: "Zone C", zoneTo: "Zone D", saves: 7.84, payloadKg: 14, safety: 0.66, addedKm: 0.3 }),
    row({ id: "2", zoneFrom: "Zone E", zoneTo: "Zone B", saves: 8.23, payloadKg: 12, safety: 1.05, addedKm: 0.3 }),
    row({ id: "3", zoneFrom: "Zone B", zoneTo: "Zone E", saves: 8.58, payloadKg: 18, safety: 0.84, addedKm: 1.4 }),
  ];

  it("searches by zone, payload and price terms (all terms must match)", () => {
    expect(matchesQuery(rows[0], "zone c")).toBe(true);
    expect(matchesQuery(rows[0], "18 kg")).toBe(false);
    expect(matchesQuery(rows[2], "zone b e")).toBe(true);
    expect(matchesQuery(rows[0], "   ")).toBe(true);
  });

  it("filters by zone (either end) and minimum savings", () => {
    expect(filterSortLoops(rows, { ...DEFAULT_FILTER, zone: "Zone B" }).map((r) => r.id).sort()).toEqual(["2", "3"]);
    expect(filterSortLoops(rows, { ...DEFAULT_FILTER, minSaves: 8 }).map((r) => r.id)).toEqual(["3", "2"]);
  });

  it("sorts ascending and descending, with a stable tiebreak", () => {
    expect(filterSortLoops(rows, { ...DEFAULT_FILTER, sort: "saves", dir: "desc" }).map((r) => r.id)).toEqual(["3", "2", "1"]);
    expect(filterSortLoops(rows, { ...DEFAULT_FILTER, sort: "safety", dir: "asc" }).map((r) => r.id)).toEqual(["1", "3", "2"]);
    expect(filterSortLoops(rows, { ...DEFAULT_FILTER, sort: "addedKm", dir: "asc" }).map((r) => r.id)).toEqual(["1", "2", "3"]);
  });

  it("does not mutate its input and lists unique zones", () => {
    const copy = [...rows];
    filterSortLoops(rows, DEFAULT_FILTER);
    expect(rows).toEqual(copy);
    expect(zonesOf(rows)).toEqual(["Zone B", "Zone C", "Zone D", "Zone E"]);
  });

  it("builds running totals", () => {
    expect(cumulative([1, 2, 3])).toEqual([1, 3, 6]);
    expect(cumulative([])).toEqual([]);
  });
});
