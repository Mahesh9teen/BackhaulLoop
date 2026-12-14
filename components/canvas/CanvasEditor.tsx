"use client";

import { useReducedMotion } from "framer-motion";
import { Eraser, Hand, Magnet, MapPin, Maximize2, Minus, MousePointer2, PenLine, Plus, Redo2, Sparkles, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import {
  clampToMap, clampView, createHistory, distanceKm, fitView, formatKm, gridStep, insertPoint, mapToScreen, movePoint, nearestOnPolyline,
  nearestPoint, panBy, pinchView, polylineLengthKm, pushHistory, redo, removePoint, roundPt, routeIssue, scaleBar, screenToMap, snapPoint,
  undo, zoomAt, zoomLimits, type History, type MapPt, type ScreenPt, type Size, type View, type ZoomLimits,
} from "@/lib/canvas";
import { MAP, project, unproject } from "@/lib/mapView";
import { zoneFor, ZONES } from "@/lib/zones";

export type CanvasMode = "route" | "pins";
export interface CanvasDoc { route: MapPt[]; pickup: MapPt | null; dropoff: MapPt | null }
type Tool = "select" | "draw" | "hand";
type Target = { kind: "vertex"; index: number } | { kind: "pickup" } | { kind: "dropoff" };
type Gesture =
  | { type: "pan"; start: ScreenPt; startView: View; moved: boolean; click: "place" | "deselect" | "none" }
  | { type: "drag"; target: Target };

interface Props {
  mode: CanvasMode;
  label: string;
  onChange: (doc: CanvasDoc) => void;
  /** Route mode: a ready-made route the user can drop in with one click. */
  sampleRoute?: MapPt[];
}

const EMPTY: CanvasDoc = { route: [], pickup: null, dropoff: null };
const PIN_LIFT = 14; // the pin body sits this many px above the point it marks
const SNAP_KM = 0.25;
const ZONE_PTS = ZONES.map((z) => ({ label: z.label, at: project(z.center) as MapPt }));

const same = (a: Target | null, b: Target | null) => (!a && !b) || (!!a && !!b && a.kind === b.kind && (a.kind !== "vertex" || (b.kind === "vertex" && a.index === b.index)));

function pointOf(doc: CanvasDoc, t: Target): MapPt | null {
  if (t.kind === "vertex") return doc.route[t.index] ?? null;
  return t.kind === "pickup" ? doc.pickup : doc.dropoff;
}

function withPoint(doc: CanvasDoc, t: Target, p: MapPt): CanvasDoc {
  if (t.kind === "vertex") return { ...doc, route: movePoint(doc.route, t.index, p) };
  return t.kind === "pickup" ? { ...doc, pickup: p } : { ...doc, dropoff: p };
}

export function CanvasEditor({ mode, label, onChange, sampleRoute }: Props) {
  const reduce = useReducedMotion();
  const clipId = useId();
  const descId = useId();
  const stageRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [history, setHistory] = useState<History<CanvasDoc>>(() => createHistory(EMPTY));
  const [draft, setDraft] = useState<CanvasDoc | null>(null);
  const [tool, setTool] = useState<Tool>("draw");
  const [selected, setSelected] = useState<Target | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  const [snap, setSnap] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const [cursor, setCursor] = useState<MapPt | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const viewRef = useRef<View | null>(null);
  const sizeRef = useRef<Size | null>(null);
  const limitsRef = useRef<ZoomLimits | null>(null);
  const touchedRef = useRef(false);
  const gestureRef = useRef<Gesture | null>(null);
  const draftRef = useRef<CanvasDoc | null>(null);
  const pointersRef = useRef(new Map<number, ScreenPt>());
  const pinchRef = useRef<{ view: View; a: number; b: number; a0: ScreenPt; b0: ScreenPt } | null>(null);
  const animRef = useRef(0);
  const hintTimer = useRef(0);

  const doc = draft ?? history.present;
  const interactive = !!view && !!size;

  // ---- view plumbing ------------------------------------------------------------------------
  const applyView = useCallback((next: View) => {
    const clamped = sizeRef.current ? clampView(next, sizeRef.current) : next;
    viewRef.current = clamped;
    setView(clamped);
  }, []);

  const animateTo = useCallback(
    (target: View) => {
      cancelAnimationFrame(animRef.current);
      const from = viewRef.current;
      if (reduce || !from) {
        applyView(target);
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 180);
        const e = 1 - (1 - k) ** 3;
        applyView({ scale: from.scale + (target.scale - from.scale) * e, tx: from.tx + (target.tx - from.tx) * e, ty: from.ty + (target.ty - from.ty) * e });
        if (k < 1) animRef.current = requestAnimationFrame(step);
      };
      animRef.current = requestAnimationFrame(step);
    },
    [applyView, reduce],
  );

  const zoomBy = useCallback(
    (factor: number, anchor?: ScreenPt) => {
      const v = viewRef.current;
      const s = sizeRef.current;
      const limits = limitsRef.current;
      if (!v || !s || !limits) return;
      touchedRef.current = true;
      animateTo(zoomAt(v, factor, anchor ?? [s.width / 2, s.height / 2], limits));
    },
    [animateTo],
  );

  const fit = useCallback(() => {
    if (!sizeRef.current) return;
    touchedRef.current = false;
    animateTo(fitView(sizeRef.current));
  }, [animateTo]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width < 50 || height < 50) return;
      const next = { width, height };
      sizeRef.current = next;
      limitsRef.current = zoomLimits(fitView(next).scale);
      setSize(next);
      applyView(touchedRef.current && viewRef.current ? viewRef.current : fitView(next));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyView]);

  const flashHint = useCallback((text: string) => {
    setHint(text);
    window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(null), 1600);
  }, []);

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms around the cursor. A plain wheel keeps scrolling the page.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const v = viewRef.current;
      const limits = limitsRef.current;
      if (!v || !limits) return;
      if (!(e.ctrlKey || e.metaKey)) {
        flashHint("Hold Ctrl (or ⌘) and scroll to zoom");
        return;
      }
      e.preventDefault();
      cancelAnimationFrame(animRef.current);
      const rect = el.getBoundingClientRect();
      touchedRef.current = true;
      applyView(zoomAt(v, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.005), [e.clientX - rect.left, e.clientY - rect.top], limits));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyView, flashHint]);

  useEffect(
    () => () => {
      cancelAnimationFrame(animRef.current);
      window.clearTimeout(hintTimer.current);
    },
    [],
  );

  // ---- document edits -----------------------------------------------------------------------
  const commit = (next: CanvasDoc) => {
    const h = pushHistory(history, next);
    if (h === history) return;
    setHistory(h);
    onChange(next);
  };

  const doUndo = () => {
    const h = undo(history);
    if (h === history) return;
    setHistory(h);
    setSelected(null);
    onChange(h.present);
  };
  const doRedo = () => {
    const h = redo(history);
    if (h === history) return;
    setHistory(h);
    setSelected(null);
    onChange(h.present);
  };

  const place = (raw: MapPt) => {
    const p = roundPt(clampToMap(snap ? snapPoint(raw, SNAP_KM) : raw));
    if (mode === "route") {
      commit({ ...doc, route: [...doc.route, p] });
      setSelected({ kind: "vertex", index: doc.route.length });
      return;
    }
    if (!doc.pickup || doc.dropoff) {
      commit({ ...doc, pickup: p, dropoff: null });
      setSelected({ kind: "pickup" });
    } else {
      commit({ ...doc, dropoff: p });
      setSelected({ kind: "dropoff" });
      setTool("select");
    }
  };

  const deleteSelected = () => {
    if (!selected) return;
    if (selected.kind === "vertex") commit({ ...doc, route: removePoint(doc.route, selected.index) });
    else commit(selected.kind === "pickup" ? { ...doc, pickup: null } : { ...doc, dropoff: null });
    setSelected(null);
  };

  const clearAll = () => {
    commit(EMPTY);
    setSelected(null);
  };

  const useSample = () => {
    if (!sampleRoute) return;
    commit({ ...EMPTY, route: sampleRoute });
    setSelected(null);
    setTool("select");
    fit();
  };

  // ---- pointer handling ---------------------------------------------------------------------
  const local = (e: PointerEvent): ScreenPt => {
    const rect = stageRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  function hitTarget(d: CanvasDoc, pt: ScreenPt, v: View, radius: number): Target | null {
    if (mode === "route") {
      const i = nearestPoint(d.route, pt, v, radius);
      return i >= 0 ? { kind: "vertex", index: i } : null;
    }
    let best: Target | null = null;
    let bestDist = radius + 4;
    for (const [kind, p] of [["pickup", d.pickup], ["dropoff", d.dropoff]] as const) {
      if (!p) continue;
      const s = mapToScreen(v, p);
      const dist = Math.hypot(s[0] - pt[0], s[1] - (pt[1] + PIN_LIFT));
      if (dist <= bestDist) {
        best = { kind };
        bestDist = dist;
      }
    }
    return best;
  }

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const v = viewRef.current;
    if (!v) return;
    stageRef.current?.focus({ preventScroll: true });
    const pt = local(e);
    pointersRef.current.set(e.pointerId, pt);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // capture is only a convenience; gestures still work without it
    }
    cancelAnimationFrame(animRef.current);
    touchedRef.current = true;

    if (pointersRef.current.size === 2) {
      const [[idA, a0], [idB, b0]] = [...pointersRef.current.entries()];
      pinchRef.current = { view: v, a: idA, b: idB, a0, b0 };
      gestureRef.current = null;
      draftRef.current = null;
      setDraft(null);
      setPanning(true);
      return;
    }

    if (e.button === 1 || tool === "hand" || spaceDown) {
      gestureRef.current = { type: "pan", start: pt, startView: v, moved: false, click: "none" };
      setPanning(true);
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const target = hitTarget(doc, pt, v, e.pointerType === "touch" ? 20 : 12);
    if (target) {
      setSelected(target);
      gestureRef.current = { type: "drag", target };
      return;
    }

    if (tool === "select" && mode === "route") {
      const seg = nearestOnPolyline(doc.route, pt, v, 9);
      if (seg) {
        const next = { ...doc, route: insertPoint(doc.route, seg.segment + 1, roundPt(seg.point)) };
        draftRef.current = next;
        setDraft(next);
        const t: Target = { kind: "vertex", index: seg.segment + 1 };
        setSelected(t);
        gestureRef.current = { type: "drag", target: t };
        return;
      }
    }
    gestureRef.current = { type: "pan", start: pt, startView: v, moved: false, click: tool === "draw" ? "place" : "deselect" };
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const v = viewRef.current;
    if (!v) return;
    const pt = local(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, pt);

    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2 && limitsRef.current) {
      const a1 = pointersRef.current.get(pinch.a);
      const b1 = pointersRef.current.get(pinch.b);
      if (a1 && b1) applyView(pinchView(pinch.view, pinch.a0, pinch.b0, a1, b1, limitsRef.current));
      return;
    }

    const g = gestureRef.current;
    if (!g) {
      if (e.pointerType === "mouse") {
        setCursor(screenToMap(v, pt));
        const h = hitTarget(doc, pt, v, 12);
        setHover((cur) => (same(cur, h) ? cur : h));
      }
      return;
    }

    if (g.type === "pan") {
      if (!g.moved && Math.hypot(pt[0] - g.start[0], pt[1] - g.start[1]) > 4) {
        g.moved = true;
        setPanning(true);
      }
      if (g.moved) applyView(panBy(g.startView, pt[0] - g.start[0], pt[1] - g.start[1]));
      return;
    }

    const lift = g.target.kind === "vertex" ? 0 : PIN_LIFT;
    const raw = screenToMap(v, [pt[0], pt[1] + lift]);
    const p = roundPt(clampToMap(snap ? snapPoint(raw, SNAP_KM) : raw));
    const next = withPoint(draftRef.current ?? history.present, g.target, p);
    draftRef.current = next;
    setDraft(next);
    setCursor(p);
  };

  const endPointer = (e: PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const pt = local(e);
    pointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);

    if (pinchRef.current) {
      if (pointersRef.current.size < 2) pinchRef.current = null;
      if (pointersRef.current.size === 0) setPanning(false);
      gestureRef.current = null;
      return;
    }

    const g = gestureRef.current;
    gestureRef.current = null;
    setPanning(false);
    if (!g) return;

    if (g.type === "drag") {
      const next = draftRef.current;
      draftRef.current = null;
      setDraft(null);
      if (next && !cancelled) commit(next);
      return;
    }
    if (cancelled || g.moved || !viewRef.current) return;
    if (g.click === "place") place(screenToMap(viewRef.current, pt));
    else if (g.click === "deselect") setSelected(null);
  };

  // ---- keyboard -----------------------------------------------------------------------------
  const nudge = (dx: number, dy: number) => {
    if (!selected) return false;
    const p = pointOf(doc, selected);
    if (!p) return false;
    commit(withPoint(doc, selected, roundPt(clampToMap([p[0] + dx, p[1] + dy]))));
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const run = (fn: () => void) => {
      e.preventDefault();
      fn();
    };

    if (e.key === " ") return run(() => setSpaceDown(true));
    if (mod && key === "z") return run(e.shiftKey ? doRedo : doUndo);
    if (mod && key === "y") return run(doRedo);
    if (mod || e.altKey) return;

    if (key === "v") return run(() => setTool("select"));
    if (key === "p") return run(() => setTool("draw"));
    if (key === "h") return run(() => setTool("hand"));
    if (key === "g") return run(() => setSnap((s) => !s));
    if (key === "+" || key === "=") return run(() => zoomBy(1.4));
    if (key === "-" || key === "_") return run(() => zoomBy(1 / 1.4));
    if (key === "0" || key === "!") return run(fit);
    if (key === "delete" || key === "backspace") return run(deleteSelected);
    if (key === "escape") return run(() => (selected ? setSelected(null) : setTool("select")));

    if (key === "enter") {
      return run(() => {
        const v = viewRef.current;
        const s = sizeRef.current;
        if (tool !== "draw" || !v || !s) setTool("select");
        else place(screenToMap(v, [s.width / 2, s.height / 2]));
      });
    }

    const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (arrow) {
      run(() => {
        const step = e.shiftKey ? 0.25 : 0.05;
        if (nudge(arrow[0] * step, arrow[1] * step)) return;
        const v = viewRef.current;
        if (v) applyView(panBy(v, -arrow[0] * 60, -arrow[1] * 60));
      });
    }
  };

  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === " ") setSpaceDown(false);
  };

  // ---- derived display values ---------------------------------------------------------------
  const fitScale = size ? fitView(size).scale : 1;
  const zoomPct = view ? Math.round((view.scale / fitScale) * 100) : 100;
  const routeKm = polylineLengthKm(doc.route);
  const issue = mode === "route" && doc.route.length > 0 ? routeIssue(doc.route) : null;
  const pinKm = doc.pickup && doc.dropoff ? distanceKm(doc.pickup, doc.dropoff) : null;
  const status =
    mode === "route"
      ? `${doc.route.length} point${doc.route.length === 1 ? "" : "s"}${doc.route.length > 1 ? `, ${formatKm(routeKm)}` : ""}`
      : doc.pickup && doc.dropoff
        ? `${zoneFor(unproject(...doc.pickup))} to ${zoneFor(unproject(...doc.dropoff))}`
        : doc.pickup
          ? "Pickup placed. Place the drop-off."
          : "Place the pickup.";
  const cursorStyle = panning ? "grabbing" : tool === "hand" || spaceDown ? "grab" : hover ? "move" : tool === "draw" ? "crosshair" : "default";

  return (
    <div className="cv" data-tool={tool}>
      <div
        ref={stageRef}
        className="cv-stage"
        tabIndex={0}
        role="application"
        aria-label={label}
        aria-describedby={descId}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => setSpaceDown(false)}
      >
        {interactive && view && size && (
          <svg
            width={size.width}
            height={size.height}
            style={{ cursor: cursorStyle }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => endPointer(e, false)}
            onPointerCancel={(e) => endPointer(e, true)}
            onPointerLeave={() => setCursor(null)}
            onContextMenu={(e) => e.preventDefault()}
            aria-hidden="true"
          >
            <Scene mode={mode} doc={doc} view={view} size={size} tool={tool} selected={selected} hover={hover} cursor={cursor} clipId={clipId} />
          </svg>
        )}
      </div>

      <span id={descId} className="sr-only">
        Pan and zoom canvas. Press P to draw, V to select, H for the hand tool. Press Enter to place a point at the centre of the view, then use the arrow keys to nudge it. Control and scroll zooms. Control Z undoes.
      </span>
      <span className="sr-only" role="status" aria-live="polite">{status}</span>

      <div className="cv-toolbar" role="toolbar" aria-label="Canvas tools">
        <ToolBtn label="Select and move" keys="V" icon={<MousePointer2 size={16} />} active={tool === "select"} onClick={() => setTool("select")} />
        <ToolBtn label={mode === "route" ? "Draw route" : "Place pins"} keys="P" icon={mode === "route" ? <PenLine size={16} /> : <MapPin size={16} />} active={tool === "draw"} onClick={() => setTool("draw")} />
        <ToolBtn label="Hand (pan)" keys="H" icon={<Hand size={16} />} active={tool === "hand"} onClick={() => setTool("hand")} />
        <span className="cv-sep" />
        <ToolBtn label="Undo" keys="Ctrl Z" icon={<Undo2 size={16} />} disabled={history.past.length === 0} onClick={doUndo} />
        <ToolBtn label="Redo" keys="Ctrl Shift Z" icon={<Redo2 size={16} />} disabled={history.future.length === 0} onClick={doRedo} />
        <ToolBtn label="Delete selected" keys="Del" icon={<Trash2 size={16} />} disabled={!selected} onClick={deleteSelected} />
        <span className="cv-sep" />
        <ToolBtn label="Snap to grid" keys="G" icon={<Magnet size={16} />} active={snap} onClick={() => setSnap((s) => !s)} />
        {sampleRoute && <ToolBtn label="Use a sample route" icon={<Sparkles size={16} />} onClick={useSample} />}
        <ToolBtn label="Clear canvas" icon={<Eraser size={16} />} disabled={doc.route.length === 0 && !doc.pickup && !doc.dropoff} onClick={clearAll} />
      </div>

      <div className="cv-zoom" role="group" aria-label="Zoom">
        <ToolBtn label="Zoom out" keys="-" icon={<Minus size={16} />} onClick={() => zoomBy(1 / 1.4)} />
        <button type="button" className="cv-pct" onClick={fit} title="Fit to screen (0)" aria-label={`Zoom ${zoomPct} percent. Fit to screen`}>{zoomPct}%</button>
        <ToolBtn label="Zoom in" keys="+" icon={<Plus size={16} />} onClick={() => zoomBy(1.4)} />
        <ToolBtn label="Fit to screen" keys="0" icon={<Maximize2 size={15} />} onClick={fit} />
      </div>

      <div className="cv-info" aria-hidden="true">
        <span className="cv-chip">{status}</span>
        {pinKm !== null && <span className="cv-chip">{formatKm(pinKm)}</span>}
        {issue && <span className="cv-chip warn">{issue}</span>}
        {cursor && <span className="cv-chip mono">E {cursor[0].toFixed(2)} · N {(MAP.height - cursor[1]).toFixed(2)} km</span>}
      </div>

      {view && <ScaleBar scale={view.scale} />}
      {hint && <div className="cv-hint" role="note">{hint}</div>}
      {!interactive && <div className="cv-loading" aria-hidden="true" />}
    </div>
  );
}

