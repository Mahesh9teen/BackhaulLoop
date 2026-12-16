// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SharedTrackingView } from "@/components/track/SharedTrackingView";

const token = "b".repeat(64);
const clock = Date.parse("2026-12-16T12:00:00Z");
let root: Root, container: HTMLDivElement;
const fetchMock = vi.fn();
const body = (over: Record<string, unknown> = {}) => ({
  status: "in_transit", zone_from: "Zone B", zone_to: "Zone E", estimated_pickup_at: null, estimated_delivery_at: "2026-12-16T13:00:00Z",
  delivery_due_at: null, recipient_code_required: true, expires_at: "2026-12-19T12:00:00Z",
  position: { source: "trip", latitude: 47.6, longitude: -122.4, accuracy_m: 12, observed_at: new Date(clock).toISOString(), expires_at: new Date(clock + 300000).toISOString(), dropoff_latitude: 47.62, dropoff_longitude: -122.32 },
  ...over,
});
const render = async () => { await act(async () => root.render(createElement(SharedTrackingView, { token }))); };

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(clock); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => body() });
  window.location.hash = "";
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove(); vi.unstubAllGlobals(); vi.useRealTimers();
});

it("shows status, the van map and a code taken from the URL fragment, without ever sending the code to a server", async () => {
  window.location.hash = "#code=abcdef012345";
  await render();
  expect(container.textContent).toContain("On its way");
  expect(container.querySelector('svg[aria-label="Van position relative to your drop-off"]')).not.toBeNull();
  expect(container.textContent).toContain("abcd ef01 2345");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(`/api/track/${token}`);
  expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("abcdef012345");
});

it("explains a missing code instead of inventing one, and ignores a malformed fragment", async () => {
  window.location.hash = "#code=not-valid";
  await render();
  expect(container.textContent).toContain("The sender will give you a delivery code");
  expect(container.textContent).not.toContain("not-valid");
});

it("labels a stale van position and hides an expired one", async () => {
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body() });
  await render();
  await act(async () => { vi.setSystemTime(clock + 90000); await vi.advanceTimersByTimeAsync(15000); });
  expect(container.textContent).toContain("more than a minute old");
  await act(async () => { vi.setSystemTime(clock + 400000); await vi.advanceTimersByTimeAsync(15000); });
  expect(container.querySelector("svg")).toBeNull();
});

it("shows a neutral not-found state for invalid, expired or revoked links", async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ status: "not_found" }) });
  await render();
  expect(container.textContent).toContain("Link not found");
  expect(container.textContent).not.toContain("Your delivery code");
});

it("hides the delivery code once the delivery is complete", async () => {
  window.location.hash = "#code=abcdef012345";
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body({ status: "delivered", position: null }) });
  await render();
  expect(container.textContent).toContain("Delivered");
  expect(container.textContent).not.toContain("abcd ef01 2345");
});
