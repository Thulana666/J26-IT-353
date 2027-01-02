import { createClient } from "@/lib/supabase/server";
import { byDistrict, groupForecasts } from "@/lib/forecasts";
import { DEFAULT_PERIOD, MAX_PERIOD, buildTopics, toEvents, toReports } from "@/lib/event-intel";
import { buildDemandView, neighbourMap } from "@/lib/forecast-view";
import geo from "@/lib/geo/sri-lanka-districts.json";
import { NEWS_PER_PAGE, NEWS_COLUMNS, applyNewsQuery, toNewsItem } from "@/lib/news";

// Data access for the dashboard. Functions backed by Supabase use the
// signed-in user's session, so row level security applies. Pharmacy sales are
// read through the backend, after checking who may see them.

// Articles per page on the Articles / Sources page.
export const ARTICLES_PER_PAGE = 25;
// PostgREST returns at most 1000 rows per request.
const INDEX_BATCH_SIZE = 1000;

const titleKey = (title) => title.trim().toLowerCase().replace(/\s+/g, " ");

// Light list of every stored article (id, title, source), newest first.
async function getArticleIndex(supabase) {
  const rows = [];
  for (let from = 0; ; from += INDEX_BATCH_SIZE) {
    const { data, error } = await supabase
      .from("event_articles")
      .select("id, title, data_source_id")
      // Failed analyses are retried automatically and not shown until they succeed.
      .neq("processing_status", "failed")
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("fetched_at", { ascending: false })
      .order("id")
      .range(from, from + INDEX_BATCH_SIZE - 1);
    if (error) throw new Error(`Could not load articles: ${error.message}`);
    rows.push(...data);
    if (data.length < INDEX_BATCH_SIZE) return rows;
  }
}

// Totals for summary cards (all stored articles, all sources).
export async function getArticleStats() {
  const index = await getArticleIndex(await createClient());
  return { stored: index.length, sourceCount: new Set(index.map((row) => row.data_source_id)).size };
}

