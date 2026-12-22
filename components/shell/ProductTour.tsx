"use client";

import { Compass } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRegisterCommands, type Command } from "@/components/command/CommandProvider";
import { Button } from "@/components/ui/Button";
import { useLayer } from "@/components/ui/Modal";
import { START_TOUR_EVENT, startTour } from "@/lib/appEvents";
import { availableSteps, clampIndex, placeCard, TOUR_STORAGE_KEY, type Box, type TourStep } from "@/lib/tour";
import { useIsClient } from "@/lib/useIsClient";
import { useStoredState } from "@/lib/useStoredState";

const SIMULATOR = "/dashboard/simulator";
const CARD = { width: 340, height: 190 };
const PAD = 6;

const isVisible = (selector: string) => {
  const el = document.querySelector(selector);
  return Boolean(el && el.getClientRects().length > 0);
};

/** Spotlight tour. Starts once for a first-time visitor on the simulator, and on demand from the menu, palette or help center. */
export function ProductTour() {
  const isClient = useIsClient();
  const pathname = usePathname();
  const router = useRouter();
  const [seen, setSeen] = useStoredState(TOUR_STORAGE_KEY, "");
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const open = steps.length > 0;
  const step = steps[clampIndex(index, steps.length)];

  const close = useCallback(() => {
    setSteps([]);
    setIndex(0);
    setBox(null);
    setSeen("done");
  }, [setSeen]);

  const begin = useCallback(() => {
    const found = availableSteps(isVisible);
    if (found.length === 0) return;
    setIndex(0);
    setSteps(found);
  }, []);

  // A request from elsewhere (menu, palette, help center) always plays the full tour, which begins on the simulator.
  useEffect(() => {
    const onStart = () => {
      if (pathname === SIMULATOR) begin();
      else router.push(`${SIMULATOR}?tour=1`);
    };
    window.addEventListener(START_TOUR_EVENT, onStart);
    return () => window.removeEventListener(START_TOUR_EVENT, onStart);
  }, [begin, pathname, router]);

  // Auto-start: first visit to the simulator, or arriving with ?tour=1.
  useEffect(() => {
    if (pathname !== SIMULATOR) return;
    const requested = new URLSearchParams(window.location.search).get("tour") === "1";
    if (!requested && seen === "done") return;
    const timer = window.setTimeout(begin, 900);
    return () => window.clearTimeout(timer);
  }, [pathname, seen, begin]);

  useLayer(open, close, card);

  useEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(step.selector);
    if (!el) return;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, step]);

  const commands = useMemo<Command[]>(
    () => [{ id: "act:tour", label: "Take the product tour", group: "Actions", icon: <Compass size={16} />, keywords: ["guide", "walkthrough", "onboarding", "help", "intro"], run: startTour }],
    [],
  );
  useRegisterCommands("tour", commands);

  if (!isClient || !open || !step) return null;
  const last = index >= steps.length - 1;
  const spot = box && { top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 };
  const pos = box ? placeCard(box, CARD, { width: window.innerWidth, height: window.innerHeight }) : { top: 80, left: 24 };

  return createPortal(
    <div className="tour-layer">
      <div className="tour-block" aria-hidden="true" />
      {spot && <div className="tour-spot" style={spot} aria-hidden="true" />}
      <div ref={card} className="tour-card" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} tabIndex={-1} style={{ top: pos.top, left: pos.left, width: CARD.width }}>
        <p className="xs faint" role="status" aria-live="polite" style={{ margin: 0 }}>Step {index + 1} of {steps.length}</p>
        <h2 id={titleId} className="tour-title">{step.title}</h2>
        <p id={bodyId} className="small muted" style={{ margin: 0 }}>{step.body}</p>
        <div className="row-between" style={{ marginTop: 6 }}>
          <Button variant="ghost" size="sm" onClick={close}>Skip tour</Button>
          <div className="btn-row">
            {index > 0 && <Button size="sm" onClick={() => setIndex((i) => i - 1)}>Back</Button>}
            <Button size="sm" variant="primary" data-autofocus onClick={() => (last ? close() : setIndex((i) => i + 1))}>{last ? "Done" : "Next"}</Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
