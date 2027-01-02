import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { BadgeAlertIcon, Clock, Layers, Newspaper, SearchX } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getNewsFreshness, getNewsSources, getNewsSummary, getRecentNews } from "@/lib/data";
import { NEWS_CATEGORIES, NEWS_RELEVANCE, NEWS_RELEVANCE_LABELS, filterParams, parseNewsFilters } from "@/lib/news";
import { getNavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { CollectedArticles } from "@/components/dashboard/collected-articles";
import { PageHeader } from "@/components/dashboard/page-header";
import { PagePagination } from "@/components/dashboard/page-pagination";
import { NewsFilters } from "@/components/dashboard/news-filters";
import { NewsList } from "@/components/dashboard/news-list";
import { RefreshArticlesButton } from "@/components/dashboard/refresh-articles-button";
import { RunAiServicesButton } from "@/components/dashboard/run-ai-services-button";
import { DetectedEvents } from "@/components/event-intel/detected-events";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const page = getNavItem("/dashboard/medicine-impact/news");
const BASE_PATH = "/dashboard/medicine-impact/news";

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const CATEGORY_LABELS = {
  public_health: "Public health",
  natural_disaster: "Natural disaster",
  pharma_supply: "Pharmaceutical supply",
  logistics: "Logistics",
  geopolitical_trade: "Geopolitical / trade",
  other: "Other",
};

const SUMMARY_DOTS = { direct: "bg-destructive", indirect: "bg-info", uncertain: "bg-muted-foreground/60" };

// News (analysed, the default), the events grouped from it, and every
// collected article with its processing state.
const VIEWS = [
  { key: "news", label: "News", description: "Analysed news with a possible Sri Lankan connection, newest first." },
  { key: "events", label: "Events", description: "News grouped into events, in Sri Lanka and abroad." },
  { key: "collected", label: "All collected", description: "Every article collected from the sources, analysed or not." },
];

const first = (value) => (Array.isArray(value) ? value[0] : value);

const formatDateTime = (value) =>
  new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Asia/Colombo" });

export default async function NewsAndSourcesPage({ searchParams }) {
  const params = await searchParams;
  const { profile } = await requireUser();
  const canRun = profile?.role === "main_admin" && profile?.status === "active";
  const view = VIEWS.find((v) => v.key === first(params.view)) ?? VIEWS[0];

  if (view.key !== "news") {
    return (
      <>
        <PageHeader title={page.title} description={view.description} mock={false}>
          {view.key === "collected" ? <RefreshArticlesButton canRefresh={canRun} /> : <RunAiServicesButton canRun={canRun} />}
        </PageHeader>
        <ViewTabs current={view.key} />
        {view.key === "events" ? <DetectedEvents params={params} /> : <CollectedArticles requestedPage={params.page} />}
      </>
    );
  }

  const filters = parseNewsFilters(params);
  const active = filterParams(filters);
  const filtered = Object.keys(active).length > 0;

  let result = null;
  let sources = [];
  let freshness = null;
  let summary = null;
  let loadError = null;
  try {
    [result, sources, freshness, summary] = await Promise.all([
      getRecentNews(filters),
      getNewsSources(),
      getNewsFreshness(),
      getNewsSummary(),
    ]);
  } catch (error) {
    // Let Next.js handle its own control-flow errors (redirects, dynamic rendering).
    unstable_rethrow(error);
    console.error(error);
    loadError = error.message;
  }

  return (
    <>
      <PageHeader title={page.title} description={view.description} mock={false}>
        <RunAiServicesButton canRun={canRun} />
      </PageHeader>
      <ViewTabs current={view.key} />

      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard label={NEWS_RELEVANCE_LABELS.direct} value={summary.direct} dot={SUMMARY_DOTS.direct}
            href={`${BASE_PATH}?relevance=direct`} />
          <SummaryCard label={NEWS_RELEVANCE_LABELS.indirect} value={summary.indirect} dot={SUMMARY_DOTS.indirect}
            href={`${BASE_PATH}?relevance=indirect`} />
          <SummaryCard label={NEWS_RELEVANCE_LABELS.uncertain} value={summary.uncertain} dot={SUMMARY_DOTS.uncertain}
            href={`${BASE_PATH}?relevance=uncertain`} />
          <SummaryCard label="Needs human review" value={summary.review} dot="bg-warning" href={`${BASE_PATH}?review=yes`} />
        </div>
      )}

      {freshness && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" />
            Last collected {freshness.lastCollectedAt ? formatDateTime(freshness.lastCollectedAt) : "never"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Layers className="size-3.5" />
            Last analysed {freshness.lastAnalysedAt ? formatDateTime(freshness.lastAnalysedAt) : "never"}
          </span>
          <span>{freshness.pending} awaiting analysis</span>
          <span className="ml-auto">Times in Sri Lanka time</span>
        </div>
      )}

      <NewsFilters
        values={filters}
        filters={[
          { name: "category", label: "Category", plural: "categories", options: NEWS_CATEGORIES.map((c) => [c, CATEGORY_LABELS[c]]) },
          { name: "relevance", label: "Relevance", plural: "relevance", options: NEWS_RELEVANCE.map((r) => [r, NEWS_RELEVANCE_LABELS[r]]) },
          { name: "source", label: "Source", plural: "sources", options: sources.map((s) => [s.id, s.name]) },
          { name: "review", label: "Review", plural: "review states", options: [["yes", "Needs review"], ["no", "No review flag"]] },
        ]}
      />

      {filters.event && (
        <p className="text-sm">
          Reports grouped into{" "}
          <span className="font-medium">{result?.items[0]?.event?.title ?? "one detected event"}</span>.{" "}
          <Link href={BASE_PATH} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Show all news
          </Link>
        </p>
      )}

      {loadError ? (
        <Alert variant="destructive">
          <BadgeAlertIcon size={16} aria-hidden="true" className="row-span-2 translate-y-0.5" />
          <AlertTitle>News could not be loaded</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : result.items.length === 0 ? (
        <EmptyState filtered={filtered} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {result.total.toLocaleString()} article{result.total === 1 ? "" : "s"}
              {filtered && " found"}
            </CardTitle>
            <CardDescription>
              Newest first. Classifications are model predictions and do not confirm an impact on medicine demand.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <NewsList items={result.items} />
            <PagePagination page={result.page} pageCount={result.pageCount} basePath={BASE_PATH} params={active} />
          </CardContent>
        </Card>
      )}
    </>
  );
}

