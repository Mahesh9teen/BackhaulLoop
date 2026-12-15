// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeliveryTracking } from "@/components/account/DeliveryTracking";
import type { DeliveryPosition } from "@/lib/liveTracking";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/backend", () => ({ backend: () => ({ rpc }) }));
const clock = Date.parse("2026-12-16T12:00:00Z");
let root: Root, container: HTMLDivElement, position: DeliveryPosition | null, active: boolean;
let fix: PositionCallback, gpsError: PositionErrorCallback;
const gps = { watchPosition: vi.fn(), clearWatch: vi.fn(), getCurrentPosition: vi.fn(() => { throw new Error("Unexpected one-off GPS collection"); }) };
const sample: GeolocationPosition = {
  coords: { latitude: 45.506, longitude: -122.67, accuracy: 12, altitude: null, altitudeAccuracy: null,
    heading: null, speed: null, toJSON: () => ({}) }, timestamp: clock, toJSON: () => ({}),
};
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(clock); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.stubGlobal("isSecureContext", true);
  vi.spyOn(navigator, "geolocation", "get").mockReturnValue(gps);
  gps.watchPosition.mockImplementation((success: PositionCallback, error: PositionErrorCallback) => { fix = success; gpsError = error; return 7; });
  gps.clearWatch.mockReset(); position = null; active = true;
  rpc.mockReset().mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "start_delivery_tracking") return { data: "session-a", error: null };
    if (name === "stop_delivery_tracking") { position = null; return { data: true, error: null }; }
    if (name === "publish_delivery_location") {
      position = { latitude: Number(args.p_latitude), longitude: Number(args.p_longitude), accuracy_m: Number(args.p_accuracy_m),
        observed_at: String(args.p_observed_at), recorded_at: new Date(clock).toISOString(), expires_at: new Date(clock + 300000).toISOString(),
        pickup_latitude: 45.5055, pickup_longitude: -122.68, dropoff_latitude: 45.5112, dropoff_longitude: -122.62 };
      return { data: new Date(clock + 300000).toISOString(), error: null };
    }
    if (name === "delivery_tracking_for_request") return { data: { active, position }, error: null };
    throw new Error(`Unexpected RPC ${name}`);
  });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});
const render = async (driver = true) => { await act(async () => root.render(createElement(DeliveryTracking, { id: "synthetic", driver }))); };
const click = async (text: string) => {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  if (!button) throw new Error(`Missing ${text}`);
  await act(async () => button.click());
};
const start = async () => {
  await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await click("Start sharing");
};

it("requires explicit driver consent, publishes private GPS and deletes the displayed point on Stop", async () => {
  await render();
  expect(container.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  expect(gps.watchPosition).not.toHaveBeenCalled();
  await start(); expect(gps.watchPosition).toHaveBeenCalledTimes(1);
  await act(async () => fix(sample));
  expect(container.textContent).toContain("Latitude 45.506000");
  expect(container.querySelector('svg[aria-label="Driver GPS position relative to pickup and drop-off"]')).not.toBeNull();
  expect(container.textContent).toContain("no external map service");
  await click("Stop sharing");
  expect(gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  expect(rpc).toHaveBeenCalledWith("stop_delivery_tracking", { p_request_id: "synthetic", p_session_id: null });
  expect(container.textContent).not.toContain("Latitude 45.506000");
});
it("makes the sender read-only and labels stale then expired GPS", async () => {
  await render(); await start(); await act(async () => fix(sample));
  await act(async () => root.render(createElement(DeliveryTracking, { id: "synthetic", driver: false })));
  // Replacing the driver's component legitimately revokes its session; supply a different driver's synthetic fix.
  position = { latitude: 45.506, longitude: -122.67, accuracy_m: 250, observed_at: new Date(clock).toISOString(),
    recorded_at: new Date(clock).toISOString(), expires_at: new Date(clock + 300000).toISOString(),
    pickup_latitude: 45.5055, pickup_longitude: -122.68, dropoff_latitude: 45.5112, dropoff_longitude: -122.62 };
  await act(async () => vi.advanceTimersByTimeAsync(60000));
  expect(container.querySelector("input")).toBeNull(); expect(container.querySelector("button")).toBeNull();
  expect(container.textContent).toContain("Stale location");
  expect(container.textContent).toContain("low accuracy");
  await act(async () => vi.advanceTimersByTimeAsync(240000));
  expect(container.textContent).not.toContain("Latitude");
});
it("stops on hidden pages and terminal status, with no automatic restart", async () => {
  await render(); await start();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(gps.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(gps.watchPosition).toHaveBeenCalledTimes(1);
  await click("Start sharing"); active = false;
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(gps.clearWatch).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("no longer mutually accepted");
});
it("surfaces denied GPS, failed publication and failed Stop without collecting in the background", async () => {
  await render(); await start();
  await act(async () => gpsError({ code: 1, message: "", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("permission denied");
  await click("Start sharing");
  rpc.mockImplementationOnce(async () => ({ data: null, error: { message: "write unavailable" } }));
  await act(async () => fix(sample));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("write unavailable");
  await click("Start sharing");
  rpc.mockImplementationOnce(async () => ({ data: null, error: { message: "stop unavailable" } }));
  await click("Stop sharing");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("stop unavailable");
  expect(gps.clearWatch).toHaveBeenCalledTimes(3);
});
it("clears cached GPS on refresh failure and exposes malformed backend reports", async () => {
  await render(); await start(); await act(async () => fix(sample));
  rpc.mockImplementationOnce(async () => ({ data: null, error: { message: "read unavailable" } }));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(container.textContent).not.toContain("Latitude");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("read unavailable");
  rpc.mockImplementationOnce(async () => ({ data: { active: true, position: { latitude: NaN } }, error: null }));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("coordinates");
});
it("rejects unsupported or insecure GPS before creating a sharing session", async () => {
  vi.stubGlobal("isSecureContext", false);
  await render(); await start();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("HTTPS");
  expect(rpc.mock.calls.some(([name]) => name === "start_delivery_tracking")).toBe(false);
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
  await act(async () => root.render(createElement(DeliveryTracking, { id: "unsupported", driver: true })));
  await click("Start sharing");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("not supported");
  await click("Stop sharing");
  expect(rpc).toHaveBeenCalledWith("stop_delivery_tracking", { p_request_id: "unsupported", p_session_id: null });
});