function ToolBtn({ label, keys, icon, active, disabled, onClick }: { label: string; keys?: string; icon: ReactNode; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="cv-btn" aria-label={label} aria-pressed={active} title={keys ? `${label} (${keys})` : label} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  );
}

function ScaleBar({ scale }: { scale: number }) {
  const bar = scaleBar(scale);
  return (
    <div className="cv-scale" aria-hidden="true">
      <span>{formatKm(bar.km)}</span>
      <i style={{ width: bar.px }} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The drawing. Everything is rendered in screen space so lines, handles and text stay crisp at any zoom.
// ---------------------------------------------------------------------------------------------
interface SceneProps {
  mode: CanvasMode;
  doc: CanvasDoc;
  view: View;
  size: Size;
  tool: Tool;
  selected: Target | null;
  hover: Target | null;
  cursor: MapPt | null;
  clipId: string;
}

function Scene({ mode, doc, view, size, tool, selected, hover, cursor, clipId }: SceneProps) {
  const tl = mapToScreen(view, [0, 0]);
  const frameW = MAP.width * view.scale;
  const frameH = MAP.height * view.scale;
  const step = gridStep(view.scale);
  const vLines = Array.from({ length: Math.floor(MAP.width / step) + 1 }, (_, i) => i * step);
  const hLines = Array.from({ length: Math.floor(MAP.height / step) + 1 }, (_, i) => i * step);
  const isMajor = (n: number) => Math.abs(n - Math.round(n)) < 1e-6;
  const pts = doc.route.map((p) => mapToScreen(view, p));
  const poly = pts.map((p) => p.join(",")).join(" ");
  const last = pts[pts.length - 1];
  const cursorScreen = cursor ? mapToScreen(view, cursor) : null;

  return (
    <>
      <rect width={size.width} height={size.height} className="cv-canvas" />
      <defs>
        <clipPath id={clipId}><rect x={tl[0]} y={tl[1]} width={frameW} height={frameH} rx={6} /></clipPath>
      </defs>
      <rect x={tl[0]} y={tl[1]} width={frameW} height={frameH} rx={6} className="cv-frame" />

      <g clipPath={`url(#${clipId})`}>
        {vLines.map((x) => <line key={`v${x}`} x1={tl[0] + x * view.scale} x2={tl[0] + x * view.scale} y1={tl[1]} y2={tl[1] + frameH} className={isMajor(x) ? "cv-grid major" : "cv-grid"} />)}
        {hLines.map((y) => <line key={`h${y}`} y1={tl[1] + y * view.scale} y2={tl[1] + y * view.scale} x1={tl[0]} x2={tl[0] + frameW} className={isMajor(y) ? "cv-grid major" : "cv-grid"} />)}
        {ZONE_PTS.map((z) => {
          const [x, y] = mapToScreen(view, z.at);
          return (
            <g key={z.label}>
              <circle cx={x} cy={y} r={1.05 * view.scale} className="cv-zone" />
              <text x={x} y={y + 0.92 * view.scale} className="cv-zone-label">{z.label}</text>
            </g>
          );
        })}
      </g>

      {mode === "route" && pts.length > 0 && (
        <g>
          {pts.length > 1 && (
            <>
              <polyline points={poly} className="cv-route-casing" />
              <polyline points={poly} className="cv-route" />
              {pts.slice(1).map((b, i) => {
                const a = pts[i];
                if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 44) return null;
                const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
                const mid: ScreenPt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
                return (
                  <g key={`arrow${i}`}>
                    {tool === "select" && <circle cx={mid[0]} cy={mid[1]} r={10} className="cv-split" />}
                    <path d="M-4.5 -4 L3.5 0 L-4.5 4" transform={`translate(${mid[0]} ${mid[1]}) rotate(${angle})`} className="cv-arrow" />
                  </g>
                );
              })}
            </>
          )}
          {tool === "draw" && cursorScreen && <line x1={last[0]} y1={last[1]} x2={cursorScreen[0]} y2={cursorScreen[1]} className="cv-rubber" />}
          {pts.map((p, i) => {
            const isSel = selected?.kind === "vertex" && selected.index === i;
            const isHover = hover?.kind === "vertex" && hover.index === i;
            const role = i === 0 ? "start" : i === pts.length - 1 ? "end" : "mid";
            return (
              <g key={i}>
                {isSel && <circle cx={p[0]} cy={p[1]} r={12} className="cv-select-ring" />}
                <circle cx={p[0]} cy={p[1]} r={isHover || isSel ? 7 : 6} className={`cv-vertex ${role}`} />
                {pts.length > 1 && role !== "mid" && <text x={p[0]} y={p[1] - 14} className="cv-point-label">{role === "start" ? "Start" : "Home"}</text>}
              </g>
            );
          })}
        </g>
      )}

      {mode === "pins" && (
        <g>
          {doc.pickup && doc.dropoff && (() => {
            const a = mapToScreen(view, doc.pickup);
            const b = mapToScreen(view, doc.dropoff);
            const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
            const mid: ScreenPt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            return (
              <g>
                <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="cv-link" />
                <path d="M-5 -4.5 L4 0 L-5 4.5" transform={`translate(${mid[0]} ${mid[1]}) rotate(${angle})`} className="cv-arrow" />
              </g>
            );
          })()}
          {doc.pickup && <Pin at={mapToScreen(view, doc.pickup)} letter="A" tone="a" selected={selected?.kind === "pickup"} hovered={hover?.kind === "pickup"} />}
          {doc.dropoff && <Pin at={mapToScreen(view, doc.dropoff)} letter="B" tone="b" selected={selected?.kind === "dropoff"} hovered={hover?.kind === "dropoff"} />}
        </g>
      )}
    </>
  );
}

function Pin({ at, letter, tone, selected, hovered }: { at: ScreenPt; letter: string; tone: "a" | "b"; selected: boolean; hovered: boolean }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]}) scale(${hovered || selected ? 1.08 : 1})`}>
      <ellipse cx={0} cy={0} rx={6} ry={2.4} className="cv-pin-shadow" />
      {selected && <circle cx={0} cy={-PIN_LIFT - 4} r={20} className="cv-select-ring" />}
      <path d="M0 0 C-3 -7 -12 -11 -12 -21 A12 12 0 1 1 12 -21 C12 -11 3 -7 0 0Z" className={`cv-pin ${tone}`} />
      <text x={0} y={-17} className="cv-pin-letter">{letter}</text>
    </g>
  );
}
