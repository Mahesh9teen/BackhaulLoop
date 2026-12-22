"use client";

import { CheckCircle2, ChevronRight, Circle, Lock, Rocket, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAccount } from "@/components/shell/AccountProvider";
import { Badge, CardHeader, IconChip } from "@/components/ui/primitives";
import { backend } from "@/lib/backend";
import { buildChecklist, checklistProgress, ONBOARDING_KEY, SIMULATOR_RUN_KEY } from "@/lib/onboarding";
import { useStoredState } from "@/lib/useStoredState";

interface Counts { trips: number; deliveries: number }

/** Progress is derived from the visitor's real data, not from clicks, so it can never claim a step that did not happen. */
export function GettingStarted() {
  const { user, profile, ledger, refreshKey } = useAccount();
  const [visibility, setVisibility] = useStoredState(ONBOARDING_KEY, "show");
  const [simulatorRun] = useStoredState(SIMULATOR_RUN_KEY, "");
  const [counts, setCounts] = useState<{ userId: string; value: Counts } | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const [trips, deliveries] = await Promise.all([
          backend().from("return_legs").select("id").limit(1),
          backend().from("delivery_requests").select("id").eq("owner_id", userId).limit(1),
        ]);
        if (!cancelled) setCounts({ userId, value: { trips: trips.data?.length ?? 0, deliveries: deliveries.data?.length ?? 0 } });
      } catch {
        /* the checklist simply keeps those steps unchecked */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, refreshKey]);

  const current = counts && counts.userId === userId ? counts.value : { trips: 0, deliveries: 0 };
  const items = useMemo(
    () => buildChecklist({
      signedIn: Boolean(user),
      hasProfile: Boolean(profile?.business_name),
      simulatorRun: simulatorRun === "1",
      tripsPosted: current.trips,
      deliveriesPosted: current.deliveries,
      loopsClosed: ledger.reduce((sum, row) => sum + row.loops, 0),
    }),
    [user, profile, simulatorRun, current.trips, current.deliveries, ledger],
  );
  const progress = checklistProgress(items);

  if (visibility === "hidden") return null;
  return (
    <section className="card stack" aria-labelledby="gs-title" data-testid="getting-started">
      <CardHeader
        icon={<IconChip tone="violet"><Rocket size={17} /></IconChip>}
        title={<span id="gs-title">Getting started</span>}
        sub={progress.complete ? "All set. You have done every step." : `${progress.done} of ${progress.total} done${progress.next ? ` · next: ${progress.next.label}` : ""}`}
        action={<button type="button" className="btn ghost small icon" onClick={() => setVisibility("hidden")} aria-label="Dismiss getting started checklist"><X size={15} /></button>}
      />
      <div className="progress" role="progressbar" aria-label="Getting started progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><span style={{ width: `${progress.percent}%` }} /></div>
      <ol className="checklist">
        {items.map((item) => {
          const locked = item.needsAccount && !user;
          return (
            <li key={item.id} data-done={item.done}>
              <span className="checklist-mark" aria-hidden="true">{item.done ? <CheckCircle2 size={18} /> : locked ? <Lock size={16} /> : <Circle size={18} />}</span>
              <div className="grow">
                <Link href={item.href}>{item.label}</Link>
                <span className="small muted"> · {item.hint}</span>
              </div>
              {item.done ? <Badge tone="green">Done</Badge> : locked ? <Badge tone="amber">Sign in first</Badge> : <ChevronRight size={15} className="faint" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
