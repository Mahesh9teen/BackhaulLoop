export interface OperationRow {
  handshake_status: "pending" | "proposed" | "accepted_by_both" | "delivered" | "cancelled";
  handoff_pickup_key: string | null;
  delivery_due_at: string | null;
  delivered_at: string | null;
}

export function operationState(row: OperationRow, now: number) {
  if (row.handshake_status === "cancelled") return "cancelled";
  const due = row.delivery_due_at ? Date.parse(row.delivery_due_at) : null;
  if (row.handshake_status === "delivered") {
    return due !== null && row.delivered_at && Date.parse(row.delivered_at) > due ? "delivered late" : "delivered";
  }
  if (due !== null && now > due) return "overdue";
  if (row.handshake_status === "pending") return "unmatched";
  if (row.handshake_status === "proposed") return "awaiting acceptance";
  return row.handoff_pickup_key ? "in transit" : "awaiting pickup";
}
