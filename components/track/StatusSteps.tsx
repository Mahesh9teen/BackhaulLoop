import { completedSteps, TRACKING_STEPS, type SharedStatus } from "@/lib/sharedTracking";

/** Uber-style progress rail. Text and CSS only, so it adds no icons for screen readers to describe. */
export function StatusSteps({ status }: { status: SharedStatus }) {
  const done = completedSteps(status);
  if (done === null) return null;
  return <ol className="steps" aria-label="Delivery progress">
    {TRACKING_STEPS.map((label, i) => {
      const state = i < done ? "done" : i === done ? "current" : "todo";
      return <li key={label} data-state={state} aria-current={state === "current" ? "step" : undefined}>
        <span>{label}</span>
        <span className="sr-only">{state === "done" ? " (done)" : state === "current" ? " (next)" : ""}</span>
      </li>;
    })}
  </ol>;
}
