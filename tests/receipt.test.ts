import { describe, expect, it } from "vitest";
import { buildReceipt, receiptNumber, receiptText, type ReceiptRow } from "@/lib/receipt";

const row = (over: Partial<ReceiptRow> = {}): ReceiptRow => ({
  id: "5f1c2d3e-aaaa-bbbb-cccc-000000000001", zone_from: "Riverside", zone_to: "Old Town", payload_kg: 12, loop_price_usd: 10,
  handshake_status: "delivered", accepted_at: "2026-12-24T08:00:00Z", picked_up_at: "2026-12-24T09:00:00Z", delivered_at: "2026-12-24T09:45:00Z",
  estimated_pickup_at: null, estimated_delivery_at: null, handoff_pickup_key: "handoffs/x/pickup-a.jpg", handoff_dropoff_key: null, owner_id: "sender-1", ...over,
});
const fee = { state: "earned", sender_fee_usd: 0.6, driver_fee_usd: 0.4 };

describe("receiptNumber", () => {
  it("is stable, tied to the loop and dated by delivery", () => {
    expect(receiptNumber("5f1c2d3e-aaaa-bbbb-cccc-000000000001", "2026-12-24T09:45:00Z")).toBe("BHL-5F1C2D3E-20261224");
    expect(receiptNumber("5f1c2d3e-aaaa", null)).toBe("BHL-5F1C2D3E-PENDING");
    expect(receiptNumber("5f1c2d3e-aaaa", "garbage")).toBe("BHL-5F1C2D3E-PENDING");
  });
});

describe("buildReceipt", () => {
  it("issues no receipt for a loop that is not delivered", () => {
    expect(buildReceipt(row({ handshake_status: "accepted_by_both" }), "sender-1", fee, false)).toBeNull();
    expect(buildReceipt(row({ delivered_at: null }), "sender-1", fee, false)).toBeNull();
  });

  it("charges the sender the price plus their share, and pays the driver the price minus theirs", () => {
    const sender = buildReceipt(row(), "sender-1", fee, true)!;
    expect(sender.role).toBe("sender");
    expect(sender.money).toEqual([{ label: "Agreed loop price", amountUsd: 10 }, { label: "Platform fee (your share)", amountUsd: 0.6 }]);
    expect([sender.netLabel, sender.netUsd]).toEqual(["Total you owe", 10.6]);
    const driver = buildReceipt(row(), "driver-9", fee, true)!;
    expect(driver.role).toBe("driver");
    expect([driver.netLabel, driver.netUsd]).toEqual(["Total you receive", 9.6]);
  });

  it("times the stages and reports evidence honestly", () => {
    const r = buildReceipt(row(), "sender-1", fee, false)!;
    expect(r.stages.map((s) => s.label)).toEqual(["Loop confirmed", "Picked up", "Delivered"]);
    expect(r.totalTime).toBe("1 h 45 min");
    expect(r.evidence).toEqual([
      { label: "Pickup photo recorded", done: true }, { label: "Delivery photo recorded", done: false }, { label: "Loading check done", done: false },
    ]);
  });

  it("falls back to the plain price when no fee record exists, and says when the fee is void", () => {
    const none = buildReceipt(row(), "sender-1", null, false)!;
    expect(none.money).toEqual([{ label: "Agreed loop price", amountUsd: 10 }]);
    expect([none.netLabel, none.netUsd]).toEqual(["You owe", 10]);
    expect(none.feeNote).toMatch(/No platform fee record/);
    const voided = buildReceipt(row(), "driver-9", { ...fee, state: "void" }, false)!;
    expect(voided.netUsd).toBe(10);
    expect(voided.feeNote).toMatch(/void/);
  });

  it("shows no amounts when the loop has no price", () => {
    const r = buildReceipt(row({ loop_price_usd: null }), "sender-1", fee, false)!;
    expect(r.money).toEqual([]);
    expect(r.netUsd).toBeNull();
  });

  it("rounds to cents", () => {
    const r = buildReceipt(row({ loop_price_usd: 10.005 }), "sender-1", { ...fee, sender_fee_usd: 0.333 }, false)!;
    expect(Number.isInteger(r.netUsd! * 100)).toBe(true);
  });
});

describe("receiptText", () => {
  it("is a complete plain-text copy with the disclaimer", () => {
    const text = receiptText(buildReceipt(row(), "sender-1", fee, true)!);
    expect(text).toContain("BackhaulLoop delivery receipt BHL-5F1C2D3E-20261224");
    expect(text).toContain("Route: Riverside → Old Town · 12 kg");
    expect(text).toContain("[x] Pickup photo recorded");
    expect(text).toContain("[ ] Delivery photo recorded");
    expect(text).toContain("Total you owe: $10.60");
    expect(text).toMatch(/not a payment confirmation/);
  });
});
