"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDownIcon, MapPinIcon, XIcon } from "lucide-react";
import { EmptyState } from "@/components/app/states";
import { ChangeBadge } from "@/components/dashboard/status-badges";
import { DistrictMap } from "@/components/event-intel/district-map";
import { NewsLink } from "@/components/event-intel/news-link";
import { HeatSwatch, day, focusRing, plural } from "@/components/event-intel/shared";
import styles from "@/components/event-intel/heat.module.css";
import { Button } from "@/components/ui/button";
import { legendFor, mapLevel } from "@/lib/forecast-view";
import { cn } from "@/lib/utils";

const EVENT_LIMIT = 6;
const MEDICINE_LIMIT = 8;
const WATCH_LIMIT = 5;
// The Demand page's default horizon, so both pages show the same figure.
const SUMMARY_HORIZON = 14;
const DEMAND_PATH = "/dashboard/medicine-impact/demand";
const DIRECTION_LABELS = { up: "rising", down: "falling", steady: "about the same", unknown: "no recent sales" };

const COPY = {
  admin: { medicines: "Medicines with a possible demand increase", watch: "Districts with the most events" },
  warehouse: { medicines: "Medicines that may need distribution planning", watch: "Districts to monitor" },
  pharmacy: { medicines: "Medicines you may need more of", watch: "Your area" },
};

// Map, district panel, medicine ranking and events of the Events page.
// District and event choices filter every part; nothing is fetched again.
// A medicine's forecast opens on the Demand page.
// summary: expected demand across pharmacies (warehouse and admin), or null.
// longerPeriod: link to a longer period, offered when nothing is found.
export function EventWorkspace({ data, summary = null, longerPeriod = null }) {
  const local = data.scope.type === "local";
  const [district, setDistrict] = useState(local ? data.scope.home : null);
  const [eventKey, setEventKey] = useState(null);
  const [hovered, setHovered] = useState(null);
  const copy = COPY[data.view];
  const router = useRouter();

  const event = data.events.find((e) => e.key === eventKey) ?? null;
  const events = useMemo(
    () =>
      data.events.filter(
        (e) => (!eventKey || e.key === eventKey) && (!district || e.districts.some((d) => d.name === district) || (!e.located && local))
      ),
    [data.events, eventKey, district, local]
  );
  const shownKeys = new Set(events.map((e) => e.key));
  const medicines = data.medicines
    .map((m) => ({ ...m, events: m.events.filter((e) => shownKeys.has(e.key)) }))
    .filter((m) => m.events.length > 0);

  const districtOf = new Map(data.districts.map((d) => [d.name, d]));
  const mapDistricts = data.districts.map((d) => ({
    name: d.name,
    level: mapLevel(d, eventKey),
    events: (eventKey ? d.events.filter((e) => e.key === eventKey) : d.events).map((e) => ({
      label: e.label,
      status: e.warningOnly ? "warning issued" : "reported as affected",
      signal: plural(e.reports, "report"),
    })),
    medicines: d.inArea ? d.medicines : [],
    note: !d.inArea ? "Outside your area" : event ? `${event.label}: not reported here` : `No event reported here in the last ${data.periodDays} days`,
  }));

  // Forecast medicines per category, to sit next to the event-linked categories.
  const expected = new Map();
  for (const m of summary?.medicines ?? []) {
    if (!expected.has(m.category)) expected.set(m.category, []);
    expected.get(m.category).push(m);
  }

  const showSeries = (key) => router.push(`/dashboard/medicine-impact/demand?series=${encodeURIComponent(key)}`);

  if (data.events.length === 0 && data.groups.length === 0) {
    return (
      <EmptyState
        title={data.migrationMissing ? "Event analysis is not set up" : `No events detected in the last ${data.periodDays} days`}
        action={
          longerPeriod && !data.migrationMissing ? (
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={longerPeriod} />}>
              Show a longer period
            </Button>
          ) : null
        }
      >
        The map and medicine list appear once analysed news describes an event in Sri Lanka.
      </EmptyState>
    );
  }

  const home = local ? data.scope.home : null;

  // Map and district first: where events are and what they may need. The
  // event list follows.
  return (
    <div className={cn(styles.heat, "flex flex-col gap-8")}>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <section aria-labelledby="map-title" className="self-start rounded-lg border bg-(--map-sea) lg:sticky lg:top-18">
          <h2 id="map-title" className="sr-only">Map of districts</h2>
          <DistrictMap
            districts={mapDistricts}
            selected={district}
            highlighted={hovered ?? (local ? data.scope.home : null)}
            onSelect={setDistrict}
            label={event ? `Districts coloured by reports on ${event.label}` : "Districts coloured by number of events"}
          />
          <MapLegend event={event} local={local} periodDays={data.periodDays} />
        </section>

        <div className="min-w-0 space-y-8">
          {event && <EventFilter event={event} onClear={() => setEventKey(null)} />}
          {district ? (
            <DistrictPanel
              district={districtOf.get(district)}
              view={data.view}
              eventKey={eventKey}
              groups={data.groups}
              onShowSeries={showSeries}
              clear={district !== home ? { label: home ? `Back to ${home}` : "All districts", onClick: () => setDistrict(home) } : null}
            />
          ) : (
            <WatchList
              title={copy.watch}
              districts={data.districts}
              eventKey={eventKey}
              onSelect={setDistrict}
              onHover={setHovered}
            />
          )}
          <MedicineRanking
            title={copy.medicines}
            medicines={medicines}
            view={data.view}
            groups={data.groups}
            expected={summary ? expected : null}
            demoSales={summary ? summary.run.data_provenance !== "pos" : false}
            onSelectDistrict={setDistrict}
            onShowSeries={showSeries}
          />
        </div>
      </div>

      <EventList
        events={events}
        view={data.view}
        local={local}
        selectedKey={eventKey}
        onToggleMap={(key) => setEventKey(key === eventKey ? null : key)}
        onSelectDistrict={setDistrict}
        onHoverDistrict={setHovered}
      />
    </div>
  );
}

