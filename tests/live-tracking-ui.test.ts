// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeliveryTimeline } from "@/components/account/DeliveryTimeline";
import { DeliveryTracking } from "@/components/account/DeliveryTracking";
import { EtaPanel } from "@/components/track/EtaPanel";
import { SharedTrackingView } from "@/components/track/SharedTrackingView";
import { StatusSteps } from "@/components/track/StatusSteps";
import type { GeoPoint } from "@/lib/trackingEta";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), row: vi.fn() }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({ rpc: mocks.rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mocks.row() }) }) }) }),
}));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async (node: Parameters<Root["render"]>[0]) => { await act(async () => root.render(node)); await flush(); };
const at = (latitude: number, longitude: number): GeoPoint => ({ latitude, longitude });
const dest = at(45.5, -122.67);
const northKm = (km: number) => at(45.5 + km / 111.195, -122.67);
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(label));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.rpc.mockReset();
  mocks.row.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EtaPanel", () => {
  it("shows time and distance away, an estimate disclaimer and route progress", async () => {
    await render(createElement(EtaPanel, { driver: northKm(6), destination: dest, towards: "the drop-off", progress: 0.4, plannedAt: "2026-12-22T11:00:00Z" }));
    const text = container.textContent ?? "";
    expect(text).toMatch(/about \d+ min away · 7\.8 km from the drop-off/);
    expect(text).toContain("not live traffic");
    expect(text).toContain("Planned arrival");
    expect(container.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("40");
  });

  it("announces approach and arrival", async () => {
    await render(createElement(EtaPanel, { driver: northKm(1.5), destination: dest, towards: "you" }));
    expect(container.textContent).toContain("Your driver is getting close.");
    await render(createElement(EtaPanel, { driver: northKm(0.02), destination: dest, towards: "you" }));
    expect(container.textContent).toContain("At you");
    expect(container.textContent).toContain("Your driver is at the drop-off.");
  });

  it("marks a stale position as last known", async () => {
    await render(createElement(EtaPanel, { driver: northKm(6), destination: dest, towards: "you", stale: true }));
    expect(container.textContent).toContain("Last known position.");
  });

  it("offers browser alerts only when asked, and alerts once when the driver gets closer while the tab is hidden", async () => {
    const notices: Array<{ title: string; body?: string }> = [];
    class FakeNotification {
      static permission = "default";
      static requestPermission = vi.fn(async () => { FakeNotification.permission = "granted"; return "granted"; });
      constructor(title: string, options?: { body?: string }) { notices.push({ title, body: options?.body }); }
    }
    vi.stubGlobal("Notification", FakeNotification);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { vibrate });

    await render(createElement(EtaPanel, { driver: northKm(8), destination: dest, towards: "you" }));
    expect(button("Alert me")).toBeUndefined();

    await render(createElement(EtaPanel, { driver: northKm(8), destination: dest, towards: "you", offerAlerts: true }));
    await act(async () => { button("Alert me")!.click(); });
    await flush();
    expect(button("Alerts on")!.getAttribute("aria-pressed")).toBe("true");
    expect(notices).toHaveLength(0);

    await render(createElement(EtaPanel, { driver: northKm(1.2), destination: dest, towards: "you", offerAlerts: true }));
    expect(notices).toEqual([{ title: "BackhaulLoop", body: "Your driver is getting close." }]);
    expect(vibrate).toHaveBeenCalledTimes(1);

    await render(createElement(EtaPanel, { driver: northKm(1.4), destination: dest, towards: "you", offerAlerts: true }));
    expect(notices).toHaveLength(1);
    await render(createElement(EtaPanel, { driver: northKm(0.3), destination: dest, towards: "you", offerAlerts: true }));
    expect(notices.map((n) => n.body)).toEqual(["Your driver is getting close.", "Your driver is arriving now."]);

    await act(async () => { button("Alerts on")!.click(); });
    await render(createElement(EtaPanel, { driver: northKm(0.02), destination: dest, towards: "you", offerAlerts: true }));
    expect(notices).toHaveLength(2);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("explains when the browser has blocked notifications", async () => {
    class Blocked { static permission = "denied"; static requestPermission = vi.fn(); }
    vi.stubGlobal("Notification", Blocked);
    await render(createElement(EtaPanel, { driver: northKm(8), destination: dest, towards: "you", offerAlerts: true }));
    await act(async () => { button("Alert me")!.click(); });
    await flush();
    expect(container.textContent).toContain("blocked in your browser settings");
    expect(button("Alert me")).toBeTruthy();
  });
});

