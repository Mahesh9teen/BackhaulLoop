// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryTracking } from "@/components/account/DeliveryTracking";
import { LiveDeliveries } from "@/components/dashboard/LiveDeliveries";
import { describeLive, estimateDropoff, HANDLING_MINUTES } from "@/lib/liveStatus";
import { parseTrackingReport } from "@/lib/liveTracking";
import type { GeoPoint } from "@/lib/trackingEta";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), rows: vi.fn(), user: { id: "sender-1" } as { id: string } | null }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: mocks.rpc, from: () => ({ select: () => ({ eq: () => ({ limit: async () => mocks.rows() }) }) }) }),
}));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => ({ user: mocks.user }) }));

const at = (latitude: number, longitude: number): GeoPoint => ({ latitude, longitude });
const northKm = (base: GeoPoint, km: number) => at(base.latitude + km / 111.195, base.longitude);
const pickup = at(45.5, -122.67);
const dropoff = northKm(pickup, 6);

describe("estimateDropoff", () => {
  it("adds the pickup drive, loading time and the delivery drive before the goods are aboard", () => {
    const driver = northKm(pickup, -3);
    const est = estimateDropoff({ driver, pickup, dropoff, pickedUp: false, nowMs: 1_000_000 });
    // 3 km and 6 km straight, x1.3 for roads, at 30 km/h
    expect(est.toPickupMinutes).toBeCloseTo((3 * 1.3 / 30) * 60, 0);
    expect(est.toDropoffMinutes).toBeCloseTo((3 * 1.3 / 30) * 60 + HANDLING_MINUTES + (6 * 1.3 / 30) * 60, 0);
    expect(est.arriveAtMs).toBeCloseTo(1_000_000 + est.toDropoffMinutes * 60000, -2);
  });

  it("counts only the drive to the drop-off once the goods are aboard", () => {
    const est = estimateDropoff({ driver: northKm(pickup, 2), pickup, dropoff, pickedUp: true, nowMs: 0 });
    expect(est.toPickupMinutes).toBeNull();
    expect(est.toDropoffMinutes).toBeCloseTo((4 * 1.3 / 30) * 60, 0);
  });

  it("honours a different loading allowance", () => {
    const base = estimateDropoff({ driver: pickup, pickup, dropoff, pickedUp: false, nowMs: 0, handlingMinutes: 0 });
    const longer = estimateDropoff({ driver: pickup, pickup, dropoff, pickedUp: false, nowMs: 0, handlingMinutes: 12 });
    expect(longer.toDropoffMinutes - base.toDropoffMinutes).toBeCloseTo(12, 5);
  });
});

describe("describeLive", () => {
  const position = { latitude: northKm(pickup, -2).latitude, longitude: pickup.longitude, accuracy_m: 10, observed_at: "2026-12-22T10:00:00Z", recorded_at: "2026-12-22T10:00:00Z", expires_at: "2026-12-22T10:05:00Z", pickup_latitude: pickup.latitude, pickup_longitude: pickup.longitude, dropoff_latitude: dropoff.latitude, dropoff_longitude: dropoff.longitude };
  const ctx = { role: "sender" as const, pickedUp: false, nowMs: 0 };

  it("says nothing about a delivery that is not mutually accepted", () => {
    expect(describeLive({ active: false, position: null }, ctx)).toBeNull();
  });

  it("tracks live when a position is visible, heading to the pickup then the drop-off", () => {
    const heading = describeLive({ active: true, position, driverSharing: true }, ctx)!;
    expect(heading).toMatchObject({ state: "tracking", headline: "Driver is heading to the pickup" });
    expect(heading.estimate!.toPickupMinutes).not.toBeNull();
    expect(describeLive({ active: true, position }, { ...ctx, pickedUp: true })!.headline).toBe("Driver is on the way to the drop-off");
    expect(describeLive({ active: true, position }, { ...ctx, role: "driver" })!.headline).toBe("You are heading to the pickup");
  });

  it("tells a sender the driver is active when they cannot yet see the van, without implying a position", () => {
    const waiting = describeLive({ active: true, position: null, driverSharing: true }, ctx)!;
    expect(waiting).toMatchObject({ state: "waiting_turn", headline: "Driver is active", estimate: null });
    expect(waiting.detail).toContain("another stop first");
  });

  it("tells each party when nobody is sharing", () => {
    expect(describeLive({ active: true, position: null }, ctx)).toMatchObject({ state: "not_sharing", headline: "Driver has not started sharing location" });
    expect(describeLive({ active: true, position: null }, { ...ctx, role: "driver" })).toMatchObject({ state: "not_sharing", headline: "You are not sharing your location" });
  });
});