function ViewTabs({ current }) {
  return (
    <nav aria-label="News and sources" className="-mt-2 flex gap-1 border-b">
      {VIEWS.map((v) => {
        const active = v.key === current;
        return (
          <Link
            key={v.key}
            href={v.key === "news" ? BASE_PATH : `${BASE_PATH}?view=${v.key}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 shrink-0 items-center border-b-2 border-transparent px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
              active && "border-foreground font-medium text-foreground"
            )}
          >
            {v.label}
          </Link>
        );
      })}
    </nav>
  );
}

function SummaryCard({ label, value, dot, href }) {
  return (
    <Link href={href} className="group">
      <Card className="transition-colors group-hover:bg-muted/40">
        <CardContent className="space-y-1">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className={cn("size-2 rounded-full", dot)} aria-hidden="true" />
            {label}
          </div>
          <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
        </CardContent>
      </Card>
    </Link>
  );
}

function EmptyState({ filtered }) {
  const Icon = filtered ? SearchX : Newspaper;
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted">
          <Icon className="size-5 text-muted-foreground" />
        </span>
        <div className="space-y-1">
          <p className="font-medium">{filtered ? "No matching articles" : "No analysed news yet"}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {filtered
              ? "Try a broader search or clear some filters."
              : "Click Run AI services to collect and analyse articles with a possible Sri Lankan connection."}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
