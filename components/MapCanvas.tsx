"use client";

import type { MouseEvent, ReactNode } from "react";
import { MAP, project, unproject } from "@/lib/mapView";
import { ZONES } from "@/lib/zones";
import type { LngLat } from "@/lib/types";

interface Props {
  children?: ReactNode;
  label: string;
  /** When set, the map becomes click-to-pick and reports the clicked coordinate. */
  onPick?: (point: LngLat) => void;
}

export function MapCanvas({ children, label, onPick }: Props) {
  function handleClick(e: MouseEvent<SVGSVGElement>) {
    if (!onPick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * MAP.width;
    const y = ((e.clientY - rect.top) / rect.height) * MAP.height;
    onPick(unproject(x, y));
  }

  return (
    <svg
      className="map"
      viewBox={`0 0 ${MAP.width} ${MAP.height}`}
      role="img"
      aria-label={label}
      onClick={handleClick}
      style={onPick ? { cursor: "crosshair" } : undefined}
    >
      <rect width={MAP.width} height={MAP.height} fill="var(--map-bg)" />
      {Array.from({ length: 11 }, (_, i) => (
        <line key={`v${i}`} x1={i} x2={i} y1={0} y2={MAP.height} stroke="var(--map-grid)" strokeWidth={0.02} />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <line key={`h${i}`} x1={0} x2={MAP.width} y1={i} y2={i} stroke="var(--map-grid)" strokeWidth={0.02} />
      ))}
      {ZONES.map((z) => {
        const [x, y] = project(z.center);
        return (
          <g key={z.label}>
            <circle className="zone" cx={x} cy={y} r={1.05} />
            <text className="zone-label" x={x} y={y + 0.92}>
              {z.label}
            </text>
          </g>
        );
      })}
      {children}
    </svg>
  );
}
