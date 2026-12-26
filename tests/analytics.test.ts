// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalyticsPage } from "@/components/dashboard/AnalyticsPage";
import { busiestDay, followThroughPct, hasActivity, parseAnalytics, parseCorridors, secondsLabel, statusLabel, weekdayBars } from "@/lib/analytics";

const payload = {
  totals: { delivered: 4, as_sender: 3, as_driver: 1, kg_moved: 22, cancelled_by_me: 1, cancelled_by_them: 1 },
  by_status: { delivered: 4, cancelled: 2 },
  corridors: [{ from: "Zone A", to: "Zone E", loops: 2, kg: 15 }, { from: 1, to: "x" }],
  weekdays: [1, 0, 3, 0, 0, 0, 0],
  timing: { avg_wait_seconds: 1200, avg_transit_seconds: 1500, on_plan_pct: 75, timed_loops: 4 },
};

describe("analytics helpers", () => {
  it("reads the database payload and drops malformed rows", () => {
    const a = parseAnalytics(payload)!;
    expect(a).toMatchObject({ delivered: 4, asSender: 3, asDriver: 1, kgMoved: 22, cancelledByMe: 1, cancelledByThem: 1, onPlanPct: 75, timedLoops: 4 });
    expect(a.corridors).toEqual([{ from: "Zone A", to: "Zone E", loops: 2, kg: 15 }]);
    expect(a.byStatus).toEqual({ delivered: 4, cancelled: 2 });
  });
  it("tolerates missing or wrong-typed parts", () => {
    expect(parseAnalytics(null)).toBeNull();
    expect(parseAnalytics([])).toBeNull();
    const empty = parseAnalytics({ totals: "x", timing: null, weekdays: [5] })!;
    expect(empty.delivered).toBe(0);
    expect(empty.weekdays).toEqual([5, 0, 0, 0, 0, 0, 0]);
    expect(empty.avgWaitSeconds).toBeNull();
    expect(parseCorridors("nope")).toEqual([]);
  });
  it("scales weekday bars to the busiest day and survives an empty week", () => {
    expect(weekdayBars([1, 0, 3, 0, 0, 0, 0]).map((b) => b.pct)).toEqual([33, 0, 100, 0, 0, 0, 0]);
    expect(weekdayBars([0, 0, 0, 0, 0, 0, 0]).every((b) => b.pct === 0)).toBe(true);
    expect(busiestDay([1, 0, 3, 0, 0, 0, 0])).toBe("Wed");
    expect(busiestDay([2, 0, 2, 0, 0, 0, 0])).toBeNull();
    expect(busiestDay([0, 0, 0, 0, 0, 0, 0])).toBeNull();
  });
  it("words durations, statuses and follow-through honestly", () => {
    expect(secondsLabel(null)).toBe("not enough data");
    expect(secondsLabel(1200)).toBe("20 min");
    expect(statusLabel("accepted_by_both")).toBe("Confirmed");
    expect(statusLabel("some_new_state")).toBe("some new state");
    const a = parseAnalytics(payload)!;
    expect(followThroughPct(a)).toBe(80);
    expect(followThroughPct({ ...a, delivered: 0, cancelledByMe: 0 })).toBeNull();
    expect(hasActivity(a)).toBe(true);
    expect(hasActivity({ ...a, delivered: 0, byStatus: {} })).toBe(false);
  });
});

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/backend", () => ({ backend: () => ({ rpc: mocks.rpc }) }));
const account = vi.hoisted(() => ({ user: { id: "u1" }, ledger: [{ month: "2026-12-01", saved_usd: 12, earned_usd: 8, empty_km_cut: 3, co2_kg: 1, loops: 2 }] }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => account }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children }));
vi.mock("@/components/charts/Charts", () => ({ BarChart: () => createElement("div", { "data-testid": "bar-chart" }) }));
vi.mock("@/components/dashboard/Kpi", () => ({ Kpi: ({ label, delta }: { label: string; delta?: string }) => createElement("div", { "data-testid": "kpi" }, `${label}${delta ? ` (${delta})` : ""}`) }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async () => { await act(async () => root.render(createElement(AnalyticsPage))); for (let i = 0; i < 6; i++) await flush(); };
const text = () => container.textContent ?? "";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation(async (fn: string) => fn === "my_analytics" ? { data: payload, error: null } : { data: [{ from: "Zone A", to: "Zone E", loops: 4, kg: 53 }], error: null });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("AnalyticsPage", () => {
  it("asks the database in the browser's time zone and shows every section", async () => {
    await render();
    expect(mocks.rpc).toHaveBeenCalledWith("my_analytics", { p_tz: expect.any(String) });
    expect(mocks.rpc).toHaveBeenCalledWith("network_corridors");
    expect(text()).toContain("Loops delivered (3 sent · 1 driven)");
    expect(text()).toContain("Your busiest corridors");
    expect(text()).toContain("Zone A → Zone E");
    expect(text()).toContain("2 loops · 15 kg");
    expect(text()).toContain("Wed is your busiest day");
    expect(text()).toContain("20 min");
    expect(text()).toContain("75%");
    expect(text()).toContain("Delivered: 4");
    expect(text()).toContain("1 was cancelled by the other business");
    expect(text()).toContain("4 loops · 53 kg");
    expect(container.querySelector('[data-testid="bar-chart"]')).not.toBeNull();
  });
  it("shows a friendly empty state before any loop exists", async () => {
    mocks.rpc.mockImplementation(async (fn: string) => fn === "my_analytics" ? { data: { totals: {}, by_status: {} }, error: null } : { data: [], error: null });
    await render();
    expect(text()).toContain("No loops yet");
  });
  it("explains when the network has nothing safe to show, and still shows my own numbers if that call fails", async () => {
    mocks.rpc.mockImplementation(async (fn: string) => fn === "my_analytics" ? { data: payload, error: null } : { data: null, error: { message: "x" } });
    await render();
    expect(text()).toContain("Not enough network activity yet");
    expect(text()).toContain("Your busiest corridors");
  });
  it("reports a failure to load", async () => {
    mocks.rpc.mockImplementation(async () => ({ data: null, error: { message: "offline" } }));
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("rejects a response it cannot understand", async () => {
    mocks.rpc.mockImplementation(async (fn: string) => fn === "my_analytics" ? { data: "garbage", error: null } : { data: [], error: null });
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("not understood");
  });
});
