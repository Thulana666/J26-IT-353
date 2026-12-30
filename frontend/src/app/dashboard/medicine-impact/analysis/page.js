import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { getMedicineImpacts } from "@/lib/data";
import { getNavItem } from "@/lib/navigation";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";

const page = getNavItem("/dashboard/medicine-impact/analysis");

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const link = "underline underline-offset-4 hover:text-foreground";

// Which medicine categories the events of the period may affect, from stored
// impacts or the reference list. Direction only: no event here has a measured
// effect on sales, so no percentage is shown.
export default async function ImpactAnalysisPage() {
  let data;
  try {
    data = await getMedicineImpacts();
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return (
      <>
        <PageHeader title={page.title} description={page.description} mock={false} />
        <ErrorState title="Medicine impacts could not be loaded" message={error.message} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={page.title} description={page.description} mock={false} />
      <p className="max-w-3xl text-sm text-muted-foreground">
        Medicines whose demand may rise because of events in analysed news from the last {data.periodDays} days. Each link
        comes from {data.storedImpacts > 0 ? "an impact stored for the event or " : ""}a fixed list by event type that a
        pharmacist should check, and says nothing about quantities. Where events are reported:{" "}
        <Link href="/dashboard/medicine-impact" className={link}>Event overview</Link>. Expected quantities:{" "}
        <Link href="/dashboard/medicine-impact/forecasts" className={link}>Event forecasts</Link>.
      </p>
      {data.medicines.length === 0 ? (
        <EmptyState title={data.migrationMissing ? "Event analysis is not set up" : "No event is linked to a medicine"}>
          Links appear once analysed news describes an event in Sri Lanka whose type is on the reference list.
        </EmptyState>
      ) : (
        <section aria-labelledby="impact-title">
          <h2 id="impact-title" className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {data.medicines.length} medicine {data.medicines.length === 1 ? "group" : "groups"} may rise
          </h2>
          <ol className="divide-y border-y">
            {data.medicines.map((m) => {
              const reasons = [...new Set(m.events.map((e) => e.why).filter(Boolean))];
              const stored = m.events.some((e) => e.source === "stored");
              return (
                <li key={m.category} className="grid gap-x-6 gap-y-1 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_minmax(0,16rem)]">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {m.short}
                      {m.short !== m.category && <span className="font-normal text-muted-foreground"> · {m.category}</span>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {reasons.join("; ") || "No reason recorded"}
                      {stored && <span className="ml-1 text-foreground">· stored for the event</span>}
                    </p>
                  </div>
                  <p className="text-sm">{m.events.map((e) => e.label).join(", ")}</p>
                  <p className="text-sm text-muted-foreground" title={m.districts.join(", ")}>
                    {m.districts.length === 0
                      ? "District not stated"
                      : m.districts.length > 4
                        ? `${m.districts.slice(0, 4).join(", ")} and ${m.districts.length - 4} more`
                        : m.districts.join(", ")}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </>
  );
}
