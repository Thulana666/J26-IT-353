import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { getArticleStats, getEventOverview } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import geo from "@/lib/geo/sri-lanka-districts.json";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { EventOverview } from "@/components/event-intel/event-overview";
import { OverviewSkeleton } from "@/components/event-intel/overview-skeleton";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "Event Overview | PharmaTwin",
};

export default function EventOverviewPage() {
  return (
    <>
      <PageHeader
        title="Event Overview"
        description="Which districts are affected, by which event, and which medicines they may need."
        mock={false}
      />
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  let data;
  let stats;
  try {
    [data, stats] = await Promise.all([
      getEventOverview(),
      // Only a footnote: the page still works without it.
      getArticleStats().catch((error) => {
        unstable_rethrow(error);
        console.error(error);
        return null;
      }),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return <ErrorState title="Event data could not be loaded" message={error.message} />;
  }

  if (data.reports.length === 0) {
    return (
      <EmptyState
        title={data.migrationMissing ? "Event analysis is not set up" : "No events detected yet"}
        action={
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/dashboard/medicine-impact/articles" />}>
            View collected articles
          </Button>
        }
      >
        {data.migrationMissing
          ? "The article-analysis migration has not been applied to the database yet."
          : "The map appears once analysed articles describe an event in Sri Lanka."}
      </EmptyState>
    );
  }

  return (
    <>
      <EventOverview data={data} />
      <p className="text-xs text-muted-foreground">
        {stats && (
          <>
            <Link href="/dashboard/medicine-impact/articles" className="underline underline-offset-4 hover:text-foreground">
              {formatNumber(stats.stored)} articles
            </Link>{" "}
            collected from {stats.sourceCount} sources.{" "}
          </>
        )}
        {geo.attribution}.
      </p>
    </>
  );
}
