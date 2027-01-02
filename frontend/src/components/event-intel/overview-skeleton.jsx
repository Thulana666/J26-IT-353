import { Skeleton } from "@/components/ui/skeleton";

// Same outline as the loaded Event Overview, so nothing jumps.
export function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading affected districts" className="flex flex-col gap-5">
      <div className="flex gap-2 overflow-hidden">
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-32 shrink-0" />)}
      </div>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Skeleton className="h-[540px] sm:h-[700px]" />
        <div className="space-y-3">
          <Skeleton className="h-6 w-48" />
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-9" />)}
        </div>
      </div>
    </div>
  );
}