describe("StatusSteps", () => {
  it("marks finished steps, the next step and the rest", async () => {
    await render(createElement(StatusSteps, { status: "in_transit" }));
    const states = [...container.querySelectorAll("li")].map((li) => li.getAttribute("data-state"));
    expect(states).toEqual(["done", "done", "current", "todo", "todo"]);
    expect(container.querySelector('[aria-current="step"]')!.textContent).toContain("On the way");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("completes every step when delivered and renders nothing for a cancelled delivery", async () => {
    await render(createElement(StatusSteps, { status: "delivered" }));
    expect([...container.querySelectorAll("li")].every((li) => li.getAttribute("data-state") === "done")).toBe(true);
    await render(createElement(StatusSteps, { status: "cancelled" }));
    expect(container.querySelector("ol")).toBeNull();
  });
});

describe("DeliveryTimeline", () => {
  const row = { handshake_status: "delivered", accepted_at: "2026-12-22T10:00:00Z", picked_up_at: "2026-12-22T10:30:00Z", delivered_at: "2026-12-22T11:12:00Z", estimated_pickup_at: null, estimated_delivery_at: "2026-12-22T11:00:00Z" };

  it("shows each stage, how long it took and the time taken against the plan", async () => {
    mocks.row.mockResolvedValue({ data: row, error: null });
    await render(createElement(DeliveryTimeline, { id: "r1" }));
    const text = container.textContent ?? "";
    expect(text).toContain("Loop confirmed");
    expect(text).toContain("took 30 min");
    expect(text).toContain("took 42 min");
    expect(text).toContain("Time taken: 42 min from pickup to delivery, 1 h 12 min from confirmation.");
    expect(text).toContain("12 min later than planned");
  });

  it("shows a running clock while waiting for pickup or in transit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T10:45:00Z"));
    mocks.row.mockResolvedValue({ data: { ...row, delivered_at: null }, error: null });
    await render(createElement(DeliveryTimeline, { id: "r1" }));
    expect(container.querySelector('[role="status"]')!.textContent).toBe("In transit for 15 min.");
    mocks.row.mockResolvedValue({ data: { ...row, picked_up_at: null, delivered_at: null }, error: null });
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(DeliveryTimeline, { id: "r2" }));
    expect(container.querySelector('[role="status"]')!.textContent).toBe("Waiting for pickup for 45 min.");
    vi.useRealTimers();
  });

  it("renders nothing for a loop with no stamps, or when the lookup fails", async () => {
    mocks.row.mockResolvedValue({ data: { ...row, accepted_at: null }, error: null });
    await render(createElement(DeliveryTimeline, { id: "r1" }));
    expect(container.querySelector('[data-testid="delivery-timeline"]')).toBeNull();
    mocks.row.mockRejectedValue(new Error("offline"));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(DeliveryTimeline, { id: "r3" }));
    expect(container.textContent).toBe("");
  });
});

describe("tracking pages show the ETA", () => {
  const livePosition = (now: number, driver: GeoPoint) => ({
    latitude: driver.latitude, longitude: driver.longitude, accuracy_m: 10, observed_at: new Date(now).toISOString(), recorded_at: new Date(now).toISOString(), expires_at: new Date(now + 300000).toISOString(),
    pickup_latitude: 45.45, pickup_longitude: -122.7, dropoff_latitude: dest.latitude, dropoff_longitude: dest.longitude,
  });

  it("tells a sender how far the driver is from the pickup, then the drop-off, with route progress", async () => {
    mocks.rpc.mockResolvedValue({ data: { active: true, position: livePosition(Date.now(), northKm(-3)) }, error: null });
    await render(createElement(DeliveryTracking, { id: "r1", driver: false }));
    expect(container.textContent).toMatch(/away · [\d.]+ (km|m) from the pickup/);
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.querySelector('svg[aria-label="Driver GPS position relative to pickup and drop-off"]')).not.toBeNull();
    expect(container.querySelector("button")).toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    await render(createElement(DeliveryTracking, { id: "r1", driver: false, pickedUp: true }));
    expect(container.textContent).toMatch(/away · [\d.]+ (km|m) from the drop-off/);
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull();
  });

  it("shows a recipient the progress rail, a live ETA and the opt-in alert, but no pickup", async () => {
    class FakeNotification { static permission = "default"; static requestPermission = vi.fn(); }
    vi.stubGlobal("Notification", FakeNotification);
    const now = Date.now();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
      status: "in_transit", zone_from: "Zone B", zone_to: "Zone E", estimated_delivery_at: null, delivery_due_at: null, recipient_code_required: false, expires_at: null,
      position: { source: "delivery", latitude: northKm(4).latitude, longitude: -122.67, accuracy_m: 10, observed_at: new Date(now).toISOString(), expires_at: new Date(now + 300000).toISOString(), dropoff_latitude: dest.latitude, dropoff_longitude: dest.longitude },
    }) })));
    await render(createElement(SharedTrackingView, { token: "a".repeat(64) }));
    for (let i = 0; i < 4; i++) await flush();
    expect(container.querySelector('[aria-current="step"]')!.textContent).toContain("On the way");
    expect(container.textContent).toMatch(/about \d+ min away · [\d.]+ km from you/);
    expect(button("Alert me when the driver is close")).toBeTruthy();
    expect(container.textContent).not.toContain("Pickup");
    expect(container.querySelector('svg[aria-label="Van position relative to your drop-off"]')).not.toBeNull();
  });
});
