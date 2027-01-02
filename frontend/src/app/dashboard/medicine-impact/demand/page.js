import { Suspense } from "react";
import { unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getForecastWorkspace, getRecordedDemand } from "@/lib/data";
import { viewFor } from "@/lib/forecast-view";
import { getNavItem } from "@/lib/navigation";
import { getDemandSummary, getForecastSystem, getObserved } from "./actions";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { RunForecastButton } from "@/components/dashboard/run-forecast-button";
import { DemandSummary } from "@/components/event-forecasts/demand-summary";
import { ForecastDetails } from "@/components/event-forecasts/forecast-details";
import { ForecastSystem } from "@/components/event-forecasts/forecast-system";
import { RecentSales } from "@/components/event-forecasts/recent-sales";
import { OverviewSkeleton } from "@/components/event-intel/overview-skeleton";

const page = getNavItem("/dashboard/medicine-impact/demand");

export const metadata = { title: `${page.title} | PharmaTwin` };

const DESCRIPTIONS = {
  admin: "Recorded sales and expected demand, across all pharmacies and per pharmacy, and the forecasting system.",
  warehouse: "Which medicines are expected to sell more or less, added up over all pharmacies, and where.",
  pharmacy: "What your pharmacy has sold, and what it is expected to sell.",
};

// Events from this many days are named next to the medicines they may affect.
const EVENT_DAYS = 30;

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function DemandPage({ searchParams }) {
  const { profile, access } = await requireUser();
  const view = viewFor(access);
  const series = first((await searchParams).series) ?? null;

  return (
    <>
      <PageHeader title={page.title} description={DESCRIPTIONS[view] ?? page.description} mock={false}>
        {view === "admin" && <RunForecastButton canRun={profile?.status === "active"} />}
      </PageHeader>
      {view ? (
        <Suspense fallback={<OverviewSkeleton />}>
          <Demand view={view} access={access} series={series} />
        </Suspense>
      ) : (
        <EmptyState title="Demand is not available for this account">
          It is shown to pharmacies, warehouses and the PharmaTwin platform admin.
        </EmptyState>
      )}
    </>
  );
}

async function Demand({ view, access, series }) {
  let data;
  try {
    data = await getForecastWorkspace({ view, access, days: EVENT_DAYS });
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return <ErrorState title="Demand could not be loaded" message={error.message} />;
  }

  if (data.setupNeeded) {
    return (
      <EmptyState title={data.pharmacy ? `The district of ${data.pharmacy.name} is not recorded` : "No pharmacy is linked to your organization"}>
        Forecasts need the pharmacy&apos;s district. Ask the PharmaTwin platform admin to set it; the page does not guess a location.
      </EmptyState>
    );
  }

  // Warehouses: totals across pharmacies only. Pharmacies: their own forecast
  // and sales. The admin: both, and the forecasting system.
  const wantsSummary = view === "warehouse" || view === "admin";
  const wantsOwn = view === "pharmacy" || view === "admin";
  const [summary, observed, sales, system] = await Promise.all([
    wantsSummary && data.run ? getDemandSummary(data.run.id) : null,
    view === "pharmacy" && data.run && data.groups.length > 0 ? getObserved({ runId: data.run.id, pharmacyId: data.pharmacy.id }) : null,
    wantsOwn ? loadSales({ view, access }) : null,
    view === "admin" ? getForecastSystem() : null,
  ]);

  if (view === "warehouse" && !data.run) {
    return (
      <EmptyState title="No forecast yet">
        Expected demand appears once the PharmaTwin platform admin has generated a forecast from pharmacy sales.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {wantsSummary && (
        <DemandSummary
          summary={summary}
          today={data.today}
          title={view === "admin" ? "Across all pharmacies" : "Expected demand"}
          events={{ days: EVENT_DAYS, byCategory: Object.fromEntries(data.medicines.map((m) => [m.category, m.events.map((e) => e.label)])) }}
        />
      )}
      {wantsOwn && <ForecastDetails data={data} observed={observed} initialSeries={series} />}
      {wantsOwn && (sales.error ? <ErrorState title="Sales could not be loaded" message={sales.error} /> : <RecentSales data={sales} view={view} />)}
      {view === "admin" && <ForecastSystem system={system} run={data.run} registry={data.registry} />}
    </div>
  );
}

async function loadSales({ view, access }) {
  try {
    return await getRecordedDemand({ view, access, getObserved });
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return { error: error.message };
  }
}
