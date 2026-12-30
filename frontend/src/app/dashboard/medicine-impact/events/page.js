import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getDetectedEvents } from "@/lib/data";
import { getNavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { PagePagination } from "@/components/dashboard/page-pagination";
import { LevelBadge } from "@/components/dashboard/status-badges";
import { Badge } from "@/components/ui/badge";

const page = getNavItem("/dashboard/medicine-impact/events");
const BASE_PATH = "/dashboard/medicine-impact/events";
const NEWS_PATH = "/dashboard/medicine-impact/news";

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const TYPE_LABELS = {
  disease_outbreak: "Disease outbreak",
  natural_disaster: "Natural disaster",
  supply_disruption: "Supply disruption",
  seasonal: "Seasonal",
  policy: "Policy",
  economic: "Economic",
  other: "Other",
};

// The three ways people look at detected events. The first is the default.
const VIEWS = [
  { key: "srilanka", label: "In Sri Lanka", empty: "No event in Sri Lanka has been detected yet." },
  { key: "abroad", label: "Abroad, possible link", empty: "No event abroad has a possible link to Sri Lanka." },
  { key: "review", label: "Needs review", empty: "Every detected event has been checked." },
];

const first = (value) => (Array.isArray(value) ? value[0] : value);
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const month = (iso) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

// "Natural disaster: Flood – Colombo" -> "Flood – Colombo". The type is shown
// on its own line, so the title does not repeat it.
const shortTitle = (title) => title.replace(/^[^:–]+:\s*/, "");

function places(list) {
  if (list.length === 0) return "Place not stated";
  return list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", ");
}

export default async function EventsPage({ searchParams }) {
  const params = await searchParams;
  const view = VIEWS.find((v) => v.key === first(params.show)) ?? VIEWS[0];
  const pageNo = Math.max(1, Math.floor(Number(first(params.page))) || 1);
  const header = <PageHeader title={page.title} description={page.description} mock={false} />;

  let data;
  try {
    data = await getDetectedEvents({ view: view.key, page: pageNo });
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return (
      <>
        {header}
        <ErrorState title="Events could not be loaded" message={error.message} />
      </>
    );
  }

  if (data.migrationMissing) {
    return (
      <>
        {header}
        <EmptyState title="Event analysis is not set up">The article-analysis migration has not been applied to the database yet.</EmptyState>
      </>
    );
  }

  // Newest first, so a new month starts a new group.
  const groups = [];
  for (const event of data.events) {
    const name = month(event.startedAt);
    if (groups.at(-1)?.name !== name) groups.push({ name, events: [] });
    groups.at(-1).events.push(event);
  }

  return (
    <>
      {header}
      <p className="max-w-3xl text-sm text-muted-foreground">
        Grouped automatically from analysed news. A link abroad is a possible connection to Sri Lanka, not a confirmed effect.
        Severity is not assessed.
      </p>

      <nav aria-label="Show events" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => {
          const active = v.key === view.key;
          return (
            <Link
              key={v.key}
              href={v.key === VIEWS[0].key ? BASE_PATH : `${BASE_PATH}?show=${v.key}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-2 rounded-md border px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted",
                active && "border-foreground/60 bg-muted font-medium text-foreground"
              )}
            >
              {v.label}
              <span className="tabular-nums text-muted-foreground">{(data.counts[v.key] ?? 0).toLocaleString()}</span>
            </Link>
          );
        })}
      </nav>

      {data.events.length === 0 ? (
        <EmptyState title="Nothing here">
          {view.empty}{" "}
          <Link href={NEWS_PATH} className="underline underline-offset-4 hover:text-foreground">See recent news</Link>
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <h2 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{group.name}</h2>
              <ol className="divide-y border-y">
                {group.events.map((event) => (
                  <EventRow key={event.id} event={event} showReview={view.key !== "review"} />
                ))}
              </ol>
            </section>
          ))}
          <PagePagination
            page={data.page}
            pageCount={data.pageCount}
            basePath={BASE_PATH}
            params={view.key === VIEWS[0].key ? {} : { show: view.key }}
          />
        </div>
      )}
    </>
  );
}

function EventRow({ event, showReview }) {
  const reports = event.articleCount;
  return (
    <li className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_7rem] sm:items-center">
      <div className="min-w-0">
        <p className="font-medium">
          {shortTitle(event.title)}
          {event.severity && <span className="ml-2 align-middle"><LevelBadge level={event.severity} /></span>}
        </p>
        <p className="text-sm text-muted-foreground">
          {TYPE_LABELS[event.eventType] ?? "Event"} · first reported {day(event.startedAt)}
          {showReview && event.needsReview && (
            <Badge variant="outline" className="ml-2 border-warning/40 align-middle text-warning">Needs review</Badge>
          )}
        </p>
      </div>
      <p className="text-sm text-muted-foreground sm:text-foreground">{places(event.locations)}</p>
      <Link
        href={`${NEWS_PATH}?event=${event.id}`}
        className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:justify-end"
      >
        {reports} {reports === 1 ? "report" : "reports"}
        <ChevronRight aria-hidden="true" className="size-4" />
      </Link>
    </li>
  );
}
