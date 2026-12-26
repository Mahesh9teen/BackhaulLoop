// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptPage } from "@/components/dashboard/ReceiptPage";

const ID = "5f1c2d3e-aaaa-4bbb-8ccc-000000000001";
const mocks = vi.hoisted(() => ({ id: "" as string, row: vi.fn(), fee: vi.fn(), check: vi.fn(), print: vi.fn(), write: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.id ? { id: mocks.id } : {}) }));
vi.mock("@/lib/backend", () => ({
  backend: () => ({ from: (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (table === "delivery_requests" ? mocks.row() : table === "platform_fees" ? mocks.fee() : mocks.check()) }) }) }) }),
}));
const account = vi.hoisted(() => ({ user: { id: "sender-1" } }));
vi.mock("@/components/shell/AccountProvider", () => ({ useAccount: () => account }));
vi.mock("@/components/shell/RequireAuth", () => ({ RequireAuth: ({ children }: { children: unknown }) => children }));

let root: Root, container: HTMLDivElement;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async () => { await act(async () => root.render(createElement(ReceiptPage))); for (let i = 0; i < 6; i++) await flush(); };
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;

const delivered = { id: ID, zone_from: "Riverside", zone_to: "Old Town", payload_kg: 12, loop_price_usd: 10, handshake_status: "delivered", accepted_at: "2026-12-24T08:00:00Z",
  picked_up_at: "2026-12-24T09:00:00Z", delivered_at: "2026-12-24T09:45:00Z", estimated_pickup_at: null, estimated_delivery_at: null, handoff_pickup_key: "k", handoff_dropoff_key: "k2", owner_id: "sender-1" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.id = ID;
  mocks.row.mockResolvedValue({ data: delivered, error: null });
  mocks.fee.mockResolvedValue({ data: { state: "earned", sender_fee_usd: 0.6, driver_fee_usd: 0.4 }, error: null });
  mocks.check.mockResolvedValue({ data: { request_id: ID }, error: null });
  vi.stubGlobal("print", mocks.print);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: mocks.write.mockResolvedValue(undefined) }, configurable: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("ReceiptPage", () => {
  it("shows the receipt for a delivered loop, and prints or copies it", async () => {
    await render();
    expect(container.querySelector('[data-testid="receipt"]')).not.toBeNull();
    expect(text()).toContain("BHL-5F1C2D3E-20261224");
    expect(text()).toContain("Total you owe");
    expect(text()).toContain("$10.60");
    expect(text()).toContain("✓ Loading check done");
    await act(async () => button("Print / save as PDF").click());
    expect(mocks.print).toHaveBeenCalled();
    await act(async () => button("Copy as text").click());
    await flush();
    expect(mocks.write).toHaveBeenCalledWith(expect.stringContaining("delivery receipt BHL-5F1C2D3E-20261224"));
    expect(text()).toContain("Copied");
  });

  it("says so for a bad link, a loop you cannot see, and one not yet delivered", async () => {
    mocks.id = "not-a-uuid";
    await render();
    expect(text()).toContain("No receipt found");
    mocks.id = ID;
    mocks.row.mockResolvedValue({ data: null, error: null });
    await act(async () => root.unmount()); root = createRoot(container);
    await render();
    expect(text()).toContain("No receipt found");
    mocks.row.mockResolvedValue({ data: { ...delivered, handshake_status: "accepted_by_both" }, error: null });
    await act(async () => root.unmount()); root = createRoot(container);
    await render();
    expect(text()).toContain("Not delivered yet");
  });

  it("still shows the price when the fee lookup fails, and reports a failed load", async () => {
    mocks.fee.mockResolvedValue({ data: null, error: { message: "x" } });
    await render();
    expect(text()).toContain("You owe");
    mocks.row.mockResolvedValue({ data: null, error: { message: "offline" } });
    await act(async () => root.unmount()); root = createRoot(container);
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});
