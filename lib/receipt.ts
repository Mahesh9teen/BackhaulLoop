import { buildStages, formatDuration, parseMilestones, timeTaken } from "./milestones";

/** Printable proof-of-delivery receipt. Built only from the loop's own records, so it says nothing the database did not already hold. */

export interface ReceiptRow {
  id: string;
  zone_from: string;
  zone_to: string;
  payload_kg: number;
  loop_price_usd: number | null;
  handshake_status: string;
  accepted_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  estimated_pickup_at: string | null;
  estimated_delivery_at: string | null;
  handoff_pickup_key: string | null;
  handoff_dropoff_key: string | null;
  owner_id: string;
}
export interface ReceiptFee { state: string; sender_fee_usd: number; driver_fee_usd: number }

export interface Receipt {
  number: string;
  role: "sender" | "driver";
  route: string;
  payloadKg: number;
  stages: Array<{ label: string; at: string | null; tookSeconds: number | null }>;
  totalTime: string | null;
  evidence: Array<{ label: string; done: boolean }>;
  money: { label: string; amountUsd: number }[];
  netLabel: string | null;
  netUsd: number | null;
  feeNote: string | null;
}

const usd = (n: number) => Math.round(n * 100) / 100;

/** BHL-<8 characters of the loop id>-<delivery date>: stable, quotable on the phone, and tied to one loop. */
export function receiptNumber(id: string, deliveredAt: string | null): string {
  const date = deliveredAt && Number.isFinite(Date.parse(deliveredAt)) ? deliveredAt.slice(0, 10).replaceAll("-", "") : "PENDING";
  return `BHL-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}-${date}`;
}

/** Returns null unless the loop is delivered: a receipt for an unfinished delivery would be a promise, not a record. */
export function buildReceipt(row: ReceiptRow, userId: string, fee: ReceiptFee | null, loadingChecked: boolean): Receipt | null {
  if (row.handshake_status !== "delivered" || !row.delivered_at) return null;
  const role = row.owner_id === userId ? "sender" : "driver";
  const milestones = parseMilestones(row);
  const stages = buildStages(milestones).map((s) => ({ label: s.label, at: s.at, tookSeconds: s.tookSeconds }));
  const taken = timeTaken(milestones);

  const price = row.loop_price_usd;
  const own = fee && fee.state !== "void" ? (role === "sender" ? fee.sender_fee_usd : fee.driver_fee_usd) : null;
  const money: Receipt["money"] = [];
  let netUsd: number | null = null;
  let netLabel: string | null = null;
  if (price !== null) {
    money.push({ label: "Agreed loop price", amountUsd: usd(price) });
    if (own !== null) {
      money.push({ label: "Platform fee (your share)", amountUsd: usd(own) });
      netUsd = usd(role === "sender" ? price + own : price - own);
      netLabel = role === "sender" ? "Total you owe" : "Total you receive";
    } else {
      netUsd = usd(price);
      netLabel = role === "sender" ? "You owe" : "You receive";
    }
  }
  return {
    number: receiptNumber(row.id, row.delivered_at), role,
    route: `${row.zone_from} → ${row.zone_to}`, payloadKg: row.payload_kg,
    stages, totalTime: taken.totalSeconds !== null ? formatDuration(taken.totalSeconds) : null,
    evidence: [
      { label: "Pickup photo recorded", done: Boolean(row.handoff_pickup_key) },
      { label: "Delivery photo recorded", done: Boolean(row.handoff_dropoff_key) },
      { label: "Loading check done", done: loadingChecked },
    ],
    money, netLabel, netUsd,
    feeNote: fee === null ? "No platform fee record was found for this loop." : fee.state === "void" ? "The platform fee for this loop is void." : null,
  };
}

/** A plain-text copy for emailing or pasting into an accounting tool. */
export function receiptText(r: Receipt): string {
  const lines = [`BackhaulLoop delivery receipt ${r.number}`, `Role: ${r.role}`, `Route: ${r.route} · ${r.payloadKg} kg`, ""];
  for (const s of r.stages) lines.push(`${s.label}: ${s.at ? new Date(s.at).toISOString() : "not recorded"}`);
  if (r.totalTime) lines.push(`Total time: ${r.totalTime}`);
  lines.push("", ...r.evidence.map((e) => `[${e.done ? "x" : " "}] ${e.label}`));
  if (r.money.length) lines.push("", ...r.money.map((m) => `${m.label}: $${m.amountUsd.toFixed(2)}`));
  if (r.netLabel && r.netUsd !== null) lines.push(`${r.netLabel}: $${r.netUsd.toFixed(2)}`);
  lines.push("", "Generated from your BackhaulLoop records. Prices are the agreed loop price, not a payment confirmation.");
  return lines.join("\n");
}
