export const PILOT_ALTERNATIVES = {
  local_courier: "Local courier",
  shiply: "Shiply",
  informal: "Informal / WhatsApp coordination",
  other: "Other alternative",
};

export interface PilotObservation {
  id: string;
  request_id: string;
  alternative: keyof typeof PILOT_ALTERNATIVES;
  baseline_basis: "quote" | "invoice";
  baseline_cost_usd: number;
  loop_cost_usd: number;
  on_time: boolean | null;
  repeat_customer: boolean;
  source_ref: string;
}

export function summarizePilot(rows: readonly PilotObservation[]) {
  let invoiceCount = 0, invoiceBaseline = 0, invoiceDelta = 0, quoteDelta = 0, deadlineCount = 0, onTime = 0, repeats = 0;
  for (const row of rows) {
    for (const cost of [row.baseline_cost_usd, row.loop_cost_usd]) {
      if (!Number.isFinite(cost) || cost < 0 || cost > 100000) throw new Error("Recorded costs must be finite amounts from $0 to $100,000.");
    }
    if (row.baseline_basis === "invoice") {
      invoiceCount++;
      invoiceBaseline += row.baseline_cost_usd;
      invoiceDelta += row.baseline_cost_usd - row.loop_cost_usd;
    } else if (row.baseline_basis === "quote") {
      quoteDelta += row.baseline_cost_usd - row.loop_cost_usd;
    } else {
      throw new Error("A baseline must be a quote or invoice.");
    }
    if (row.on_time !== null) {
      if (typeof row.on_time !== "boolean") throw new Error("Deadline outcomes must be boolean or unknown.");
      deadlineCount++;
      if (row.on_time) onTime++;
    }
    if (typeof row.repeat_customer !== "boolean") throw new Error("Repeat-use evidence must be boolean.");
    if (row.repeat_customer) repeats++;
  }
  return {
    invoiceCount, invoiceDelta, quoteDelta, deadlineCount,
    invoiceSavingRate: invoiceBaseline > 0 ? invoiceDelta / invoiceBaseline : null,
    onTimeRate: deadlineCount > 0 ? onTime / deadlineCount : null,
    repeatRate: rows.length > 0 ? repeats / rows.length : null,
  };
}
