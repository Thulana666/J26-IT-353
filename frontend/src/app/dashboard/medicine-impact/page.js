import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { MapPinIcon, PillIcon, TriangleAlertIcon } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getArticleStats, getForecastWorkspace } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { viewFor } from "@/lib/forecast-view";
import geo from "@/lib/geo/sri-lanka-districts.json";
import { getNavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { getDemandSummary } from "./demand/actions";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { EventWorkspace } from "@/components/event-forecasts/event-workspace";
import { OverviewSkeleton } from "@/components/event-intel/overview-skeleton";

const page = getNavItem("/dashboard/medicine-impact");

export const metadata = { title: `${page.title} | PharmaTwin` };

const DESCRIPTIONS = {
  admin: "Where events are reported across Sri Lanka, and which medicines they may raise demand for.",
  warehouse: "Where events may raise medicine demand, and which medicines, to plan distribution.",
  pharmacy: "Events in and around your district, and the medicines you may need more of.",
};

const link = "underline underline-offset-4 hover:text-foreground";

// What is going on now first; 90 days for slower events (and quieter months).
const PERIODS = [30, 90];
const BASE_PATH = "/dashboard/medicine-impact";
const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function EventsPage({ searchParams }) {
  const { access } = await requireUser();
  const view = viewFor(access);
  const requested = first((await searchParams).days);
  const days = PERIODS.find((d) => String(d) === requested) ?? PERIODS[0];
  return (
    <>
      <PageHeader title={page.title} description={DESCRIPTIONS[view] ?? page.description} mock={false}>
        {view && <PeriodSwitch days={days} />}
      </PageHeader>
      {view ? (
        <Suspense key={days} fallback={<OverviewSkeleton />}>
          <Workspace view={view} access={access} days={days} />
        </Suspense>
      ) : (
        <EmptyState title="Events are not available for this account">
          They are shown to pharmacies, warehouses and the PharmaTwin platform admin.
        </EmptyState>
      )}
    </>
  );
}

function PeriodSwitch({ days }) {
  return (
    <nav aria-label="Period" className="flex rounded-md border p-0.5">
      {PERIODS.map((d) => (
        <Link
          key={d}
          href={d === PERIODS[0] ? BASE_PATH : `${BASE_PATH}?days=${d}`}
          aria-current={d === days ? "page" : undefined}
          className={cn(
            "inline-flex h-10 items-center rounded px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground sm:h-8",
            d === days && "bg-muted font-medium text-foreground"
          )}
        >
          Last {d} days
        </Link>
      ))}
    </nav>
  );
}

async function Workspace({ view, access, days }) {
  let data;
  let stats;
  try {
    [data, stats] = await Promise.all([
      getForecastWorkspace({ view, access, days }),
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
    return <ErrorState title="Events could not be loaded" message={error.message} />;
  }

  if (data.setupNeeded) {
    return (
      <EmptyState title={data.pharmacy ? `The district of ${data.pharmacy.name} is not recorded` : "No pharmacy is linked to your organization"}>
        Local events need the pharmacy&apos;s district. Ask the PharmaTwin platform admin to set it; the page does not guess a location.
      </EmptyState>
    );
  }

  // Warehouses and the admin: expected demand across pharmacies next to each
  // medicine. Optional; the page works without it.
  const summary = (view === "warehouse" || view === "admin") && data.run ? await getDemandSummary(data.run.id) : null;

  return (
    <>
      <Figures data={data} />
      <EventWorkspace data={data} summary={summary?.ok ? summary : null} longerPeriod={days < PERIODS.at(-1) ? `${BASE_PATH}?days=${PERIODS.at(-1)}` : null} />
      <p className="text-xs text-muted-foreground">
        Events from the last {data.periodDays} days of analysed news.{" "}
        {stats && (
          <>
            <Link href="/dashboard/medicine-impact/news?view=collected" className={link}>
              {formatNumber(stats.stored)} articles
            </Link>{" "}
            collected from {stats.sourceCount} sources; older events and events abroad are in{" "}
            <Link href="/dashboard/medicine-impact/news?view=events" className={link}>News and sources</Link>.{" "}
          </>
        )}
        {geo.attribution}.
      </p>
    </>
  );
}

// A few figures, each counted from stored records.
function Figures({ data }) {
  const { summary, view, scope } = data;
  if (view === "pharmacy") {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label={`Events in ${scope.home}`} value={summary.homeEvents} hint={`Your district, last ${data.periodDays} days`} icon={MapPinIcon} tone={summary.homeEvents ? "warning" : undefined} />
        <StatCard label="Nearby districts with events" value={`${summary.nearbyWithEvents} of ${scope.nearby.length}`} hint={scope.nearby.join(", ")} icon={TriangleAlertIcon} />
        <StatCard label="Medicines you may need more of" value={summary.medicines} hint="Linked to these events, not measured" icon={PillIcon} />
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <StatCard label="Districts with events" value={`${summary.districtsWithEvents} of 25`} hint={`Reported as affected, last ${data.periodDays} days`} icon={MapPinIcon} />
      <StatCard label="Medicines with a possible increase" value={summary.medicines} hint="Linked to these events, not measured" icon={PillIcon} />
      <StatCard label="Events" value={summary.events} hint={`In analysed news, last ${data.periodDays} days`} icon={TriangleAlertIcon} />
    </div>
  );
}
