import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { CalendarClockIcon, MapPinIcon, PillIcon, TriangleAlertIcon } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getForecastWorkspace } from "@/lib/data";
import { PROVENANCE_LABELS } from "@/lib/forecasts";
import { viewFor } from "@/lib/forecast-view";
import { getNavItem } from "@/lib/navigation";
import { getForecastSystem, getObserved } from "./actions";
import { EmptyState, ErrorState } from "@/components/app/states";
import { DemandWorkspace } from "@/components/event-forecasts/demand-workspace";
import { OverviewSkeleton } from "@/components/event-intel/overview-skeleton";
import { PageHeader } from "@/components/dashboard/page-header";
import { RunForecastButton } from "@/components/dashboard/run-forecast-button";
import { StatCard } from "@/components/dashboard/stat-card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const page = getNavItem("/dashboard/medicine-impact/forecasts");

export const metadata = { title: `${page.title} | PharmaTwin` };

const DESCRIPTIONS = {
  admin: "What is happening across Sri Lanka, and whether the forecasts can be relied on.",
  warehouse: "Where in Sri Lanka events may raise medicine demand, and which medicines.",
  pharmacy: "Medicines your pharmacy may need more of, and why.",
};

const stamp = (iso) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Asia/Colombo" }) : "–";
const day = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");

export default async function ForecastsPage() {
  const { profile, access } = await requireUser();
  const view = viewFor(access);
  const canRun = view === "admin" && profile?.status === "active";

  return (
    <>
      <PageHeader title={page.title} description={DESCRIPTIONS[view] ?? page.description} mock={false}>
        {view === "admin" && <RunForecastButton canRun={canRun} />}
      </PageHeader>
      {view ? (
        <Suspense fallback={<OverviewSkeleton />}>
          <Workspace view={view} access={access} />
        </Suspense>
      ) : (
        <EmptyState title="Event forecasts are not available for this account">
          They are shown to pharmacies, warehouses and the PharmaTwin administrator.
        </EmptyState>
      )}
    </>
  );
}

async function Workspace({ view, access }) {
  let data;
  try {
    data = await getForecastWorkspace({ view, access });
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return <ErrorState title="Event forecasts could not be loaded" message={error.message} />;
  }

  if (data.setupNeeded) {
    return (
      <EmptyState title={data.pharmacy ? `The district of ${data.pharmacy.name} is not recorded` : "No pharmacy is linked to your organization"}>
        Local events and forecasts need the pharmacy&apos;s district. Ask the PharmaTwin administrator to set it; the page does not guess a location.
      </EmptyState>
    );
  }

  const [observed, system] = await Promise.all([
    view === "pharmacy" && data.run && data.groups.length > 0 ? getObserved({ runId: data.run.id, pharmacyId: data.pharmacy.id }) : null,
    view === "admin" ? getForecastSystem() : null,
  ]);

  return (
    <>
      <Overview data={data} />
      <DemandWorkspace data={data} observed={observed} />
      {view === "admin" && <ForecastSystem system={system} run={data.run} registry={data.registry} />}
      <p className="text-xs text-muted-foreground">
        Events from the last {data.periodDays} days of analysed news. More detail on{" "}
        <Link href="/dashboard/medicine-impact" className="underline underline-offset-4 hover:text-foreground">Event Overview</Link>.
      </p>
    </>
  );
}

// Section 1: a few figures, each counted from stored records.
function Overview({ data }) {
  const { summary, view, run, groups, scope } = data;
  const lastDay = groups[0]?.days.at(-1)?.date;
  const expired = lastDay && lastDay < data.today;
  const forecastCard = run && groups.length > 0 ? (
    <StatCard
      label="Forecast"
      value={expired ? "Out of date" : `${groups.length} medicine${groups.length === 1 ? "" : "s"}`}
      hint={`${day(groups[0].days[0]?.date)} to ${day(lastDay)}${run.data_provenance !== "pos" ? " · experimental, demo sales" : ""}`}
      icon={CalendarClockIcon}
      tone={expired ? "warning" : undefined}
    />
  ) : (
    <StatCard label="Forecast" value="Not available" hint={view === "pharmacy" ? "No forecast for your pharmacy yet" : "No forecast generated yet"} icon={CalendarClockIcon} />
  );

  if (view === "pharmacy") {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={`Events in ${scope.home}`} value={summary.homeEvents} hint={`Your district, last ${data.periodDays} days`} icon={MapPinIcon} tone={summary.homeEvents ? "warning" : undefined} />
        <StatCard label="Nearby districts with events" value={`${summary.nearbyWithEvents} of ${scope.nearby.length}`} hint={scope.nearby.join(", ")} icon={TriangleAlertIcon} />
        <StatCard label="Medicines you may need more of" value={summary.medicines} hint="Linked to these events, not measured" icon={PillIcon} />
        {forecastCard}
      </div>
    );
  }
  return (
    <div className={view === "admin" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-4" : "grid gap-3 sm:grid-cols-3"}>
      <StatCard label="Districts with events" value={`${summary.districtsWithEvents} of 25`} hint={`Reported as affected, last ${data.periodDays} days`} icon={MapPinIcon} />
      <StatCard label="Medicines with a possible increase" value={summary.medicines} hint="Linked to these events, not measured" icon={PillIcon} />
      <StatCard label="Events" value={summary.events} hint={`In analysed news, last ${data.periodDays} days`} icon={TriangleAlertIcon} />
      {view === "admin" && forecastCard}
    </div>
  );
}

// Admin only: is the forecasting pipeline working, and on which data.
function ForecastSystem({ system, run, registry }) {
  const model = system?.ok ? system.model : null;
  const runs = system?.ok ? system.runs : [];
  const modelReady = model?.status === "ok";
  return (
    <section aria-labelledby="system-title" className="space-y-3">
      <h2 id="system-title" className="font-semibold">Forecasting system</h2>
      {!system?.ok && <ErrorState title="Status could not be loaded" message={system?.error ?? "Unknown error"} />}
      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Model service</dt>
          <dd className={modelReady ? undefined : "text-warning"}>{modelReady ? `Ready · ${model.model_version}` : (model?.message ?? "Not reachable")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last successful forecast</dt>
          <dd>{run ? stamp(run.finished_at ?? run.started_at) : "None yet"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Data used</dt>
          <dd>{run ? (PROVENANCE_LABELS[run.data_provenance] ?? run.data_provenance) : "–"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Sales history</dt>
          <dd>{run ? `${day(run.history_start)} to ${day(run.history_end)}` : "–"}</dd>
        </div>
        {registry && (
          <>
            <div>
              <dt className="text-muted-foreground">Pharmacies with a district</dt>
              <dd>
                {registry.pharmaciesWithDistrict} of {registry.pharmacies} active
                <span className="block text-xs text-muted-foreground">Only these can be forecast or shown locally</span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Warehouses</dt>
              <dd>
                {registry.warehouses} registered
                <span className="block text-xs text-muted-foreground">{registry.warehousesWithDistrict} with a district; their view is national</span>
              </dd>
            </div>
          </>
        )}
      </dl>
      {runs.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="text-sm underline underline-offset-4 hover:no-underline">Recent forecast runs</CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead className="text-right">Series</TableHead>
                  <TableHead>Model</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{stamp(r.started_at)}</TableCell>
                    <TableCell className={r.status === "failed" ? "text-destructive" : undefined} title={r.error_message ?? undefined}>{r.status}</TableCell>
                    <TableCell>{PROVENANCE_LABELS[r.data_provenance] ?? r.data_provenance}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.series_count ?? "–"}</TableCell>
                    <TableCell className="text-muted-foreground">{r.model_version}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
