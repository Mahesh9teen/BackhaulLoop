"use client";

import { useState, type FormEvent } from "react";
import { Calculator } from "lucide-react";
import { assessPlan, type PlanInput } from "@/lib/planning";
import { formatUsd } from "@/lib/chartMath";
import { useIsClient } from "@/lib/useIsClient";
import { Button } from "@/components/ui/Button";
import { Badge, CardHeader, IconChip, PageHead, Skeleton } from "@/components/ui/primitives";

const NUMBER_FIELDS: Array<{ key: keyof Omit<PlanInput, "departure" | "pickupStart" | "pickupEnd" | "deliveryDeadline">; label: string; value: number }> = [
  { key: "toPickupKm", label: "Route distance to pickup (km)", value: 5 },
  { key: "deliveryKm", label: "Pickup to drop-off road distance (km)", value: 10 },
  { key: "detourKm", label: "Extra distance vs your original trip (km)", value: 2 },
  { key: "speedKph", label: "Assumed average speed (km/h)", value: 30 },
  { key: "handlingMinutes", label: "Handling time at each stop (minutes)", value: 5 },
  { key: "baselineCost", label: "Sender's comparable all-in cost ($)", value: 30 },
  { key: "senderPayment", label: "Sender payment ($)", value: 22 },
  { key: "driverPayout", label: "Driver payout ($)", value: 18 },
  { key: "costPerKm", label: "Incremental vehicle cost ($/km)", value: 0.65 },
  { key: "hourlyCost", label: "Driver labour cost ($/hour)", value: 15 },
  { key: "platformCost", label: "Platform variable costs per delivery ($)", value: 2 },
];
const DATE_FIELDS = [
  ["departure", "Departure", 0], ["pickupStart", "Pickup window starts", 15],
  ["pickupEnd", "Pickup window ends", 30], ["deliveryDeadline", "Delivery deadline", 60],
] as const;

export function FeasibilityPlanner() {
  const isClient = useIsClient();
  const [base] = useState(() => Date.now() + 3_600_000);
  const [result, setResult] = useState<ReturnType<typeof assessPlan> | null>(null);
  const [error, setError] = useState<string | null>(null);
  function calculate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    try {
      const number = (key: string) => {
        const value = data.get(key);
        if (typeof value !== "string" || !value.trim()) throw new Error("Complete every planning input.");
        return Number(value);
      };
      setResult(assessPlan({
        departure: String(data.get("departure")), pickupStart: String(data.get("pickupStart")),
        pickupEnd: String(data.get("pickupEnd")), deliveryDeadline: String(data.get("deliveryDeadline")),
        toPickupKm: number("toPickupKm"), deliveryKm: number("deliveryKm"), detourKm: number("detourKm"),
        speedKph: number("speedKph"), handlingMinutes: number("handlingMinutes"), baselineCost: number("baselineCost"),
        senderPayment: number("senderPayment"), driverPayout: number("driverPayout"), costPerKm: number("costPerKm"),
        hourlyCost: number("hourlyCost"), platformCost: number("platformCost"),
      }));
      setError(null);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Could not assess this plan.");
    }
  }
  if (!isClient) return <Skeleton h={240} />;
  return (
    <div className="stack">
      <PageHead title="Delivery feasibility" description="Check timing and incremental net value before offering a loop. No login required." />
      <div className="callout small">Planning estimates only, not a booking or live traffic prediction. Inputs below are hypothetical. Use verified road distances, costs and participant-agreed windows; allow for traffic, insurance, claims and other costs. Dates use your device&apos;s local timezone.</div>
      <form className="card stack" onSubmit={calculate} onChange={() => { setResult(null); setError(null); }}>
        <CardHeader icon={<IconChip><Calculator size={18} /></IconChip>} title="Timing and economics" sub="Changing an input clears the old result so a stale plan cannot look approved." />
        <div className="grid-2">
          {DATE_FIELDS.map(([key, label, offset]) => {
            const date = new Date(base + offset * 60_000);
            const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
            return <div className="field" key={key}><label htmlFor={`plan-${key}`}>{label}</label><input id={`plan-${key}`} name={key} type="datetime-local" defaultValue={local} required /></div>;
          })}
          {NUMBER_FIELDS.map(({ key, label, value }) => (
            <div className="field" key={key}><label htmlFor={`plan-${key}`}>{label}</label><input id={`plan-${key}`} name={key} type="number" min={key === "speedKph" ? 0.1 : 0} max={key === "speedKph" ? 130 : 1_000_000} step="any" defaultValue={value} required /></div>
          ))}
        </div>
        <div><Button variant="primary">Assess this plan</Button></div>
      </form>
      {error && <div className="alert" role="alert">{error}</div>}
      {result && <section className="card stack" aria-live="polite">
        <CardHeader title="Planning result" action={<Badge tone={result.feasible ? "green" : "amber"}>{result.feasible ? "Feasible under these assumptions" : "Revise before booking"}</Badge>} />
        <div className="grid-2">
          <div className="note-box">Estimated pickup: <strong>{new Date(result.pickupAt).toLocaleString()}</strong></div>
          <div className="note-box">Estimated completion: <strong>{new Date(result.deliveredAt).toLocaleString()}</strong></div>
          <div className="note-box">Sender net benefit: <strong>{formatUsd(result.senderBenefit)}</strong></div>
          <div className="note-box">Driver net benefit: <strong>{formatUsd(result.driverBenefit)}</strong></div>
          <div className="note-box">Platform contribution: <strong>{formatUsd(result.platformContribution)}</strong></div>
          <div className="note-box">Driver incremental cost: <strong>{formatUsd(result.driverCost)}</strong> including {result.waitingMinutes.toFixed(1)} minutes waiting</div>
        </div>
        {result.issues.length > 0 && <ul>{result.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
        <p className="small muted">Driver cost includes extra distance, extra travel time, waiting and handling at both stops. Original-trip labour is not charged twice. This estimate does not enforce booking windows or certify route/cargo safety.</p>
      </section>}
    </div>
  );
}
