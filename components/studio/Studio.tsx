"use client";

import { Check, PackagePlus, Route as RouteIcon, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { CanvasEditor, type CanvasDoc } from "@/components/canvas/CanvasEditor";
import { routeIssue, type MapPt } from "@/lib/canvas";
import { locateOnRoute, offsetKm } from "@/lib/geo";
import { project, unproject } from "@/lib/mapView";
import { zoneFor } from "@/lib/zones";

const SAMPLE_ROUTE: MapPt[] = [offsetKm(1.6, 3.3), offsetKm(4.0, 2.9), offsetKm(6.4, 2.1), offsetKm(8.6, 1.6)].map((p) => project(p));
/** Same forward threshold as private.candidate_legs in the database. */
const FORWARD_MIN = 0.02;

type Tab = "route" | "delivery";

export function Studio() {
  const [tab, setTab] = useState<Tab>("route");
  const [route, setRoute] = useState<MapPt[]>([]);
  const [pins, setPins] = useState<Pick<CanvasDoc, "pickup" | "dropoff">>({ pickup: null, dropoff: null });
  const [detour, setDetour] = useState(800);

  const routeProblem = routeIssue(route);
  const { pickup, dropoff } = pins;

  let check: { pickupM: number; dropoffM: number; pickupOk: boolean; dropoffOk: boolean; forwardOk: boolean; zones: string } | null = null;
  if (!routeProblem && pickup && dropoff) {
    const line = route.map(([x, y]) => unproject(x, y));
    const a = locateOnRoute(line, unproject(...pickup));
    const b = locateOnRoute(line, unproject(...dropoff));
    check = {
      pickupM: Math.round(a.distanceM),
      dropoffM: Math.round(b.distanceM),
      pickupOk: a.distanceM <= detour,
      dropoffOk: b.distanceM <= detour,
      forwardOk: b.fraction - a.fraction >= FORWARD_MIN,
      zones: `${zoneFor(unproject(...pickup))} → ${zoneFor(unproject(...dropoff))}`,
    };
  }
  const matches = !!check && check.pickupOk && check.dropoffOk && check.forwardOk;

  return (
    <div className="sim-layout">
      <div className="stack">
        <div className="seg" role="group" aria-label="Canvas">
          <button aria-pressed={tab === "route"} onClick={() => setTab("route")}><RouteIcon size={14} />Return route</button>
          <button aria-pressed={tab === "delivery"} onClick={() => setTab("delivery")}><PackagePlus size={14} />Delivery pins</button>
        </div>
        <div hidden={tab !== "route"}>
          <CanvasEditor mode="route" label="Return route canvas" sampleRoute={SAMPLE_ROUTE} onChange={(d) => setRoute(d.route)} />
        </div>
        <div hidden={tab !== "delivery"}>
          <CanvasEditor mode="pins" label="Pickup and drop-off canvas" onChange={(d) => setPins({ pickup: d.pickup, dropoff: d.dropoff })} />
        </div>
      </div>

      <div className="stack">
        <section className="card stack" aria-labelledby="corridor-title">
          <CardHeader icon={<IconChip><ShieldCheck size={17} /></IconChip>} title={<span id="corridor-title">Corridor check</span>} sub="The same three rules the database applies before it proposes a loop." />
          <div className="field">
            <label htmlFor="studio-detour">Max detour: {detour} m</label>
            <input id="studio-detour" type="range" min={100} max={3000} step={50} value={detour} onChange={(e) => setDetour(Number(e.target.value))} />
          </div>

          {!check ? (
            <p className="muted small" role="status">
              {routeProblem ?? "Now place a pickup and drop-off on the Delivery pins canvas."} Draw a return route, then drop pins to see whether they would match.
            </p>
          ) : (
            <>
              <ul className="checks">
                <Rule ok={check.pickupOk} label="Pickup inside the corridor" detail={`${check.pickupM} m from the route`} />
                <Rule ok={check.dropoffOk} label="Drop-off inside the corridor" detail={`${check.dropoffM} m from the route`} />
                <Rule ok={check.forwardOk} label="Forward only, no backtracking" detail={check.forwardOk ? "Pickup comes before drop-off" : "Drop-off comes first along the road"} />
              </ul>
              <div className="verdict" role="status">
                <Badge tone={matches ? "green" : "red"} dot>{matches ? "Would match" : "Rejected"}</Badge>
                <span className="muted small">Rivals would only ever see “{check.zones}”.</span>
              </div>
            </>
          )}
        </section>

        <section className="card stack">
          <CardHeader title="Canvas shortcuts" sub="Works like a design tool." />
          <dl className="shortcuts">
            <div><dt>Pen · Select · Hand</dt><dd><kbd className="kbd">P</kbd> <kbd className="kbd">V</kbd> <kbd className="kbd">H</kbd></dd></div>
            <div><dt>Zoom</dt><dd><kbd className="kbd">Ctrl</kbd> + scroll · <kbd className="kbd">+</kbd> <kbd className="kbd">−</kbd></dd></div>
            <div><dt>Pan</dt><dd>drag · <kbd className="kbd">Space</kbd> + drag · arrows</dd></div>
            <div><dt>Fit to screen</dt><dd><kbd className="kbd">0</kbd></dd></div>
            <div><dt>Undo · redo</dt><dd><kbd className="kbd">Ctrl</kbd> <kbd className="kbd">Z</kbd> · <kbd className="kbd">Shift</kbd> + <kbd className="kbd">Z</kbd></dd></div>
            <div><dt>Add · move a point</dt><dd>click · drag · grab the line</dd></div>
            <div><dt>Delete · snap</dt><dd><kbd className="kbd">Del</kbd> · <kbd className="kbd">G</kbd></dd></div>
          </dl>
        </section>
      </div>
    </div>
  );
}

function Rule({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="check-row" data-ok={ok}>
      <span className="check-ico" aria-hidden="true">{ok ? <Check size={14} /> : <X size={14} />}</span>
      <span><strong>{label}</strong><small>{detail}</small></span>
    </li>
  );
}
