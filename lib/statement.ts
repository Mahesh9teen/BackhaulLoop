import { csvText } from "./csv";

export type StatementRole = "sender" | "driver";

export interface StatementLine {
  date: string;
  reference: string;
  role: StatementRole;
  zoneFrom: string;
  zoneTo: string;
  agreedPriceUsd: number;
  platformFeeUsd: number;
  settlementUsd: number;
  benchmarkUsd: number | null;
  netBenefitUsd: number | null;
  feeStatus: "charged" | "none";
}

export interface StatementTotals {
  loops: number;
  senderLoops: number;
  driverLoops: number;
  payableUsd: number;
  receivableUsd: number;
  platformFeesUsd: number;
  netBenefitUsd: number;
}

export interface StatementSnapshot {
  businessName: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  final: boolean;
  lines: StatementLine[];
  totals: StatementTotals;
  feeSchedules: Array<{ label: string; feeRate: number; senderShare: number }>;
}

export interface IssuedStatement {
  id: string;
  number: string;
  revision: number;
  issuedAt: string;
  contentHash: string;
  snapshot: StatementSnapshot;
  created: boolean;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const money = (value: unknown, field: string) => {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`Statement field ${field} is invalid.`);
  return n;
};
const optionalMoney = (value: unknown) => (value === null || value === undefined ? null : money(value, "amount"));
const text = (value: unknown, field: string) => {
  if (typeof value !== "string") throw new Error(`Statement field ${field} is missing.`);
  return value;
};

function parseLine(value: unknown): StatementLine {
  if (!record(value) || (value.role !== "sender" && value.role !== "driver") || (value.fee_status !== "charged" && value.fee_status !== "none")) {
    throw new Error("A statement line is malformed.");
  }
  return {
    date: text(value.date, "date"), reference: text(value.reference, "reference"), role: value.role, zoneFrom: String(value.zone_from ?? ""), zoneTo: String(value.zone_to ?? ""),
    agreedPriceUsd: money(value.agreed_price_usd, "agreed_price_usd"), platformFeeUsd: money(value.platform_fee_usd, "platform_fee_usd"),
    settlementUsd: money(value.settlement_usd, "settlement_usd"), benchmarkUsd: optionalMoney(value.benchmark_usd), netBenefitUsd: optionalMoney(value.net_benefit_usd),
    feeStatus: value.fee_status,
  };
}

export function parseSnapshot(value: unknown): StatementSnapshot {
  if (!record(value) || !Array.isArray(value.lines) || !record(value.totals)) throw new Error("No valid statement returned.");
  const t = value.totals;
  return {
    businessName: String(value.business_name ?? ""), periodStart: text(value.period_start, "period_start"), periodEnd: text(value.period_end, "period_end"),
    currency: String(value.currency ?? "USD"), final: value.final === true, lines: value.lines.map(parseLine),
    totals: {
      loops: money(t.loops, "loops"), senderLoops: money(t.sender_loops, "sender_loops"), driverLoops: money(t.driver_loops, "driver_loops"),
      payableUsd: money(t.payable_usd, "payable_usd"), receivableUsd: money(t.receivable_usd, "receivable_usd"),
      platformFeesUsd: money(t.platform_fees_usd, "platform_fees_usd"), netBenefitUsd: money(t.net_benefit_usd, "net_benefit_usd"),
    },
    feeSchedules: Array.isArray(value.fee_schedules) ? value.fee_schedules.flatMap((s) => record(s)
      ? [{ label: String(s.label ?? ""), feeRate: money(s.fee_rate, "fee_rate"), senderShare: money(s.sender_share, "sender_share") }] : []) : [],
  };
}

export function parseIssued(value: unknown): IssuedStatement {
  if (!record(value)) throw new Error("No valid issued statement returned.");
  return {
    id: text(value.id, "id"), number: text(value.number, "number"), revision: money(value.revision, "revision"), issuedAt: text(value.issued_at, "issued_at"),
    contentHash: text(value.content_hash, "content_hash"), snapshot: parseSnapshot(value.snapshot), created: value.created === true,
  };
}

export const monthLabel = (isoDate: string) => new Date(`${isoDate.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
export const monthStart = (isoDate: string) => `${isoDate.slice(0, 7)}-01`;

const rate = (fraction: number) => `${(fraction * 100).toFixed(fraction * 100 % 1 === 0 ? 0 : 1)}%`;

export const STATEMENT_NOTES = [
  "This statement is a record of loops completed through BackhaulLoop. It is not a tax invoice; no VAT or sales tax is calculated.",
  "Agreed prices are settled directly between the two businesses. The platform does not collect or hold payments.",
  "Platform fees are accrued amounts shown for reconciliation. Loops agreed before fees were introduced carry no fee.",
  "The counterparty is not named: BackhaulLoop keeps business identities blind.",
] as const;

const NUMBER_HEADERS = ["Date (UTC)", "Reference", "Role", "From zone", "To zone", "Agreed price", "Platform fee (your share)", "You pay / receive", "Benchmark", "Net benefit", "Fee status"] as const;

/** Statement metadata, then one row per loop, then totals; text cells are formula-neutralised by csvText. */
export function statementCsv(snapshot: StatementSnapshot, label: { number: string; issuedAt: string | null }): string {
  const rows: Array<Array<string | number | null>> = [
    ["Business", snapshot.businessName], ["Period", `${snapshot.periodStart} to ${snapshot.periodEnd}`], ["Currency", snapshot.currency],
    ["Status", snapshot.final ? "Final period" : "Period still open"], ["Issued (UTC)", label.issuedAt ?? "Preview, not issued"],
    ...snapshot.feeSchedules.map((s): Array<string | number | null> => ["Fee schedule", `${s.label}: ${rate(s.feeRate)} of savings, sender pays ${rate(s.senderShare)}`]),
    ...STATEMENT_NOTES.map((note): Array<string | number | null> => ["Note", note]),
    [],
    [...NUMBER_HEADERS],
    ...snapshot.lines.map((l): Array<string | number | null> => [
      l.date, l.reference, l.role, l.zoneFrom, l.zoneTo, l.agreedPriceUsd, l.platformFeeUsd, l.role === "sender" ? -l.settlementUsd : l.settlementUsd,
      l.benchmarkUsd, l.netBenefitUsd, l.feeStatus,
    ]),
    [],
    ["Loops", snapshot.totals.loops], ["Total payable (as sender)", snapshot.totals.payableUsd], ["Total receivable (as driver)", snapshot.totals.receivableUsd],
    ["Total platform fees (your share)", snapshot.totals.platformFeesUsd], ["Total net benefit", snapshot.totals.netBenefitUsd],
  ];
  return csvText(["Statement", label.number], rows);
}

export const statementFilename = (number: string | null, periodStart: string) =>
  `backhaulloop-statement-${number ?? `${periodStart.slice(0, 7)}-preview`}.csv`.toLowerCase();
