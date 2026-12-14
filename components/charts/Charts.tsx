"use client";

import { motion, useInView } from "framer-motion";
import { useId, useRef, useState } from "react";
import { areaPath, niceMax, scaleLinear, smoothPath, type Pt } from "@/lib/chartMath";

export function Sparkline({ values, color = "var(--chart-1)" }: { values: readonly number[]; color?: string }) {
  const id = useId();
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  const W = 120;
  const H = 38;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const x = scaleLinear([0, Math.max(values.length - 1, 1)], [0, W]);
  const y = scaleLinear([min, max], [H - 4, 4]);
  const pts: Pt[] = values.map((v, i) => [x(i), y(v)]);
  return (
    <svg ref={ref} className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={areaPath(pts, H)} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: inView ? 1 : 0 }} transition={{ duration: 0.8, delay: 0.3 }} />
      <motion.path
        d={smoothPath(pts)}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: inView ? 1 : 0 }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

export interface AreaDatum { label: string; value: number }

/** Line/area chart. Draws in when scrolled into view and morphs smoothly when `data` changes (same length). */
export function AreaChart({ data, format = (n) => String(n), color = "var(--chart-1)", height = 240, label = "Area chart" }: { data: readonly AreaDatum[]; format?: (n: number) => string; color?: string; height?: number; label?: string }) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const inView = useInView(wrap, { once: true, margin: "0px 0px -10% 0px" });
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { l: 48, r: 12, t: 14, b: 28 };
  const max = niceMax(Math.max(...data.map((d) => d.value), 1));
  const x = scaleLinear([0, Math.max(data.length - 1, 1)], [pad.l, W - pad.r]);
  const y = scaleLinear([0, max], [H - pad.b, pad.t]);
  const pts: Pt[] = data.map((d, i) => [x(i), y(d.value)]);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const line = smoothPath(pts);
  const area = areaPath(pts, H - pad.b);
  const band = (W - pad.l - pad.r) / Math.max(data.length, 1);

  return (
    <div className="chart-box" ref={wrap}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        <motion.path d={area} fill={`url(#${id})`} initial={{ opacity: 0, d: area }} animate={{ opacity: inView ? 1 : 0, d: area }} transition={{ opacity: { duration: 0.9, delay: 0.4 }, d: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } }} />
        <motion.path
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          initial={{ pathLength: 0, d: line }}
          animate={{ pathLength: inView ? 1 : 0, d: line, stroke: color }}
          transition={{ pathLength: { duration: 1.3, ease: [0.22, 1, 0.36, 1] }, d: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } }}
        />
        {data.map((d, i) => (
          <g key={`${d.label}-${i}`}>
            <text x={x(i)} y={H - 8} textAnchor="middle">{d.label}</text>
            <rect x={x(i) - band / 2} y={pad.t} width={band} height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} />
          </g>
        ))}
        {hover !== null && data[hover] && (
          <g>
            <line className="axis-line" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />
            <circle cx={x(hover)} cy={y(data[hover].value)} r={5} fill="var(--surface-solid)" stroke={color} strokeWidth={2.5} />
          </g>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(data[hover].value) / H) * 100}%` }}>
          <b>{format(data[hover].value)}</b> · {data[hover].label}
        </div>
      )}
    </div>
  );
}

export interface BarDatum { label: string; a: number; b: number }

export function BarChart({ data, labels, format = (n) => String(n), height = 250 }: { data: readonly BarDatum[]; labels: readonly [string, string]; format?: (n: number) => string; height?: number }) {
  const gid = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const inView = useInView(wrap, { once: true, margin: "0px 0px -10% 0px" });
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { l: 44, r: 12, t: 14, b: 30 };
  const max = niceMax(Math.max(...data.flatMap((d) => [d.a, d.b]), 1));
  const y = scaleLinear([0, max], [H - pad.b, pad.t]);
  const band = (W - pad.l - pad.r) / data.length;
  const bw = Math.min(26, band * 0.28);
  const base = H - pad.b;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const spring = (i: number) => ({ type: "spring" as const, stiffness: 120, damping: 18, delay: i * 0.08 });

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="chart-legend">
        <span><i style={{ background: "var(--text-3)", opacity: 0.55 }} />{labels[0]}</span>
        <span><i style={{ background: "var(--chart-1)" }} />{labels[1]}</span>
      </div>
      <div className="chart-box" ref={wrap}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart comparing courier price with loop price" onMouseLeave={() => setHover(null)}>
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" />
              <stop offset="100%" stopColor="var(--chart-3)" stopOpacity="0.55" />
            </linearGradient>
          </defs>
          {ticks.map((t, i) => (
            <g key={i}>
              <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + band * i + band / 2;
            const active = hover === i;
            return (
              <g key={`${d.label}-${i}`} onMouseEnter={() => setHover(i)} style={{ cursor: "default" }}>
                <rect x={pad.l + band * i} y={pad.t} width={band} height={H - pad.t - pad.b} fill={active ? "var(--surface-2)" : "transparent"} rx={8} style={{ transition: "fill 0.2s" }} />
                <motion.rect x={cx - bw - 2} width={bw} rx={5} fill="var(--text-3)" initial={{ y: base, height: 0, opacity: 0.5 }} animate={inView ? { y: y(d.a), height: base - y(d.a), opacity: active ? 0.8 : 0.5 } : {}} transition={spring(i)} />
                <motion.rect x={cx + 2} width={bw} rx={5} fill={`url(#${gid})`} initial={{ y: base, height: 0 }} animate={inView ? { y: y(d.b), height: base - y(d.b) } : {}} transition={spring(i + 0.5)} style={{ filter: active ? "brightness(1.15)" : undefined }} />
                <text x={cx} y={H - 10} textAnchor="middle">{d.label}</text>
              </g>
            );
          })}
        </svg>
        {hover !== null && data[hover] && (
          <div className="chart-tip" style={{ left: `${((pad.l + band * hover + band / 2) / W) * 100}%`, top: `${(y(Math.max(data[hover].a, data[hover].b)) / H) * 100}%` }}>
            {labels[0]} <b>{format(data[hover].a)}</b> · {labels[1]} <b>{format(data[hover].b)}</b>
          </div>
        )}
      </div>
    </div>
  );
}