describe("parseTrackingReport driver_sharing", () => {
  it("reads the flag only when it is exactly true and otherwise leaves the report unchanged", () => {
    expect(parseTrackingReport({ active: true, position: null, driver_sharing: true })).toEqual({ active: true, position: null, driverSharing: true });
    expect(parseTrackingReport({ active: true, position: null, driver_sharing: "yes" })).toEqual({ active: true, position: null });
  });
});

describe("live delivery UI", () => {
  let root: Root, container: HTMLDivElement;
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); for (let i = 0; i < 4; i++) await flush(); };
  const fresh = (offsetMs = 0) => ({ observed_at: new Date(Date.now() + offsetMs).toISOString(), recorded_at: new Date(Date.now() + offsetMs).toISOString(), expires_at: new Date(Date.now() + 300000).toISOString() });

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.rpc.mockReset(); mocks.rows.mockReset(); mocks.user = { id: "sender-1" };
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

  it("lists each active delivery with the driver's state and time to drop, and hides everything else", async () => {
    mocks.rows.mockResolvedValue({ data: [
      { id: "r1", owner_id: "sender-1", zone_from: "Zone B", zone_to: "Zone E", handoff_pickup_key: null, estimated_delivery_at: null },
      { id: "r2", owner_id: "sender-1", zone_from: "Zone C", zone_to: "Zone D", handoff_pickup_key: null, estimated_delivery_at: "2026-12-22T15:30:00Z" },
      { id: "r3", owner_id: "someone-else", zone_from: "Zone A", zone_to: "Zone F", handoff_pickup_key: null, estimated_delivery_at: null },
    ], error: null });
    mocks.rpc.mockImplementation(async (_name: string, args: { p_request_id: string }) => {
      if (args.p_request_id === "r1") return { data: { active: true, driver_sharing: true, position: { latitude: northKm(pickup, -2).latitude, longitude: pickup.longitude, accuracy_m: 10, ...fresh(), pickup_latitude: pickup.latitude, pickup_longitude: pickup.longitude, dropoff_latitude: dropoff.latitude, dropoff_longitude: dropoff.longitude } }, error: null };
      if (args.p_request_id === "r2") return { data: { active: true, driver_sharing: true, position: null }, error: null };
      return { data: { active: false, position: null }, error: null };
    });
    await render(createElement(LiveDeliveries));
    const text = container.textContent ?? "";
    expect(text).toContain("Zone B → Zone E");
    expect(text).toMatch(/Pickup in about \d+ min · Drop-off in about \d+ min \(around/);
    expect(text).toContain("Driver is heading to the pickup");
    expect(text).toContain("Zone C → Zone D");
    expect(text).toContain("Driver is active");
    expect(text).toContain("Planned drop-off around");
    expect(text).not.toContain("Zone A → Zone F");
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("renders nothing for a signed-out visitor, with no deliveries, or when the lookup fails", async () => {
    mocks.user = null;
    await render(createElement(LiveDeliveries));
    expect(container.textContent).toBe("");
    mocks.user = { id: "sender-1" };
    mocks.rows.mockResolvedValue({ data: [], error: null });
    await render(createElement(LiveDeliveries));
    expect(container.textContent).toBe("");
    mocks.rows.mockRejectedValue(new Error("offline"));
    await render(createElement(LiveDeliveries));
    expect(container.textContent).toBe("");
  });

  it("tells a sender that an active driver is on another stop first, and shows the drop-off time once visible", async () => {
    mocks.rpc.mockResolvedValue({ data: { active: true, driver_sharing: true, position: null }, error: null });
    await render(createElement(DeliveryTracking, { id: "r1", driver: false }));
    expect(container.textContent).toContain("active and sharing location, but is on another stop first");

    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.rpc.mockResolvedValue({ data: { active: true, driver_sharing: true, position: { latitude: northKm(pickup, -2).latitude, longitude: pickup.longitude, accuracy_m: 10, ...fresh(), pickup_latitude: pickup.latitude, pickup_longitude: pickup.longitude, dropoff_latitude: dropoff.latitude, dropoff_longitude: dropoff.longitude } }, error: null });
    await render(createElement(DeliveryTracking, { id: "r1", driver: false }));
    expect(container.querySelector('[data-testid="dropoff-eta"]')!.textContent).toMatch(/Drop-off in about \d+ min · around \d{1,2}:\d{2}/);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(DeliveryTracking, { id: "r1", driver: false, pickedUp: true }));
    expect(container.querySelector('[data-testid="dropoff-eta"]')!.textContent).toMatch(/Arrives at the drop-off · around/);
  });
});
