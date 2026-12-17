"use client";

import { Banknote, Calculator, Coins, Percent, Scale } from "lucide-react";
import { useMemo, useState } from "react";
import { AreaChart, BarChart } from "@/components/charts/Charts";
import { Badge, CardHeader, IconChip, PageHead } from "@/components/ui/primitives";
import { formatCompact, formatUsd } from "@/lib/chartMath";
import { percent } from "@/lib/fees";
import { calculateRoi, DEFAULT_ROI_INPUTS, ROI_LIMITS, sensitivity, type RoiInputs } from "@/lib/roi";
import { useFeeSchedule } from "@/lib/useFeeSchedule";
import { Kpi } from "./Kpi";

type NumericKey = keyof Omit<RoiInputs, "schedule">;

interface Field { key: NumericKey; label: string; step: number; hint: string; sliderMax?: number; format?: (n: number) => string }
const FIELDS: Field[] = [
  { key: "businesses", label: "Businesses on the network", step: 1, sliderMax: 1000, hint: "Each one both sends deliveries and drives return trips." },
  { key: "deliveriesPerBusinessMonth", label: "Deliveries each sends per month", step: 1, sliderMax: 300, hint: "Deliveries that could ride a neighbour's return trip." },
  { key: "returnTripsPerBusinessMonth", label: "Empty return trips each drives per month", step: 1, sliderMax: 100, hint: "Trips home that are otherwise empty." },
  { key: "loadsPerTrip", label: "Deliveries one return trip can pool", step: 1, hint: "Limited by van capacity, cargo compatibility and timing." },
  { key: "deliveryKm", label: "Average delivery distance (km)", step: 0.5, hint: "Pickup to drop-off." },
  { key: "addedKm", label: "Average extra driving per loop (km)", step: 0.5, hint: "Detour versus the driver's original trip." },
  { key: "matchRate", label: "Deliveries that find a loop", step: 0.05, hint: "The most uncertain input. Measure it in a pilot before relying on it.", format: (n) => percent(n) },
  { key: "platformVariableCostPerLoopUsd", label: "Platform variable cost per loop ($)", step: 0.05, hint: "Hosting, storage and support per completed loop." },
  { key: "platformFixedCostPerMonthUsd", label: "Platform fixed cost per month ($)", step: 50, sliderMax: 20000, hint: "Team, tooling and overheads." },
];

function SliderField({ field, value, onChange }: { field: Field; value: number; onChange: (value: number) => void }) {
  const [min, max] = ROI_LIMITS[field.key];
  const shown = field.format ? field.format(value) : String(value);
  const id = `roi-${field.key}`;
  return <div className="field">
    <label htmlFor={id}>{field.label}: <strong>{shown}</strong></label>
    <input id={id} type="range" min={min} max={field.sliderMax ?? max}
      step={field.step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} />
    <span className="small muted">{field.hint}</span>
  </div>;
}

const MATCH_RATES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const FEE_RATES = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3];

