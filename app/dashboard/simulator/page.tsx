import type { Metadata } from "next";
import { Simulator } from "@/components/Simulator";
import { PageHead } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/primitives";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Live simulator" };

export default function Page() {
  return (
    <>
      <PageHead title="Live simulator" description="Five seeded neighbourhood businesses, no login. Run the matcher, then toggle Rival, Sender and Driver views to see Postgres row-level security decide who may see what." />
      {/* useSearchParams (for ?run=1&loop=… deep links) needs a Suspense boundary during static rendering. */}
      <Suspense fallback={<SimulatorSkeleton />}>
        <Simulator />
      </Suspense>
    </>
  );
}

function SimulatorSkeleton() {
  return (
    <div className="stack-lg" aria-busy="true" aria-label="Loading the simulator">
      <Skeleton h={44} w="100%" />
      <div className="kpis">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={96} />)}</div>
      <div className="sim-layout">
        <Skeleton h={460} />
        <div className="stack"><Skeleton h={180} /><Skeleton h={220} /></div>
      </div>
    </div>
  );
}
