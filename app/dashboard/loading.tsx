import { Skeleton } from "@/components/ui/primitives";

/** Shown while a dashboard route streams in. */
export default function Loading() {
  return (
    <div className="stack-lg" aria-busy="true" aria-label="Loading">
      <div className="stack" style={{ gap: 8 }}>
        <Skeleton h={30} w="26%" />
        <Skeleton h={14} w="52%" />
      </div>
      <div className="kpis">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} h={104} />)}
      </div>
      <div className="grid-2">
        <Skeleton h={280} />
        <Skeleton h={280} />
      </div>
    </div>
  );
}
