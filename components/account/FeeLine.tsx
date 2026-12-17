"use client";

import { useFeeSchedule } from "@/lib/useFeeSchedule";
import { approximateFee, percent } from "@/lib/fees";

export interface FeeRecord {
  request_id: string;
  state: "quoted" | "earned" | "void";
  fee_usd: number;
  sender_fee_usd: number;
  driver_fee_usd: number;
}

const STATE_TEXT = { quoted: "quoted at acceptance", earned: "earned on delivery", void: "void (loop cancelled)" } as const;

/** The exact fee record for a loop, from the database. Shows only the viewer's own share prominently. */
export function FeeLine({ record, role }: { record: FeeRecord; role: "sender" | "driver" }) {
  const own = role === "sender" ? record.sender_fee_usd : record.driver_fee_usd;
  return <p className="small muted" data-fee-state={record.state}>
    Platform fee ({STATE_TEXT[record.state]}): your share ${Number(own).toFixed(2)} of ${Number(record.fee_usd).toFixed(2)}.
    {record.state === "void" ? " Nothing is owed." : ""}
  </p>;
}

/** A modelled estimate before acceptance: the exact fee is fixed when both businesses accept. */
export function FeeEstimate({ eachSideBenefitUsd, role }: { eachSideBenefitUsd: number; role: "sender" | "driver" }) {
  const schedule = useFeeSchedule();
  const split = approximateFee(eachSideBenefitUsd, schedule);
  const own = role === "sender" ? split.senderFee : split.driverFee;
  const net = eachSideBenefitUsd - own;
  return <span className="small muted">
    {" "}About ${own.toFixed(2)} platform fee ({percent(schedule.feeRate)} of the savings, your share {percent(role === "sender" ? schedule.senderShare : 1 - schedule.senderShare)}), leaving about ${net.toFixed(2)} {role === "sender" ? "saved" : "earned"}.
  </span>;
}
