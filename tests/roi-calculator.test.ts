// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoiCalculator } from "@/components/dashboard/RoiCalculator";
import { StatementDocument } from "@/components/dashboard/StatementsView";
import { parseSnapshot } from "@/lib/statement";

// Count-up and chart animations need real Web Animations; the numbers themselves are what is under test.
vi.mock("@/components/charts/Charts", () => ({ AreaChart: () => null, BarChart: () => null, Sparkline: () => null }));
vi.mock("@/components/ui/AnimatedNumber", () => ({ AnimatedNumber: ({ value, format }: { value: number; format: (n: number) => string }) => format(value) }));

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const table = () => container.querySelector('table[aria-label="Economics of one loop"]')!.textContent ?? "";
async function drag(id: string, value: number) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("shows the per-loop economics under the published default fee and updates as the fee slider moves", async () => {
  await act(async () => root.render(createElement(RoiCalculator)));
  expect(container.textContent).toContain("ROI calculator");
  expect(container.textContent).toContain("Illustrative model, not a forecast");
  const before = table();
  expect(before).toContain("Platform fee");
  expect(container.querySelector("#roi-fee-rate")!.getAttribute("aria-valuetext")).toBe("15%");
  await drag("roi-fee-rate", 0.3);
  expect(container.querySelector("#roi-fee-rate")!.getAttribute("aria-valuetext")).toBe("30%");
  expect(table()).not.toBe(before);
  expect(container.textContent).toContain("Use the published schedule");
});

it("moves the split between sender and driver and can return to the published schedule", async () => {
  await act(async () => root.render(createElement(RoiCalculator)));
  await drag("roi-share", 1);
  expect(container.textContent).toContain("Paid by the sender: 100%");
  expect(container.textContent).toContain("by the driver: 0%");
  const reset = [...container.querySelectorAll("button")].find((b) => b.textContent === "Use the published schedule")!;
  await act(async () => reset.click());
  expect(container.textContent).toContain("Paid by the sender: 50%");
});

it("explains when there is no surplus to share instead of showing results", async () => {
  await act(async () => root.render(createElement(RoiCalculator)));
  await drag("roi-deliveryKm", 0.5);
  await drag("roi-addedKm", 20);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("no surplus");
  expect(container.querySelector('[aria-label="Monthly results"]')).toBeNull();
});

it("renders a statement with fees, the pay/receive totals and the not-an-invoice notes", async () => {
  const snapshot = parseSnapshot({
    business_name: "Hearth Sourdough", period_start: "2026-12-01", period_end: "2026-12-31", currency: "USD", final: true,
    lines: [{ date: "2026-12-10T09:30:00Z", reference: "ab12cd34ef", role: "sender", zone_from: "Zone B", zone_to: "Zone E", agreed_price_usd: 12, platform_fee_usd: 0.6, settlement_usd: 12.6, benchmark_usd: 18, net_benefit_usd: 5.4, fee_status: "charged" },
      { date: "2026-12-11T09:30:00Z", reference: "9900990099", role: "sender", zone_from: "Zone A", zone_to: "Zone C", agreed_price_usd: 8, platform_fee_usd: 0, settlement_usd: 8, benchmark_usd: 12, net_benefit_usd: 4, fee_status: "none" }],
    totals: { loops: 2, sender_loops: 2, driver_loops: 0, payable_usd: 20.6, receivable_usd: 0, platform_fees_usd: 0.6, net_benefit_usd: 9.4 },
    fee_schedules: [{ label: "Launch pilot", fee_rate: 0.15, sender_share: 0.5 }],
  });
  await act(async () => root.render(createElement(StatementDocument, { shown: { snapshot, number: "BHL-202612-ABC123-R1", issuedAt: "2026-12-31T00:00:00Z", hash: "abc123" } })));
  const text = container.textContent ?? "";
  expect(text).toContain("Statement BHL-202612-ABC123-R1");
  expect(text).toContain("Hearth Sourdough");
  expect(text).toContain("−$12.60");
  expect(text).toContain("none");
  expect(text).toContain("Payable $20.60");
  expect(text).toContain("Content hash (SHA-256): abc123");
  expect(text).toContain("not a tax invoice");
  expect(text).toContain("Launch pilot (15% of savings, sender pays 50%)");
  expect(container.querySelector(".statement-print")).not.toBeNull();
});
