export const ONBOARDING_KEY = "bhl-onboarding";
export const SIMULATOR_RUN_KEY = "bhl-simulator-run";

export interface ChecklistInput {
  signedIn: boolean;
  hasProfile: boolean;
  simulatorRun: boolean;
  tripsPosted: number;
  deliveriesPosted: number;
  loopsClosed: number;
}

export interface ChecklistItem {
  id: "simulator" | "account" | "profile" | "trip" | "delivery" | "loop";
  label: string;
  hint: string;
  href: string;
  done: boolean;
  /** Steps that need an account stay locked until the visitor signs in. */
  needsAccount: boolean;
}

export function buildChecklist(i: ChecklistInput): ChecklistItem[] {
  const gated = (done: boolean) => i.signedIn && done;
  return [
    { id: "simulator", label: "Run the live simulator", hint: "See empty return legs become pooled loops. No account needed.", href: "/dashboard/simulator", done: i.simulatorRun, needsAccount: false },
    { id: "account", label: "Create your account", hint: "Enter your email, confirm the 6-digit code we send, and add your details.", href: "/account", done: i.signedIn, needsAccount: false },
    { id: "profile", label: "Describe your vehicle in Fleet DNA", hint: "Matching uses it to block unsafe cargo pairings.", href: "/dashboard/fleet", done: gated(i.hasProfile), needsAccount: true },
    { id: "trip", label: "Post a return trip", hint: "Draw the route your van already drives home.", href: "/dashboard/routes", done: gated(i.tripsPosted > 0), needsAccount: true },
    { id: "delivery", label: "Post a delivery", hint: "Describe what needs to travel and when.", href: "/dashboard/deliveries", done: gated(i.deliveriesPosted > 0), needsAccount: true },
    { id: "loop", label: "Close your first loop", hint: "Accept a match, hand over with photos and see the ledger update.", href: "/dashboard/loops", done: gated(i.loopsClosed > 0), needsAccount: true },
  ];
}

export function checklistProgress(items: readonly ChecklistItem[]) {
  const done = items.filter((i) => i.done).length;
  const total = items.length;
  return {
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    complete: total > 0 && done === total,
    next: items.find((i) => !i.done) ?? null,
  };
}