function MapLegend({ event, local, periodDays }) {
  return (
    <div className="space-y-1.5 px-4 pb-3 text-xs">
      <p className="font-medium">{event ? `Reports on ${event.label} per district` : `Events per district, last ${periodDays} days`}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        {legendFor(event?.key).map((level) => (
          <li key={level.key} className="flex items-center gap-1.5">
            <HeatSwatch level={level.key} />
            {level.label}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">
        {local ? "Your district is outlined; only it and its neighbours are coloured. " : ""}
        Colours show where news reports say a district is affected. They are not checked, and they are not case counts or demand.
      </p>
    </div>
  );
}

// The event chosen on the map or in the list. The district is named by its own heading.
function EventFilter({ event, onClear }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Only</span>
      <span className="inline-flex items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2 font-medium">
        {event.label}
        <button type="button" onClick={onClear} aria-label="Show all events" className={cn("rounded p-1 hover:bg-background/60", focusRing)}>
          <XIcon aria-hidden="true" className="size-3.5" />
        </button>
      </span>
    </div>
  );
}

// No district chosen (national views): the districts with most events, as rows that open them.
function WatchList({ title, districts, eventKey, onSelect, onHover }) {
  const rows = districts
    .map((d) => ({ ...d, count: eventKey ? (d.events.find((e) => e.key === eventKey)?.reports ?? 0) : d.events.length }))
    .filter((d) => d.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, WATCH_LIMIT);
  return (
    <section aria-labelledby="watch-title">
      <h2 id="watch-title" className="font-semibold">{title}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">Choose a district on the map or below for its events and medicines.</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No district is reported as affected.</p>
      ) : (
        <ul className="mt-2 divide-y border-y text-sm">
          {rows.map((d) => (
            <li key={d.name} onPointerEnter={() => onHover(d.name)} onPointerLeave={() => onHover(null)}>
              <button
                type="button"
                onClick={() => onSelect(d.name)}
                className={cn("flex w-full items-baseline justify-between gap-3 py-2 text-left hover:bg-muted/50", focusRing)}
              >
                <span className="flex items-center gap-2 font-medium">
                  <HeatSwatch level={mapLevel(d, eventKey)} />
                  {d.name}
                </span>
                <span className="text-muted-foreground">
                  {eventKey ? plural(d.count, "report") : d.events.map((e) => e.label).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DistrictPanel({ district, view, eventKey, groups, onShowSeries, clear }) {
  const events = eventKey ? district.events.filter((e) => e.key === eventKey) : district.events;
  const series = groups.filter((g) => district.series.includes(g.key));
  const role = district.home ? "Your district" : !district.inArea ? "Outside your area" : view === "pharmacy" ? "Nearby district" : null;
  return (
    <section aria-labelledby="district-title">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id="district-title" className="flex items-center gap-2 font-semibold">
          <MapPinIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          {district.name}
          {role && <span className="text-sm font-normal text-muted-foreground">{role}</span>}
        </h2>
        {clear && (
          <Button variant="ghost" size="sm" onClick={clear.onClick} className="-mr-2 text-muted-foreground">
            <XIcon aria-hidden="true" />
            {clear.label}
          </Button>
        )}
      </div>
      {!district.inArea ? (
        <p className="mt-1 text-sm text-muted-foreground">Events outside your district and its neighbours are not shown here. Every detected event is listed in News and sources.</p>
      ) : events.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No event is reported as affecting this district.</p>
      ) : (
        <ul className="mt-2 space-y-3 text-sm">
          {events.map((e) => (
            <li key={e.key}>
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-medium">
                  {e.label} <span className="font-normal text-muted-foreground">{e.warningOnly ? "warning issued" : plural(e.reports, "report")}</span>
                </span>
                {e.report && <NewsLink report={e.report} />}
              </p>
              {e.reason && <p className="mt-0.5 text-muted-foreground">&ldquo;{e.reason}&rdquo;</p>}
            </li>
          ))}
        </ul>
      )}
      {district.inArea && district.medicines.length > 0 && (
        <p className="mt-3 text-sm">
          <span className="text-muted-foreground">May be needed more: </span>
          {district.medicines.join(", ")}
        </p>
      )}
      {series.length > 0 && (
        <div className="mt-3 text-sm">
          <p className="text-muted-foreground">Forecasts here</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {series.map((g) => (
              <Button key={g.key} variant="outline" size="sm" onClick={() => onShowSeries(g.key)}>
                {g.medicine}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function forecastNote(medicine, view, groups) {
  // Warehouses see totals across pharmacies on the Demand page instead.
  if (view === "warehouse") return null;
  const series = groups.filter((g) => medicine.series.includes(g.key));
  if (series.length === 0) return view === "pharmacy" ? "No forecast for this medicine at your pharmacy" : "No forecast for this category";
  return plural(series.length, "forecast");
}

// Expected demand across pharmacies for the forecast medicines of a category,
// next 14 days. Direction only where one pharmacy's figures would show.
function ExpectedNote({ list }) {
  if (!list?.length) return <span>No sales forecast</span>;
  const top = [...list].sort((a, b) => (b.horizons[SUMMARY_HORIZON].change ?? -Infinity) - (a.horizons[SUMMARY_HORIZON].change ?? -Infinity))[0];
  const t = top.horizons[SUMMARY_HORIZON];
  return (
    <span className="inline-flex items-center gap-1">
      {list.length > 1 ? "Sales forecast, up to" : "Sales forecast"}
      {top.shareable && t.change !== null ? <ChangeBadge value={Math.round(t.change * 100)} /> : <span>{DIRECTION_LABELS[t.direction]}</span>}
    </span>
  );
}

function MedicineRanking({ title, medicines, view, groups, expected, demoSales, onSelectDistrict, onShowSeries }) {
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const shown = all ? medicines : medicines.slice(0, MEDICINE_LIMIT);
  return (
    <section aria-labelledby="medicines-title">
      <h2 id="medicines-title" className="font-semibold">{title}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Linked to the events by a reference list that a pharmacist should check. A possible increase, not a measured one.
        {expected && ` The sales forecast compares the next ${SUMMARY_HORIZON} days with the ${SUMMARY_HORIZON} days before, over all pharmacies${demoSales ? ", from demo sales of the SAMPLE pharmacies" : ""}.`}
      </p>
      {medicines.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No event here is linked to a medicine.</p>
      ) : (
        <ol className="mt-2 divide-y border-y text-sm">
          {shown.map((m) => {
            const isOpen = open === m.category;
            const series = groups.filter((g) => m.series.includes(g.key));
            return (
              <li key={m.category}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : m.category)}
                  className={cn("flex w-full items-start gap-3 py-2 text-left hover:bg-muted/50", focusRing, isOpen && "bg-muted/50")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{m.short}</span>
                    <span className="block text-muted-foreground">
                      {m.events.map((e) => e.label).join(", ")}
                      {m.districts.length > 0 ? ` · ${plural(m.districts.length, "district")}` : " · district not stated"}
                    </span>
                  </span>
                  {expected ? (
                    <span className="shrink-0 pt-0.5 text-xs text-muted-foreground"><ExpectedNote list={expected.get(m.category)} /></span>
                  ) : (
                    view !== "warehouse" && <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">{forecastNote(m, view, groups)}</span>
                  )}
                  <ChevronDownIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                </button>
                {isOpen && (
                  <div className="space-y-2 pb-3 pl-0.5">
                    {m.short !== m.category && <p className="text-muted-foreground">{m.category}</p>}
                    <ul className="space-y-1">
                      {m.events.map((e) => (
                        <li key={e.key}>
                          <span className="font-medium">{e.label}</span>
                          {e.why && <span className="text-muted-foreground">: {e.why}</span>}
                        </li>
                      ))}
                    </ul>
                    {m.districts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-muted-foreground">Reported in</span>
                        {m.districts.map((name) => (
                          <Button key={name} variant="ghost" size="sm" className="h-7 px-2" onClick={() => onSelectDistrict(name)}>
                            {name}
                          </Button>
                        ))}
                      </div>
                    )}
                    {expected?.get(m.category)?.length > 0 && (
                      <div className="space-y-0.5">
                        <p className="text-muted-foreground">Expected across pharmacies, next {SUMMARY_HORIZON} days</p>
                        <ul>
                          {expected.get(m.category).map((x) => {
                            const t = x.horizons[SUMMARY_HORIZON];
                            return (
                              <li key={x.medicineId} className="flex flex-wrap items-center gap-x-2">
                                <span className="font-medium">{x.name}</span>
                                <span className="text-xs text-muted-foreground">per {x.unit}</span>
                                {x.shareable ? (
                                  <>
                                    <span className="tabular-nums">{t.expected.toLocaleString()} expected, {t.sold.toLocaleString()} sold before</span>
                                    {t.change !== null && <ChangeBadge value={Math.round(t.change * 100)} />}
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">{DIRECTION_LABELS[t.direction]}</span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        <Link href={DEMAND_PATH} className={cn("inline-block rounded-sm text-muted-foreground underline underline-offset-4 hover:text-foreground", focusRing)}>
                          Demand by district
                        </Link>
                      </div>
                    )}
                    {series.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-muted-foreground">Forecast</span>
                        {series.map((g) => (
                          <Button key={g.key} variant="outline" size="sm" className="h-7" onClick={() => onShowSeries(g.key)}>
                            {view === "admin" ? `${g.medicine} · ${g.pharmacy}` : g.medicine}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {medicines.length > MEDICINE_LIMIT && (
        <Button variant="ghost" size="sm" className="mt-2 -ml-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${medicines.length} medicines`}
        </Button>
      )}
    </section>
  );
}

function EventList({ events, view, local, selectedKey, onToggleMap, onSelectDistrict, onHoverDistrict }) {
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, EVENT_LIMIT);
  return (
    <section aria-labelledby="events-title">
      <h2 id="events-title" className="font-semibold">Events that may affect demand</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">From analysed news, most reports first. Report counts show how much is written, not how severe an event is.</p>
      {events.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No event matches the chosen district.</p>
      ) : (
        <ul className="mt-2 divide-y border-y text-sm">
          {shown.map((e) => {
            const isOpen = open === e.key;
            const where = e.districts.length > 0
              ? e.districts.slice(0, 3).map((d) => d.name).join(", ") + (e.districts.length > 3 ? ` and ${e.districts.length - 3} more` : "")
              : e.located && local ? "Outside your area" : "District not stated";
            return (
              <li key={e.key}>
                <div className="flex items-start gap-3 py-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : e.key)}
                    className={cn("flex min-w-0 flex-1 items-start gap-3 rounded-sm text-left", focusRing)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{e.label}</span>
                      <span className="block text-muted-foreground">
                        {where} · {plural(e.reports, "report")}
                        {e.latest && `, latest ${day(e.latest.publishedAt)}`}
                        {e.newThisWeek > 0 && <span className="font-medium text-foreground"> · {e.newThisWeek} new this week</span>}
                      </span>
                    </span>
                    <span className="hidden max-w-56 shrink-0 truncate text-muted-foreground sm:block">
                      {e.medicines.map((m) => m.short).join(", ") || "No medicine linked"}
                    </span>
                    <ChevronDownIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                  </button>
                  {e.districts.length > 0 && (
                    <Button variant={selectedKey === e.key ? "secondary" : "ghost"} size="sm" className="h-7 shrink-0" aria-pressed={selectedKey === e.key} onClick={() => onToggleMap(e.key)}>
                      {selectedKey === e.key ? "On map" : "Show on map"}
                    </Button>
                  )}
                </div>
                {isOpen && (
                  <div className="grid gap-4 pb-3 md:grid-cols-2">
                    <div className="space-y-2">
                      {e.districts.length === 0 && <p className="text-muted-foreground">The reports do not say which districts are affected.</p>}
                      {e.districts.map((d) => (
                        <div key={d.name} onPointerEnter={() => onHoverDistrict(d.name)} onPointerLeave={() => onHoverDistrict(null)}>
                          <p className="flex items-baseline justify-between gap-3">
                            <button type="button" onClick={() => onSelectDistrict(d.name)} className={cn("rounded-sm font-medium underline-offset-4 hover:underline", focusRing)}>
                              {d.name}
                            </button>
                            {d.report && <NewsLink report={d.report} />}
                          </p>
                          {d.reason && <p className="text-muted-foreground">&ldquo;{d.reason}&rdquo;</p>}
                        </div>
                      ))}
                      {e.districts.length === 0 && e.latest && <NewsLink report={e.latest} label={`Latest news, ${day(e.latest.publishedAt)}`} />}
                    </div>
                    <div className="space-y-1">
                      <p className="text-muted-foreground">Why demand may change</p>
                      {e.medicines.length === 0 ? (
                        <p>No medicine is linked to this event.</p>
                      ) : (
                        <ul className="space-y-1">
                          {e.medicines.map((m) => (
                            <li key={m.category}>
                              <span className="font-medium">{m.short}</span>
                              {m.why && <span className="text-muted-foreground">: {m.why}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {view !== "pharmacy" && e.delivery && <p className="pt-1 text-muted-foreground">{e.delivery}</p>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {events.length > EVENT_LIMIT && (
        <Button variant="ghost" size="sm" className="mt-2 -ml-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${events.length} events`}
        </Button>
      )}
    </section>
  );
}