export function RoiCalculator() {
  const published = useFeeSchedule();
  const [inputs, setInputs] = useState<Omit<RoiInputs, "schedule">>(() => {
    const { schedule: _schedule, ...rest } = DEFAULT_ROI_INPUTS;
    void _schedule;
    return rest;
  });
  const [override, setOverride] = useState<{ feeRate: number; senderShare: number } | null>(null);
  const schedule = override ?? { feeRate: published.feeRate, senderShare: published.senderShare };
  const full: RoiInputs = useMemo(() => ({ ...inputs, schedule }), [inputs, schedule.feeRate, schedule.senderShare]); // eslint-disable-line react-hooks/exhaustive-deps
  const result = useMemo(() => calculateRoi(full), [full]);
  const byMatch = useMemo(() => sensitivity(full, "matchRate", MATCH_RATES), [full]);
  const byFee = useMemo(() => sensitivity(full, "feeRate", FEE_RATES), [full]);
  const set = (key: NumericKey) => (value: number) => setInputs((current) => ({ ...current, [key]: value }));
  const q = result.quote, p = result.pricing;

  return <div className="stack">
    <PageHead title="ROI calculator" description="Model what a loop is worth to a sender, a driver and the platform, including the platform fee and how it is split. No login required." />
    <div className="callout small">
      Illustrative model, not a forecast. Prices use the same split as matching ({p ? `courier benchmark ${formatUsd(p.courierQuote)}` : "demo constants"}); the fee uses the published schedule ({published.label}).
      Real demand, match rates, willingness to pay and costs must come from customer validation and pilots.
    </div>
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card stack">
        <CardHeader icon={<IconChip><Calculator size={17} /></IconChip>} title="Assumptions" sub="Drag a slider, or use the arrow keys on a focused slider, to see every figure update." />
        {FIELDS.map((f) => <SliderField key={f.key} field={f} value={inputs[f.key]} onChange={set(f.key)} />)}
      </div>
      <div className="card stack">
        <CardHeader icon={<IconChip tone="amber"><Percent size={17} /></IconChip>} title="Platform fee" sub="A share of the savings a loop creates, never of the price, so both sides stay better off." />
        <div className="field">
          <label htmlFor="roi-fee-rate">Fee rate: <strong>{percent(schedule.feeRate)}</strong> of the savings</label>
          <input id="roi-fee-rate" type="range" min={0} max={0.3} step={0.01} value={schedule.feeRate} aria-valuetext={percent(schedule.feeRate)}
            onChange={(e) => setOverride({ feeRate: Number(e.target.value), senderShare: schedule.senderShare })} />
          <span className="small muted">Capped at 30%. Published schedule: {percent(published.feeRate)}.</span>
        </div>
        <div className="field">
          <label htmlFor="roi-share">Paid by the sender: <strong>{percent(schedule.senderShare)}</strong> · by the driver: <strong>{percent(1 - schedule.senderShare)}</strong></label>
          <input id="roi-share" type="range" min={0} max={1} step={0.05} value={schedule.senderShare} aria-valuetext={`${percent(schedule.senderShare)} sender`}
            onChange={(e) => setOverride({ feeRate: schedule.feeRate, senderShare: Number(e.target.value) })} />
        </div>
        {override && <button type="button" className="btn small" onClick={() => setOverride(null)}>Use the published schedule</button>}
        {result.status !== "ok" && <div className="alert" role="alert">{result.problem}</div>}
        {q && p && <table className="table" aria-label="Economics of one loop">
          <tbody>
            <tr><td>Courier benchmark</td><td className="num">{formatUsd(p.courierQuote)}</td></tr>
            <tr><td>Agreed loop price</td><td className="num">{formatUsd(p.loopPrice)}</td></tr>
            <tr><td>Savings created (benchmark − driver&apos;s extra cost)</td><td className="num">{formatUsd(p.courierQuote - p.marginalCost)}</td></tr>
            <tr><td>Platform fee</td><td className="num">{formatUsd(q.fee)} ({result.platform.takeRatePct}% of the price)</td></tr>
            <tr><td>Sender pays (price + {formatUsd(q.senderFee)})</td><td className="num">{formatUsd(q.senderPays)}</td></tr>
            <tr><td>Sender saves vs courier</td><td className="num">{formatUsd(q.senderNet)}</td></tr>
            <tr><td>Driver receives (price − {formatUsd(q.driverFee)})</td><td className="num">{formatUsd(q.driverReceives)}</td></tr>
            <tr><td>Driver earns above extra cost</td><td className="num">{formatUsd(q.driverNet)}</td></tr>
          </tbody>
        </table>}
      </div>
    </div>

    {result.status === "ok" && <>
      <div className="kpis" aria-label="Monthly results">
        <Kpi label="Loops per month" value={result.loopsPerMonth} format={(n) => formatCompact(Math.round(n))} icon={<Scale size={16} />} delta={<Badge tone="blue">{result.limitedBy === "demand" ? "limited by matching deliveries" : "limited by empty return capacity"}</Badge>} />
        <Kpi label="Each business, net benefit" value={result.perBusiness.netBenefitUsd} format={formatUsd} icon={<Banknote size={16} />} good delta={<span>after {formatUsd(result.perBusiness.feesPaidUsd)} of fees</span>} />
        <Kpi label="Platform fee revenue" value={result.platform.feeRevenueUsd} format={formatUsd} icon={<Coins size={16} />} delta={<span>{formatUsd(result.platform.gmvUsd)} loop value moved</span>} />
        <Kpi label="Platform profit" value={result.platform.profitUsd} format={formatUsd} icon={<Percent size={16} />} good={result.platform.profitUsd >= 0}
          delta={<span>{result.platform.breakEvenLoops === null ? "each loop loses money" : `break-even at ${formatCompact(result.platform.breakEvenLoops)} loops/month`}</span>} />
      </div>
      <div className="grid-2">
        <div className="card stack">
          <CardHeader title="Platform profit by match rate" sub="How sensitive the result is to the least certain input." />
          <AreaChart data={byMatch.map((s) => ({ label: percent(s.x), value: s.profitUsd }))} format={formatUsd} height={220} label="Monthly platform profit by match rate" />
        </div>
        <div className="card stack">
          <CardHeader title="Fee rate trade-off" sub="Network-wide monthly benefit to businesses versus platform profit." />
          <BarChart data={byFee.map((s) => ({ label: percent(s.x), a: s.businessNetBenefitUsd * inputs.businesses, b: Math.max(0, s.profitUsd) }))}
            labels={["Businesses' net benefit", "Platform profit"]} format={formatUsd} height={230} />
        </div>
      </div>
      <p className="small muted">
        Per business each month: saves {formatUsd(result.perBusiness.senderSavingsUsd)} as a sender and earns {formatUsd(result.perBusiness.driverEarningsUsd)} as a driver, both after fees.
        About {Math.round(result.co2KgAvoidedPerMonth)} kg CO₂ avoided network-wide (demo constant). No payments are processed by this app; the figures are for planning and pitch discussion.
      </p>
    </>}
  </div>;
}