// One page of articles for the Articles / Sources page. Several reports can
// share a title (e.g. WHO updates on the same outbreak): only the newest of
// each is listed; the database keeps them all for event analysis.
export async function getArticlesPage(requestedPage = 1) {
  const supabase = await createClient();
  const index = await getArticleIndex(supabase);

  const seen = new Set();
  const unique = index.filter((row) => {
    const key = titleKey(row.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const pageCount = Math.max(1, Math.ceil(unique.length / ARTICLES_PER_PAGE));
  const page = Math.min(Math.max(1, Math.floor(Number(requestedPage)) || 1), pageCount);
  const ids = unique.slice((page - 1) * ARTICLES_PER_PAGE, page * ARTICLES_PER_PAGE).map((row) => row.id);

  let articles = [];
  if (ids.length > 0) {
    const base = `id, title, url, country_code, language, processing_status, published_at, fetched_at,
         source:data_sources (name, source_type, country_code),
         event:events (title)`;
    let { data, error } = await supabase
      .from("event_articles")
      .select(`${base}, ${ANALYSIS_COLUMNS}`)
      .in("id", ids);
    // Before the analysis migration is applied, show the articles without analysis.
    if (error && isMissingColumn(error)) {
      ({ data, error } = await supabase.from("event_articles").select(base).in("id", ids));
    }
    if (error) throw new Error(`Could not load articles: ${error.message}`);
    const byId = new Map(data.map((row) => [row.id, row]));
    articles = ids.map((id) => byId.get(id)).filter(Boolean).map(toArticle);
  }

  return {
    articles,
    page,
    pageCount,
    pageSize: ARTICLES_PER_PAGE,
    total: unique.length,
    hidden: index.length - unique.length,
    stored: index.length,
  };
}

function toArticle(row) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    source: row.source?.name,
    sourceType: row.source?.source_type,
    // The article's own country, falling back to the source's country.
    countryCode: row.country_code ?? row.source?.country_code ?? null,
    language: row.language,
    processingStatus: row.processing_status,
    publishedAt: row.published_at,
    fetchedAt: row.fetched_at,
    eventTitle: row.event?.title ?? null,
    // NLP analysis (null until processed; see supabase/migrations/20261021000000_*).
    eventCategory: row.event_category ?? null,
    sriLankaRelevance: row.sri_lanka_relevance ?? null,
    relevanceReason: row.relevance_reason ?? null,
    needsReview: row.needs_review ?? false,
    processingError: row.processing_error ?? null,
  };
}

const ANALYSIS_COLUMNS = "processing_error, event_category, sri_lanka_relevance, relevance_reason, needs_review";
// PostgREST / Postgres "column does not exist".
const isMissingColumn = (error) => error?.code === "42703" || /column .* does not exist/i.test(error?.message ?? "");

// Article counts per processing state, plus processed articles awaiting human review.
export async function getArticleProcessingCounts() {
  const supabase = await createClient();
  const count = async (build) => {
    const { count, error } = await build(supabase.from("event_articles").select("id", { count: "exact", head: true }));
    if (error) throw error;
    return count ?? 0;
  };
  const statuses = ["pending", "processing", "processed"];
  const values = await Promise.all(statuses.map((s) => count((q) => q.eq("processing_status", s))));
  const counts = Object.fromEntries(statuses.map((s, i) => [s, values[i]]));
  try {
    counts.needsReview = await count((q) => q.eq("needs_review", true));
  } catch (error) {
    if (!isMissingColumn(error)) throw new Error(`Could not count articles: ${error.message}`);
    counts.needsReview = null; // migration not applied yet
  }
  return counts;
}

// Recent News: analysed articles with a direct, indirect or uncertain Sri Lankan
// connection, newest publication first (see lib/news.js for filters).
export async function getRecentNews(filters) {
  const supabase = await createClient();
  const { data, error, count } = await applyNewsQuery(
    supabase.from("event_articles").select(NEWS_COLUMNS, { count: "exact" }),
    filters
  );
  if (error) {
    // Asking for a page past the end (e.g. after narrowing a filter) is not an error.
    if (error.code === "PGRST103") return { items: [], total: count ?? 0, page: filters.page, pageCount: 1 };
    throw new Error(`Could not load news: ${error.message}`);
  }
  const total = count ?? 0;
  return { items: data.map(toNewsItem), total, page: filters.page, pageCount: Math.max(1, Math.ceil(total / NEWS_PER_PAGE)) };
}

// When news data last changed: newest collection and newest completed analysis,
// read from the database (so it is right even when the backend is not running).
export async function getNewsFreshness() {
  const supabase = await createClient();
  const latest = async (column) => {
    const { data, error } = await supabase
      .from("event_articles")
      .select(column)
      .not(column, "is", null)
      .order(column, { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Could not read ${column}: ${error.message}`);
    return data?.[column] ?? null;
  };
  const count = async (status) => {
    const { count, error } = await supabase.from("event_articles").select("id", { count: "exact", head: true }).eq("processing_status", status);
    if (error) throw new Error(`Could not count articles: ${error.message}`);
    return count ?? 0;
  };
  const [lastCollectedAt, lastAnalysedAt, pending] = await Promise.all([
    latest("fetched_at"), latest("processed_at"), count("pending"),
  ]);
  return { lastCollectedAt, lastAnalysedAt, pending };
}

// Totals for the Recent News summary cards (same base set as the list, no filters).
export async function getNewsSummary() {
  const supabase = await createClient();
  const base = () =>
    supabase
      .from("event_articles")
      .select("id", { count: "exact", head: true })
      .eq("processing_status", "processed")
      .or("event_category.is.null,event_category.neq.other");
  const run = async (q) => {
    const { count, error } = await q;
    if (error) throw new Error(`Could not count news: ${error.message}`);
    return count ?? 0;
  };
  const [direct, indirect, uncertain, review] = await Promise.all([
    run(base().eq("sri_lanka_relevance", "direct")),
    run(base().eq("sri_lanka_relevance", "indirect")),
    run(base().eq("sri_lanka_relevance", "uncertain")),
    run(base().in("sri_lanka_relevance", ["direct", "indirect", "uncertain"]).eq("needs_review", true)),
  ]);
  return { direct, indirect, uncertain, review };
}

// Sources for the Recent News source filter.
export async function getNewsSources() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("data_sources").select("id, name").order("name");
  if (error) throw new Error(`Could not load sources: ${error.message}`);
  return data;
}

export const EVENTS_PER_PAGE = 25;

// Which detected events a view shows. "review" includes both relevance levels.
const EVENT_VIEWS = {
  srilanka: (q) => q.eq("sri_lanka_relevance", "direct"),
  abroad: (q) => q.eq("sri_lanka_relevance", "indirect"),
  review: (q) => q.eq("needs_review", true),
};

// Events generated by the NLP pipeline from collected articles, newest first,
// one page of one view, with the size of every view for the tabs.
export async function getDetectedEvents({ view = "srilanka", page = 1 } = {}) {
  const supabase = await createClient();
  const only = EVENT_VIEWS[view] ?? EVENT_VIEWS.srilanka;
  const from = (page - 1) * EVENTS_PER_PAGE;
  const nlp = () => supabase.from("events").select("id", { count: "exact", head: true }).eq("generated_by", "nlp_pipeline");
  const [{ data, error, count: total }, ...counts] = await Promise.all([
    only(
      supabase
        .from("events")
        .select(
          `id, title, event_type, severity, status, scope, started_at, sri_lanka_relevance, needs_review, analysis,
           disease:diseases (name),
           locations:event_locations (is_primary, location:locations (name, location_type)),
           articles:event_articles (count)`,
          { count: "exact" }
        )
        .eq("generated_by", "nlp_pipeline")
    )
      .order("started_at", { ascending: false })
      .order("id")
      .range(from, from + EVENTS_PER_PAGE - 1),
    ...Object.values(EVENT_VIEWS).map((filter) => filter(nlp())),
  ]);
  if (error) {
    if (isMissingColumn(error)) return { events: [], migrationMissing: true, counts: {}, total: 0, page: 1, pageCount: 1 };
    throw new Error(`Could not load events: ${error.message}`);
  }
  return {
    migrationMissing: false,
    counts: Object.fromEntries(Object.keys(EVENT_VIEWS).map((key, i) => [key, counts[i].count ?? 0])),
    total: total ?? 0,
    page,
    pageCount: Math.max(1, Math.ceil((total ?? 0) / EVENTS_PER_PAGE)),
    events: data.map((row) => ({
      id: row.id,
      title: row.title,
      eventType: row.event_type,
      category: row.analysis?.category ?? null,
      severity: row.severity,
      status: row.status,
      scope: row.scope,
      startedAt: row.started_at,
      sriLankaRelevance: row.sri_lanka_relevance,
      needsReview: row.needs_review,
      disease: row.disease?.name ?? null,
      locations: [...(row.locations ?? [])]
        .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
        .map((l) => l.location?.name)
        .filter(Boolean),
      articleCount: row.articles?.[0]?.count ?? 0,
    })),
  };
}

// Event Overview: analysed reports of events in Sri Lanka from the last year,
// the detected events they belong to, and any stored medicine impacts.
export async function getEventOverview() {
  const supabase = await createClient();
  const now = Date.now();
  const since = new Date(now - MAX_PERIOD * 86_400_000).toISOString();
  const directReports = (columns) =>
    supabase
      .from("event_articles")
      .select(columns)
      .eq("processing_status", "processed")
      .eq("sri_lanka_relevance", "direct")
      .not("event_id", "is", null)
      .gte("published_at", since)
      .order("published_at", { ascending: false })
      .order("id");

  const articles = [];
  for (let from = 0; ; from += INDEX_BATCH_SIZE) {
    const { data, error } = await directReports(
      `id, event_id, title, url, published_at, needs_review,
       alerts:analysis->rules->entities->severity_indicators, places:analysis->rules->entities->sri_lanka_locations,
       source:data_sources (name)`
    ).range(from, from + INDEX_BATCH_SIZE - 1);
    if (error) {
      if (isMissingColumn(error)) return { migrationMissing: true, now, events: [], reports: [], impacts: [], demandRecords: 0 };
      throw new Error(`Could not load event reports: ${error.message}`);
    }
    articles.push(...data);
    if (data.length < INDEX_BATCH_SIZE) break;
  }

  // The text is needed only to see what a report says about the districts it names.
  const withDistrict = articles.filter((a) => a.places?.some((p) => p.type === "district")).map((a) => a.id);
  const textBatches = [];
  for (let from = 0; from < withDistrict.length; from += 100) {
    textBatches.push(supabase.from("event_articles").select("id, summary, content").in("id", withDistrict.slice(from, from + 100)));
  }

  const [eventRows, impactRows, demandRows, ...textRows] = await Promise.all([
    supabase
      .from("events")
      .select("id, severity, analysis, disease:diseases (name)")
      .eq("generated_by", "nlp_pipeline")
      .eq("sri_lanka_relevance", "direct")
      .order("started_at", { ascending: false })
      .limit(INDEX_BATCH_SIZE),
    supabase
      .from("event_medicine_impacts")
      .select("id, event_id, medicine_name, impact_direction, notes, category:medicine_categories (name)"),
    supabase.from("demand_records").select("id", { count: "exact", head: true }),
    ...textBatches,
  ]);
  const results = [["events", eventRows], ["medicine impacts", impactRows], ["demand records", demandRows], ...textRows.map((r) => ["report texts", r])];
  for (const [what, { error }] of results) {
    if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  }

  const content = new Map(textRows.flatMap((r) => r.data).map((row) => [row.id, row]));
  const linked = new Set(articles.map((a) => a.event_id));
  const events = toEvents(eventRows.data.filter((row) => linked.has(row.id)));
  return {
    migrationMissing: false,
    now,
    events,
    reports: toReports(articles.map((a) => ({ ...a, ...content.get(a.id) })), events),
    impacts: impactRows.data
      .filter((row) => linked.has(row.event_id))
      .map((row) => ({
        eventId: row.event_id,
        category: row.medicine_name ?? row.category?.name ?? "Unnamed category",
        direction: row.impact_direction,
        why: row.notes,
      })),
    demandRecords: demandRows.count ?? 0,
  };
}

// Recorded sales per medicine: the last 28 days of the latest forecast run's
// history against the 28 days before. Read through the backend (sales are
// pharmacy-private): admins see all pharmacies, pharmacy members their own
// (checked in getObserved), warehouses none.
export async function getRecordedDemand({ view, access, getObserved }) {
  if (view !== "admin" && view !== "pharmacy") return { allowed: false };
  const supabase = await createClient();
  const { data: run, error } = await supabase
    .from("forecast_runs").select("id, data_provenance, history_end").eq("status", "succeeded")
    .order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`Could not load forecast runs: ${error.message}`);
  if (!run) return { allowed: true, run: null, rows: [] };
  const pharmacyId = view === "pharmacy" ? access?.organization?.pharmacyId : undefined;
  if (view === "pharmacy" && !pharmacyId) return { allowed: true, run, rows: [] };
  const observed = await getObserved({ runId: run.id, pharmacyId, days: 56 });
  if (!observed.ok) throw new Error(observed.error);

  const ids = (key) => [...new Set(observed.series.map((x) => x[key]))];
  const [medicines, pharmacies] = await Promise.all([
    supabase.from("medicines").select("id, name, strength, unit, dispensing_unit, category:medicine_categories (name)").in("id", ids("medicine_id")),
    supabase.from("pharmacies").select("id, code, name").in("id", ids("pharmacy_id")),
  ]);
  if (medicines.error || pharmacies.error) throw new Error(`Could not load names: ${(medicines.error ?? pharmacies.error).message}`);
  const medicine = new Map(medicines.data.map((m) => [m.id, m]));
  const pharmacy = new Map(pharmacies.data.map((x) => [x.id, x]));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const rows = observed.series.map((x) => {
    const m = medicine.get(x.medicine_id);
    const before = sum(x.qty.slice(0, 28));
    const last = sum(x.qty.slice(28));
    return {
      key: `${x.pharmacy_id}|${x.medicine_id}`,
      medicine: [m?.name, m?.strength].filter(Boolean).join(" ") || "Unknown medicine",
      category: m?.category?.name ?? null,
      // Pharmacy sales are counted in dispensing units (strip, sachet), not packs.
      unit: m?.dispensing_unit ?? m?.unit ?? "units",
      pharmacy: pharmacy.get(x.pharmacy_id)?.name ?? pharmacy.get(x.pharmacy_id)?.code ?? "Unknown pharmacy",
      before,
      last,
      change: before > 0 ? Math.round(((last - before) / before) * 100) : null,
      stockoutDays: x.stockout.slice(28).filter(Boolean).length,
    };
  }).sort((a, b) => a.pharmacy.localeCompare(b.pharmacy) || a.medicine.localeCompare(b.medicine));
  return { allowed: true, run, start: observed.start, end: observed.end, rows };
}

// Latest successful forecast run with its forecasts, grouped per pharmacy and
// medicine. Rows are read under RLS (pharmacy readers and main admins);
// pharmacyId narrows them to one pharmacy.
// The newest finished forecast run. Runs are readable by every approved user;
// the forecast rows themselves are not (RLS).
async function getLatestRun(supabase) {
  const { data: run, error } = await supabase
    .from("forecast_runs")
    .select("*")
    .eq("status", "succeeded")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Could not load forecast runs: ${error.message}`);
  return run;
}

export async function getForecasts({ pharmacyId } = {}) {
  const supabase = await createClient();
  const run = await getLatestRun(supabase);
  if (!run) return { run: null, groups: [], districts: [] };

  // No embedded joins: each embed re-runs the joined table's RLS policy per
  // forecast row. The few pharmacies, medicines and districts are read once.
  let forecastQuery = supabase
    .from("demand_forecasts")
    .select("pharmacy_id,medicine_id,location_id,forecast_date,horizon_day,normal_qty,event_aware_qty,lower_qty,upper_qty,related_event_ids,explanation")
    .eq("run_id", run.id);
  if (pharmacyId) forecastQuery = forecastQuery.eq("pharmacy_id", pharmacyId);
  const { data: plain, error: rowsError } = await forecastQuery.order("forecast_date").range(0, 4999);
  if (rowsError) throw new Error(`Could not load forecasts: ${rowsError.message}`);

  const ids = (key) => [...new Set(plain.map((r) => r[key]).filter(Boolean))];
  const [pharmacies, medicines, locations] = await Promise.all([
    supabase.from("pharmacies").select("id,code,name").in("id", ids("pharmacy_id")),
    supabase.from("medicines").select("id,name,strength,unit,dispensing_unit,category:medicine_categories(name)").in("id", ids("medicine_id")),
    supabase.from("locations").select("id,name").in("id", ids("location_id")),
  ]);
  for (const result of [pharmacies, medicines, locations]) {
    if (result.error) throw new Error(`Could not load forecast details: ${result.error.message}`);
  }
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const [pharmacyById, medicineById, locationById] = [byId(pharmacies.data), byId(medicines.data), byId(locations.data)];
  const rows = plain.map((r) => ({
    ...r,
    pharmacy: pharmacyById.get(r.pharmacy_id) ?? null,
    medicine: medicineById.get(r.medicine_id) ?? null,
    location: locationById.get(r.location_id) ?? null,
  }));

  const eventIds = [...new Set(rows.flatMap((r) => r.related_event_ids ?? []))];
  const eventsById = new Map();
  for (let i = 0; i < eventIds.length; i += 200) {
    const { data: evs, error: evError } = await supabase
      .from("events").select("id,title,started_at").in("id", eventIds.slice(i, i + 200));
    if (evError) throw new Error(`Could not load events: ${evError.message}`);
    evs.forEach((e) => eventsById.set(e.id, e));
  }
  const groups = groupForecasts(rows, eventsById);
  return { run, groups, districts: byDistrict(groups) };
}

const NEIGHBOURS = neighbourMap(geo.features);

// Everything the Events and Demand pages show for one audience
// (lib/forecast-view.js viewFor). Each part is read with the user's session, so
// RLS decides what comes back; the view only chooses what to ask for:
// - admin: all forecasts, national events, forecast runs.
// - warehouse: national events and the latest run. Forecasts belong to single
//   pharmacies and RLS does not give them to warehouses; totals across
//   pharmacies come from the backend (demand/actions.js getDemandSummary).
// - pharmacy: the organization's pharmacy (from my_access), its district and
//   neighbours, its own forecasts and stock.
// days: how far back events are counted.
export async function getForecastWorkspace({ view, access, days = DEFAULT_PERIOD }) {
  const supabase = await createClient();
  let pharmacy = null;
  if (view === "pharmacy") {
    const id = access?.organization?.pharmacyId;
    if (id) {
      const { data, error } = await supabase
        .from("pharmacies")
        .select("id, code, name, organization_id, location:locations (name, location_type)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(`Could not load your pharmacy: ${error.message}`);
      // Only the user's own organization's pharmacy, whatever else RLS may allow.
      if (data && data.organization_id === access.organization.id) {
        pharmacy = {
          id: data.id,
          name: data.name ?? data.code,
          district: data.location?.location_type === "district" ? data.location.name : null,
        };
      }
    }
  }

  // No district: the page asks for it instead of guessing a location.
  if (view === "pharmacy" && !pharmacy?.district) return { view, pharmacy, setupNeeded: true };

  const [eventData, forecastData, stockRows, registry] = await Promise.all([
    getEventOverview(),
    view === "admin"
      ? getForecasts()
      : view === "pharmacy" && pharmacy
        ? getForecasts({ pharmacyId: pharmacy.id })
        : // Warehouses: the run only, for totals across pharmacies from the backend.
          view === "warehouse"
          ? getLatestRun(supabase).then((run) => ({ run, groups: [], districts: [] }))
          : Promise.resolve({ run: null, groups: [], districts: [] }),
    view === "pharmacy" && pharmacy
      ? supabase.from("pharmacy_inventory").select("medicine_id, quantity_on_hand, quantity_reserved").eq("pharmacy_id", pharmacy.id)
      : Promise.resolve({ data: [] }),
    // Admin only: how many sites could be forecast at all (they need a district).
    view === "admin"
      ? Promise.all([
          supabase.from("pharmacies").select("id, is_active, location_id"),
          supabase.from("warehouses").select("id, location_id"),
        ]).then(([ph, wh]) =>
          ph.error || wh.error
            ? null
            : {
                pharmacies: ph.data.filter((x) => x.is_active).length,
                pharmaciesWithDistrict: ph.data.filter((x) => x.is_active && x.location_id).length,
                warehouses: wh.data.length,
                warehousesWithDistrict: wh.data.filter((x) => x.location_id).length,
              }
        )
      : Promise.resolve(null),
  ]);
  if (stockRows.error) throw new Error(`Could not load stock: ${stockRows.error.message}`);

  const topics = buildTopics(eventData, { days, now: eventData.now });
  const scope = pharmacy?.district
    ? { type: "local", home: pharmacy.district, nearby: NEIGHBOURS.get(pharmacy.district) ?? [] }
    : { type: "national" };
  const groups = forecastData.groups;

  // Available units per medicine; only medicines with a stock record.
  const stock = {};
  for (const row of stockRows.data ?? []) {
    stock[row.medicine_id] = (stock[row.medicine_id] ?? 0) + row.quantity_on_hand - row.quantity_reserved;
  }

  // Newest report per forecast event id, so a forecast's events can link to news.
  const eventLinks = {};
  for (const topic of topics) {
    for (const id of topic.eventIds) {
      const report = topic.reports.find((r) => r.eventId === id);
      if (report) eventLinks[id] = { title: report.title, url: report.url, publishedAt: report.publishedAt, topic: topic.label };
    }
  }

  return {
    view,
    pharmacy,
    scope,
    periodDays: days,
    // Sri Lankan calendar day, so "passed" is decided once, on the server.
    today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date()),
    migrationMissing: eventData.migrationMissing,
    run: forecastData.run,
    registry,
    groups,
    stock,
    eventLinks,
    ...buildDemandView({ topics, impacts: eventData.impacts, groups, scope, now: eventData.now }),
  };
}
