import { describe, expect, it } from "vitest";
import { monthLabel, monthStart, parseIssued, parseSnapshot, statementCsv, statementFilename } from "@/lib/statement";

const line = (over: Record<string, unknown> = {}) => ({
  date: "2026-12-10T09:30:00Z", reference: "ab12cd34ef", role: "sender", zone_from: "Zone B", zone_to: "Zone E", agreed_price_usd: 12, platform_fee_usd: 0.6,
  settlement_usd: 12.6, benchmark_usd: 18, net_benefit_usd: 5.4, fee_status: "charged", ...over,
});
const snapshot = (over: Record<string, unknown> = {}) => ({
  business_name: "Hearth Sourdough", period_start: "2026-12-01", period_end: "2026-12-31", currency: "USD", final: false,
  lines: [line(), line({ reference: "ff00aa11bb", role: "driver", agreed_price_usd: 10, platform_fee_usd: 0.6, settlement_usd: 9.4, benchmark_usd: 4, net_benefit_usd: 5.4 }), line({ reference: "9900990099", fee_status: "none", platform_fee_usd: 0, settlement_usd: 12, net_benefit_usd: 6 })],
  totals: { loops: 3, sender_loops: 2, driver_loops: 1, payable_usd: "24.60", receivable_usd: 9.4, platform_fees_usd: 1.2, net_benefit_usd: 16.8 },
  fee_schedules: [{ label: "Launch pilot", fee_rate: 0.15, sender_share: 0.5 }], ...over,
});

describe("statement parsing", () => {
  it("parses a snapshot, coercing numeric strings", () => {
    const parsed = parseSnapshot(snapshot());
    expect(parsed.lines).toHaveLength(3);
    expect(parsed.totals.payableUsd).toBe(24.6);
    expect(parsed.lines[2].feeStatus).toBe("none");
    expect(parsed.feeSchedules).toEqual([{ label: "Launch pilot", feeRate: 0.15, senderShare: 0.5 }]);
  });

  it("parses an issued statement with its number, revision and hash", () => {
    const issued = parseIssued({ id: "i1", number: "BHL-202612-ABC123-R2", revision: 2, issued_at: "2026-12-31T00:00:00Z", content_hash: "deadbeef", snapshot: snapshot(), created: true });
    expect(issued).toMatchObject({ number: "BHL-202612-ABC123-R2", revision: 2, created: true });
  });

  it.each([[null], [{ lines: [] }], [snapshot({ lines: [line({ role: "auditor" })] })], [snapshot({ lines: [line({ fee_status: "maybe" })] })], [snapshot({ totals: { loops: "many" } })]])("rejects a malformed statement %#", (value) => {
    expect(() => parseSnapshot(value)).toThrow();
  });
});

describe("statement CSV export", () => {
  const csv = statementCsv(parseSnapshot(snapshot()), { number: "BHL-202612-ABC123-R1", issuedAt: "2026-12-31T00:00:00Z" });
  const rows = csv.split("\r\n");

  it("carries the statement identity, period, fee schedule and the not-an-invoice notes", () => {
    expect(rows[0]).toBe('"Statement","BHL-202612-ABC123-R1"');
    expect(csv).toContain('"Period","2026-12-01 to 2026-12-31"');
    expect(csv).toContain("Launch pilot: 15% of savings, sender pays 50%");
    expect(csv).toContain("not a tax invoice");
    expect(csv).toContain("does not collect or hold payments");
  });

  it("writes one row per loop, with the sender's settlement as a negative number and totals", () => {
    const sender = rows.find((r) => r.includes("ab12cd34ef"))!;
    expect(sender).toContain('"-12.6"');
    const driver = rows.find((r) => r.includes("ff00aa11bb"))!;
    expect(driver).toContain('"9.4"');
    expect(csv).toContain('"Total payable (as sender)","24.6"');
    expect(csv).toContain('"Loops","3"');
  });

  it("neutralises spreadsheet formulas in text fields", () => {
    const evil = statementCsv(parseSnapshot(snapshot({ business_name: "=HYPERLINK(\"http://x\")" })), { number: "N", issuedAt: null });
    expect(evil).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(evil).toContain("Preview, not issued");
  });

  it("names files by statement number, or as a preview", () => {
    expect(statementFilename("BHL-202612-ABC123-R1", "2026-12-01")).toBe("backhaulloop-statement-bhl-202612-abc123-r1.csv");
    expect(statementFilename(null, "2026-12-01")).toBe("backhaulloop-statement-2026-12-preview.csv");
  });
});

describe("month helpers", () => {
  it("normalises dates to the first of the month in UTC", () => {
    expect(monthStart("2026-12-17")).toBe("2026-12-01");
    expect(monthLabel("2026-12-01")).toMatch(/2026/);
  });
});
