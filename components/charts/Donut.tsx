"use client";

import { motion, useInView } from "framer-motion";
import { useRef } from "react";
import { donutSegments } from "@/lib/chartMath";

export interface DonutDatum { label: string; value: number; color: string }

export function Donut({ data, center, sub, size = 168, stroke = 16 }: { data: readonly DonutDatum[]; center: string; sub: string; size?: number; stroke?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -8% 0px" });
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const segs = donutSegments(data.map((d) => d.value), r, 5);
  return (
    <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
      <div ref={ref} style={{ position: "relative", width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={data.map((d) => `${d.label} ${d.value}`).join(", ")}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
          {segs.map((s, i) => (
            <motion.circle
              key={data[i].label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={data[i].color}
              strokeWidth={stroke}
              strokeLinecap="round"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              strokeDashoffset={s.offset}
              initial={{ strokeDasharray: `0 ${circumference}` }}
              animate={{ strokeDasharray: inView ? `${s.dash} ${s.gap}` : `0 ${circumference}` }}
              transition={{ duration: 1.1, delay: 0.15 * i, ease: [0.22, 1, 0.36, 1] }}
              whileHover={{ strokeWidth: stroke + 4 }}
            />
          ))}
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "grid", placeContent: "center", textAlign: "center", pointerEvents: "none" }}>
          <div className="num" style={{ fontSize: "1.5rem", fontWeight: 650, letterSpacing: "-0.03em", lineHeight: 1.1 }}>{center}</div>
          <div className="faint xs">{sub}</div>
        </div>
      </div>
      <div className="stack" style={{ gap: 10 }}>
        {data.map((d) => (
          <div key={d.label} className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: d.color, display: "inline-block" }} />
            <span className="small muted">{d.label}</span>
            <b className="num small" style={{ marginLeft: "auto", paddingLeft: 14 }}>{d.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
