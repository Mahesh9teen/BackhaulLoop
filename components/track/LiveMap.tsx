"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { projectPoints } from "@/lib/trackingMap";
import { bearingDeg, haversineKm, type GeoPoint } from "@/lib/trackingEta";

type XY = [number, number];

/** Eases a marker from where it is to its new target so the vehicle glides between GPS fixes instead of jumping. */
function useGlide(target: XY, ms = 900): XY {
  const [shown, setShown] = useState<XY>(target);
  const current = useRef<XY>(target);
  useEffect(() => {
    const from = current.current;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 0 : ms;
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = duration === 0 ? 1 : Math.min(1, (now - started) / duration);
      const eased = 1 - (1 - t) ** 3;
      const next: XY = [from[0] + (target[0] - from[0]) * eased, from[1] + (target[1] - from[1]) * eased];
      current.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target[0], target[1], ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

export interface LiveMapProps {
  ariaLabel: string;
  driver: GeoPoint;
  /** Where the delivery is collected. The shared recipient view has none and shows only the van and the drop-off. */
  pickup?: GeoPoint;
  dropoff: GeoPoint;
  /** Positions already received in this tab, oldest first. */
  trail?: readonly GeoPoint[];
  driverLabel: string;
  destinationLabel: string;
  /** Short text shown on the map, for example "about 6 min · 2.1 km". */
  chip?: string;
  caption: string;
}

const ll = (p: GeoPoint): [number, number] => [p.longitude, p.latitude];

/** Uber-style overview: the van glides along its trail towards the destination. Drawn locally; no map tiles or external service. */
export function LiveMap({ ariaLabel, driver, pickup, dropoff, trail = [], driverLabel, destinationLabel, chip, caption }: LiveMapProps) {
  const layout = useMemo(() => {
    const all = [driver, ...(pickup ? [pickup] : []), dropoff, ...trail];
    const projected = projectPoints(all.map(ll));
    let i = 0;
    const van = projected[i++];
    const from = pickup ? projected[i++] : null;
    const to = projected[i++];
    return { van, from, to, trail: projected.slice(i) };
  }, [driver, pickup, dropoff, trail]);

  const [x, y] = useGlide(layout.van);
  const previous = trail.length > 0 ? trail[trail.length - 1] : null;
  const heading = previous && haversineKm(previous, driver) > 0.005 ? bearingDeg(previous, driver) : bearingDeg(driver, dropoff);
  const path = [...layout.trail, layout.van].map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join("L");

  return <figure style={{ margin: 0 }}>
    <svg viewBox="0 0 400 240" role="img" aria-label={ariaLabel} style={{ display: "block", width: "100%", border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
      {[80, 160, 240, 320].map((gx) => <path key={`x${gx}`} d={`M${gx} 0V240`} stroke="var(--border)" />)}
      {[60, 120, 180].map((gy) => <path key={`y${gy}`} d={`M0 ${gy}H400`} stroke="var(--border)" />)}
      {layout.from && <path d={`M${layout.from.join(" ")}L${layout.to.join(" ")}`} stroke="var(--muted)" strokeDasharray="5 5" fill="none" />}
      {!layout.from && <path d={`M${layout.van.join(" ")}L${layout.to.join(" ")}`} stroke="var(--muted)" strokeDasharray="5 5" fill="none" />}
      {layout.trail.length > 0 && <path d={`M${path}`} stroke="#7569ed" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.55} />}
      {layout.from && <g>
        <circle cx={layout.from[0]} cy={layout.from[1]} r={5} fill="#bd6600" stroke="var(--surface)" strokeWidth={2} />
        <text x={layout.from[0]} y={layout.from[1] - 12} textAnchor="middle" fill="var(--text)" fontSize="12">Pickup</text>
      </g>}
      <g>
        <circle cx={layout.to[0]} cy={layout.to[1]} r={7} fill="#16835e" stroke="var(--surface)" strokeWidth={2} />
        <text x={layout.to[0]} y={layout.to[1] - 13} textAnchor="middle" fill="var(--text)" fontSize="12">{destinationLabel}</text>
      </g>
      <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} data-testid="live-vehicle">
        <circle className="live-pulse" r={14} fill="#7569ed" />
        <g transform={`rotate(${heading.toFixed(0)})`}>
          <circle r={9} fill="#7569ed" stroke="var(--surface)" strokeWidth={2} />
          <path d="M0 -6L4.5 4L0 2L-4.5 4Z" fill="#fff" />
        </g>
        <text y={-18} textAnchor="middle" fill="var(--text)" fontSize="12">{driverLabel}</text>
      </g>
      {chip && <g>
        <rect x={10} y={10} rx={9} height={26} width={Math.min(260, 24 + chip.length * 6.6)} fill="var(--surface-solid, var(--surface))" stroke="var(--border-strong, var(--border))" />
        <text x={22} y={27} fill="var(--text)" fontSize="13" fontWeight="600">{chip}</text>
      </g>}
    </svg>
    <figcaption className="small muted">{caption}</figcaption>
  </figure>;
}
