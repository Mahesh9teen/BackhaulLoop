"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { Sparkline } from "@/components/charts/Charts";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";

/**
 * Stat card. Pass `onSelect` to make it a real toggle button (e.g. choosing which metric a chart shows).
 */
export function Kpi({
  label,
  value,
  format,
  icon,
  good,
  spark,
  delta,
  selected,
  onSelect,
  selectLabel,
}: {
  label: string;
  value: number;
  format: (n: number) => string;
  icon: ReactNode;
  good?: boolean;
  spark?: readonly number[];
  delta?: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  selectLabel?: string;
}) {
  const cls = `kpi${good ? " good" : ""}${spark && spark.length > 1 ? " has-spark" : ""}`;
  const body = (
    <>
      <div className="kpi-top">
        <span className="l">{label}</span>
        <span className="faint" aria-hidden="true">{icon}</span>
      </div>
      <div className="n"><AnimatedNumber value={value} format={format} /></div>
      {delta && <div className="delta">{delta}</div>}
      {spark && spark.length > 1 && <Sparkline values={spark} />}
    </>
  );

  if (!onSelect) {
    return (
      <motion.div className={cls} data-spotlight whileHover={{ y: -3 }} transition={{ type: "spring", stiffness: 400, damping: 26 }}>
        {body}
      </motion.div>
    );
  }
  return (
    <motion.button
      type="button"
      className={cls}
      data-spotlight
      aria-pressed={selected}
      aria-label={selectLabel ?? `Chart ${label}`}
      onClick={onSelect}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 400, damping: 26 }}
    >
      {body}
    </motion.button>
  );
}
